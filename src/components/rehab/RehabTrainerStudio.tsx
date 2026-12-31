/**
 * Streamlined Realtime AI Rehabilitation Trainer (v3.2 Obsidian Dark).
 * Single source of truth:
 * - One horizontal daily roadmap strip (the ONLY place to pick exercises & step to next day)
 * - One action row with inline safety checkbox + ⚙ Options popover + Start/Stop/Save CTA
 * - Video-first main stage + ONE compact right card (rep ✓/✗ dots + latest rep diagnosis + 3 error bars)
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  Square,
  Timer,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import {
  loadTrainedAutoencoder,
  type ConditionalAutoencoderEngine,
} from '../../ai/autoencoderEngine';
import { MediaPipePoseEngine, type PoseModelVariant } from '../../ai/poseEngine';
import { EXERCISE_LIST, EXERCISE_SPECS } from '../../core/exercises';
import {
  buildNeutralCalibration,
  checkFramingVisibility,
  computePrimaryExcursionDeg,
} from '../../core/features16';
import {
  applySessionToProgress,
  BASE_DAILY_REPS,
  computeLevelTargetDeg,
  evaluateRepForLevel,
  finalizeSessionRecord,
  REHAB_LEVELS,
  WEEKLY_ASSESSMENT_MIN_TECH_PCT,
} from '../../core/rehabEngine';
import { AutoRepSegmenter, type SegmenterPhase } from '../../core/repSegmenter';
import { addRehabSession, saveExerciseState } from '../../storage/rehabDb';
import type {
  ActiveSide,
  ExerciseId,
  Landmark3D,
  NeutralCalibration,
  PoseFrameResult,
} from '../../types/dataset';
import type {
  EvaluatedRepRecord,
  ExerciseProgressState,
  PatientProfile,
  RehabLevel,
  RehabSessionRecord,
  TrainingShiftRecord,
} from '../../types/rehab';
import type { CollectorStage } from '../CollectorCanvas';
import { VietnameseVoiceCoach } from '../VoiceCoach';
import { RehabCanvas } from './RehabCanvas';

interface RehabTrainerStudioProps {
  profile: PatientProfile;
  exerciseStates: Record<ExerciseId, ExerciseProgressState>;
  todayShifts: TrainingShiftRecord[];
  activeShift: TrainingShiftRecord;
  onSelectShift: (shiftId: string) => void;
  onStartNewShift: () => Promise<void>;
  selectedExerciseId: ExerciseId;
  onSelectExercise: (id: ExerciseId) => void;
  isWeeklyAssessment: boolean;
  onToggleWeeklyAssessment: (weekly: boolean) => void;
  onSessionCompleted: (session: RehabSessionRecord) => Promise<void>;
  onNavigateDashboard: () => void;
}

const SHORT_EX_NAMES: Record<ExerciseId, string> = {
  'UE-01': 'Gập vai',
  'UE-02': 'Dang vai',
  'UE-03': 'Gập khuỷu',
  'LE-01': 'Duỗi gối',
  'LE-02': 'Ngồi–Đứng',
  'LE-03': 'Dang hông',
};

export const RehabTrainerStudio: React.FC<RehabTrainerStudioProps> = ({
  profile,
  exerciseStates,
  todayShifts,
  activeShift,
  onSelectShift,
  onStartNewShift,
  selectedExerciseId,
  onSelectExercise,
  isWeeklyAssessment,
  onToggleWeeklyAssessment,
  onSessionCompleted,
  onNavigateDashboard,
}) => {
  const exerciseId = selectedExerciseId;
  const [side, setSide] = useState<ActiveSide>(profile.affectedSide);
  const [manualLevelOverride, setManualLevelOverride] = useState<RehabLevel | null>(null);
  const [modelVariant, setModelVariant] = useState<PoseModelVariant>('full');
  const [mirrorVideo, setMirrorVideo] = useState<boolean>(true);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(true);
  const [safetyChecked, setSafetyChecked] = useState<boolean>(true);
  const [showOptionsPopover, setShowOptionsPopover] = useState<boolean>(false);

  // Trained MLP-AE engine state
  const [aeEngine, setAeEngine] = useState<ConditionalAutoencoderEngine | null>(null);
  const [aeLoadError, setAeLoadError] = useState<string>('');

  // Live capture & inference state
  const [stage, setStage] = useState<CollectorStage>('STOPPED');
  const [prepCountdownSec, setPrepCountdownSec] = useState<number>(5);
  const [calRemainingSec, setCalRemainingSec] = useState<number>(5);
  const [calProgressPct, setCalProgressPct] = useState<number>(0);
  const [countdownSec, setCountdownSec] = useState<number>(2);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const [poseFrame, setPoseFrame] = useState<PoseFrameResult | null>(null);
  const [segmenterPhase, setSegmenterPhase] = useState<SegmenterPhase>('IDLE');
  const [currentAngleDeg, setCurrentAngleDeg] = useState<number>(0);
  const [relTrunkDeg, setRelTrunkDeg] = useState<number>(0);
  const [framingOk, setFramingOk] = useState<boolean>(true);
  const [framingMessageVi, setFramingMessageVi] = useState<string>('');

  // Current session rep log + focused rep (defaults to latest)
  const [sessionReps, setSessionReps] = useState<EvaluatedRepRecord[]>([]);
  const [inspectedRepIdx, setInspectedRepIdx] = useState<number | null>(null);
  const [latestFaultyLandmarks, setLatestFaultyLandmarks] = useState<number[]>([]);
  const [showRepBanner, setShowRepBanner] = useState<boolean>(false);
  const [stsElapsedSec, setStsElapsedSec] = useState<number | null>(null);

  // Post-session Pain/Fatigue dialog + outcome summary
  const [showFinishDialog, setShowFinishDialog] = useState<boolean>(false);
  const [painScore, setPainScore] = useState<number>(1);
  const [fatigueScore, setFatigueScore] = useState<number>(2);
  const [lastOutcomeBanner, setLastOutcomeBanner] = useState<RehabSessionRecord | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const poseEngineRef = useRef<MediaPipePoseEngine | null>(null);
  const segmenterRef = useRef<AutoRepSegmenter | null>(null);
  const voiceRef = useRef<VietnameseVoiceCoach>(new VietnameseVoiceCoach());
  const recalibrateRequestRef = useRef<boolean>(false);
  const finishDialogRef = useRef<HTMLDialogElement | null>(null);
  const optionsPopoverRef = useRef<HTMLDivElement | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const stsStartMsRef = useRef<number | null>(null);
  const repCountRef = useRef<number>(0);

  useEffect(() => {
    let active = true;
    loadTrainedAutoencoder()
      .then((eng) => {
        if (active) setAeEngine(eng);
      })
      .catch((err) => {
        if (active) {
          setAeLoadError(err instanceof Error ? err.message : 'Lỗi tải mô hình AI.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    voiceRef.current.setEnabled(voiceEnabled);
  }, [voiceEnabled]);

  useEffect(() => {
    setSide(profile.affectedSide);
  }, [profile.affectedSide]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (optionsPopoverRef.current && !optionsPopoverRef.current.contains(e.target as Node)) {
        setShowOptionsPopover(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowOptionsPopover(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    const dlg = finishDialogRef.current;
    if (!dlg) return;
    if (showFinishDialog && !dlg.open) {
      dlg.showModal();
    } else if (!showFinishDialog && dlg.open) {
      dlg.close();
    }
  }, [showFinishDialog]);

  const activePlanItem = activeShift.items.find((p) => p.exerciseId === exerciseId);
  const activeState = exerciseStates[exerciseId];
  const activeLevel: RehabLevel = manualLevelOverride ?? activeState.currentLevel;
  const spec = EXERCISE_SPECS[exerciseId];
  const healthyBaseline = profile.healthyBaselineDeg[exerciseId];
  const targetAngleDeg = computeLevelTargetDeg(
    exerciseId,
    activeLevel,
    healthyBaseline,
    isWeeklyAssessment ? 0 : activeState.romEaseDeg,
    isWeeklyAssessment
  );
  const minTechScorePct = isWeeklyAssessment
    ? WEEKLY_ASSESSMENT_MIN_TECH_PCT
    : REHAB_LEVELS[activeLevel].minTechScorePct;
  const targetReps = isWeeklyAssessment
    ? BASE_DAILY_REPS
    : activePlanItem?.totalTargetReps ?? BASE_DAILY_REPS + activeState.pendingCarryOverReps;

  const completedInShiftCount = activeShift.items.filter((it) =>
    activeShift.completedExerciseIds.includes(it.exerciseId)
  ).length;
  const allShiftDone = completedInShiftCount >= activeShift.items.length;
  const latestShift = todayShifts[todayShifts.length - 1];
  const canCreateNewShift =
    latestShift &&
    latestShift.items.some((it) => latestShift.completedExerciseIds.includes(it.exerciseId));
  const restedExercise = EXERCISE_LIST.find(
    (ex) => !activeShift.items.some((it) => it.exerciseId === ex.id)
  );
  const latestRep = sessionReps.length > 0 ? sessionReps[sessionReps.length - 1] : null;
  const displayedRep =
    inspectedRepIdx !== null
      ? sessionReps.find((r) => r.repIndex === inspectedRepIdx) ?? latestRep
      : latestRep;

  const liveParamsRef = useRef({
    exerciseId,
    side,
    activeLevel,
    healthyBaseline,
    romEaseDeg: activeState.romEaseDeg,
    isWeeklyAssessment,
    targetReps,
    aeEngine,
  });

  useEffect(() => {
    liveParamsRef.current = {
      exerciseId,
      side,
      activeLevel,
      healthyBaseline,
      romEaseDeg: activeState.romEaseDeg,
      isWeeklyAssessment,
      targetReps,
      aeEngine,
    };
  }, [
    exerciseId,
    side,
    activeLevel,
    healthyBaseline,
    activeState.romEaseDeg,
    isWeeklyAssessment,
    targetReps,
    aeEngine,
  ]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (bannerTimerRef.current !== null) {
      window.clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }
    segmenterRef.current?.reset();
    recalibrateRequestRef.current = false;
    voiceRef.current.stop();
    setStage('STOPPED');
    setSegmenterPhase('IDLE');
    setCalProgressPct(0);
    setShowRepBanner(false);
  }, []);

  useEffect(() => {
    stopCamera();
    setSessionReps([]);
    setInspectedRepIdx(null);
    setLatestFaultyLandmarks([]);
    setStsElapsedSec(null);
    setManualLevelOverride(null);
    stsStartMsRef.current = null;
    repCountRef.current = 0;
    setErrorMsg('');
  }, [exerciseId, side, isWeeklyAssessment, stopCamera]);

  useEffect(() => {
    return () => {
      stopCamera();
      poseEngineRef.current?.dispose();
    };
  }, [stopCamera]);

  const startLiveRehab = async () => {
    if (!safetyChecked) {
      setErrorMsg('Hãy đánh dấu xác nhận an toàn trước khi bắt đầu tập.');
      return;
    }
    if (!aeEngine) {
      setErrorMsg('Mô hình AI đang tải, vui lòng đợi 1–2 giây rồi thử lại.');
      return;
    }
    setErrorMsg('');
    setLastOutcomeBanner(null);

    try {
      if (!poseEngineRef.current) {
        poseEngineRef.current = new MediaPipePoseEngine();
      }
      await poseEngineRef.current.initialize(modelVariant);
      poseEngineRef.current.resetFilters();

      const videoEl = videoRef.current;
      if (!videoEl) return;

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;
      videoEl.srcObject = stream;
      await videoEl.play();

      const PREP_DURATION_MS = 5000;
      const CAL_DURATION_MS = 5000;
      const READY_DURATION_MS = 2000;

      let localStage: CollectorStage = 'PREP';
      let prevPhaseLocal: SegmenterPhase = 'IDLE';
      let stageStartMs = performance.now();
      let calFrames: Landmark3D[][] = [];
      let calFrames2D: Landmark3D[][] = [];
      let activeNeutral: NeutralCalibration | null = null;

      setStage('PREP');
      setPrepCountdownSec(5);
      setCalRemainingSec(5);
      setCalProgressPct(0);
      voiceRef.current.speak('Bắt đầu 5 giây đi vào vị trí, hãy ngồi hoặc đứng ngay ngắn');

      const loop = () => {
        if (!videoEl || videoEl.paused || videoEl.ended) return;

        const nowMs = performance.now();

        if (recalibrateRequestRef.current) {
          recalibrateRequestRef.current = false;
          localStage = 'PREP';
          prevPhaseLocal = 'IDLE';
          stageStartMs = nowMs;
          calFrames = [];
          calFrames2D = [];
          activeNeutral = null;
          segmenterRef.current?.reset();
          setErrorMsg('');
          setStage('PREP');
          setPrepCountdownSec(5);
          setCalProgressPct(0);
          voiceRef.current.speak('5 giây vào vị trí để khóa lại mốc chuẩn', 'urgent');
        }

        const frame = poseEngineRef.current?.detectFrame(videoEl, nowMs, 'webcam');
        if (frame) {
          setPoseFrame(frame);
          const p = liveParamsRef.current;

          if (localStage === 'PREP') {
            const framing = checkFramingVisibility(p.exerciseId, p.side, frame.worldLandmarks);
            setFramingOk(framing.ok);
            setFramingMessageVi(framing.messageVi);
            setCurrentAngleDeg(
              Number(
                computePrimaryExcursionDeg(
                  p.exerciseId,
                  p.side,
                  frame.worldLandmarks,
                  frame.landmarks,
                  frame.aspectRatio
                ).toFixed(1)
              )
            );
            setPrepCountdownSec(
              Math.max(1, Math.ceil((PREP_DURATION_MS - (nowMs - stageStartMs)) / 1000))
            );

            if (nowMs - stageStartMs >= PREP_DURATION_MS) {
              localStage = 'CALIBRATING';
              stageStartMs = nowMs;
              calFrames = [];
              calFrames2D = [];
              setStage('CALIBRATING');
              setCalProgressPct(0);
              setCalRemainingSec(5);
              voiceRef.current.speak(
                'Bắt đầu khóa mốc chuẩn trong 5 giây, vui lòng giữ thật yên',
                'urgent'
              );
            }
          } else if (localStage === 'CALIBRATING') {
            const framing = checkFramingVisibility(p.exerciseId, p.side, frame.worldLandmarks);
            setFramingOk(framing.ok);
            setFramingMessageVi(framing.messageVi);
            setCurrentAngleDeg(
              Number(
                computePrimaryExcursionDeg(
                  p.exerciseId,
                  p.side,
                  frame.worldLandmarks,
                  frame.landmarks,
                  frame.aspectRatio
                ).toFixed(1)
              )
            );

            calFrames.push(frame.worldLandmarks);
            calFrames2D.push(frame.landmarks);
            const elapsed = nowMs - stageStartMs;
            setCalProgressPct(Math.min(100, (elapsed / CAL_DURATION_MS) * 100));
            setCalRemainingSec(Math.max(1, Math.ceil((CAL_DURATION_MS - elapsed) / 1000)));

            if (elapsed >= CAL_DURATION_MS) {
              const calRes = buildNeutralCalibration(
                calFrames,
                p.exerciseId,
                p.side,
                calFrames2D,
                frame.aspectRatio
              );
              if (!calRes.ok) {
                setErrorMsg(calRes.reasonVi);
                voiceRef.current.speak('Khóa mốc chuẩn chưa đạt, hãy giữ yên và thử lại', 'urgent');
                localStage = 'PREP';
                stageStartMs = nowMs;
                calFrames = [];
                calFrames2D = [];
                setStage('PREP');
                setPrepCountdownSec(5);
                setCalProgressPct(0);
              } else {
                activeNeutral = calRes.calibration;
                setErrorMsg('');
                segmenterRef.current = new AutoRepSegmenter(p.exerciseId, p.side, activeNeutral, true);
                localStage = 'COUNTDOWN';
                stageStartMs = nowMs;
                setStage('COUNTDOWN');
                setCountdownSec(2);
                voiceRef.current.speak('Khóa mốc chuẩn thành công, chuẩn bị tập', 'urgent');
              }
            }
          } else if (localStage === 'COUNTDOWN') {
            setCountdownSec(
              Math.max(1, Math.ceil((READY_DURATION_MS - (nowMs - stageStartMs)) / 1000))
            );
            if (nowMs - stageStartMs >= READY_DURATION_MS) {
              localStage = 'RECORDING';
              setStage('RECORDING');
              voiceRef.current.speak('Bắt đầu tập');
            }
          } else if (localStage === 'RECORDING' && segmenterRef.current && activeNeutral && p.aeEngine) {
            const out = segmenterRef.current.pushFrame(frame);
            const startedFreshRep = prevPhaseLocal === 'IDLE' && out.phase === 'RECORDING_REP';
            prevPhaseLocal = out.phase;

            setSegmenterPhase(out.phase);
            setCurrentAngleDeg(out.currentAngleDeg);
            setRelTrunkDeg(out.relTrunkDeg);
            setFramingOk(out.framingOk);
            setFramingMessageVi(out.framingMessageVi);

            if (p.exerciseId === 'LE-02' && stsStartMsRef.current === null && startedFreshRep) {
              stsStartMsRef.current = nowMs;
            }

            if (out.completedRep && out.completedRep.passedQuality) {
              const nextIdx = repCountRef.current + 1;
              repCountRef.current = nextIdx;

              const aeOut = p.aeEngine.evaluateRep(
                out.completedRep.features32x16,
                out.completedRep.summary,
                p.exerciseId,
                p.side
              );

              const evalRep = evaluateRepForLevel({
                repIndex: nextIdx,
                exerciseId: p.exerciseId,
                level: p.activeLevel,
                healthyBaselineDeg: p.healthyBaseline,
                romEaseDeg: p.isWeeklyAssessment ? 0 : p.romEaseDeg,
                isWeeklyAssessment: p.isWeeklyAssessment,
                summary: out.completedRep.summary,
                ae: aeOut,
              });

              if (p.exerciseId === 'LE-02' && nextIdx === 5 && stsStartMsRef.current !== null) {
                setStsElapsedSec(Number(((nowMs - stsStartMsRef.current) / 1000).toFixed(1)));
              }

              setSessionReps((prev) => [...prev, evalRep]);
              setInspectedRepIdx(null);
              setLatestFaultyLandmarks(evalRep.passed ? [] : aeOut.faultyLandmarkIndices);
              setShowRepBanner(true);

              if (bannerTimerRef.current !== null) {
                window.clearTimeout(bannerTimerRef.current);
              }
              bannerTimerRef.current = window.setTimeout(() => {
                setShowRepBanner(false);
              }, 3500);

              if (evalRep.passed) {
                voiceRef.current.speak(
                  nextIdx >= p.targetReps
                    ? `Đạt ${Math.round(evalRep.techScorePct)} phần trăm. Đã đủ ${p.targetReps} lượt, bấm lưu buổi tập nhé!`
                    : `Đạt! ${Math.round(evalRep.techScorePct)} phần trăm`,
                  'urgent'
                );
              } else {
                voiceRef.current.speak(
                  `Chưa đạt, ${Math.round(evalRep.techScorePct)} phần trăm. ${evalRep.feedbackCueVi}`,
                  'urgent'
                );
              }
            }
          }
        }

        rafRef.current = requestAnimationFrame(loop);
      };

      rafRef.current = requestAnimationFrame(loop);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể bật Webcam.';
      setErrorMsg(`Lỗi Camera: ${msg}. Vui lòng cấp quyền Camera và thử lại.`);
      setStage('STOPPED');
    }
  };

  const handleSaveSession = async () => {
    if (sessionReps.length === 0) return;
    stopCamera();

    const prevState: ExerciseProgressState = {
      ...activeState,
      currentLevel: activeLevel,
    };
    const { nextState, levelTransition, prescriptionSummaryVi } = applySessionToProgress({
      prevState,
      reps: sessionReps,
      painScore,
      fatigueScore,
      isWeeklyAssessment,
    });

    const record = finalizeSessionRecord({
      exerciseId,
      side,
      prevState,
      nextState,
      levelTransition,
      prescriptionSummaryVi,
      isWeeklyAssessment,
      targetReps,
      reps: sessionReps,
      painScore,
      fatigueScore,
      fiveTimesStsSec: stsElapsedSec ?? undefined,
      shiftId: activeShift.shiftId,
      caNumber: activeShift.caNumber,
    });

    await saveExerciseState(nextState);
    await addRehabSession(record);
    await onSessionCompleted(record);

    setShowFinishDialog(false);
    setLastOutcomeBanner(record);
    setSessionReps([]);
    setInspectedRepIdx(null);
    setLatestFaultyLandmarks([]);
    setManualLevelOverride(null);
    setStsElapsedSec(null);
    stsStartMsRef.current = null;
    repCountRef.current = 0;
  };

  const passedCount = sessionReps.filter((r) => r.passed).length;
  const failedCount = sessionReps.length - passedCount;

  return (
    <div className="space-y-4">
      <video ref={videoRef} playsInline muted className="hidden" />

      {/* 1. SINGLE HORIZONTAL CA TẬP ROADMAP BAR (Real Today Date + Ca 1, Ca 2... + 5 Proposed Exercises) */}
      <section
        aria-label="Lộ trình ca tập hôm nay"
        className="obs-card rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Today's Ca Switcher + Dot Progress */}
          <div className="flex items-center gap-2 pr-2.5 mr-1 border-r border-[#232734]">
            {todayShifts.length > 1 ? (
              <select
                aria-label="Chọn ca tập trong ngày hôm nay"
                value={activeShift.shiftId}
                onChange={(e) => onSelectShift(e.target.value)}
                className="bg-[#151A26] border border-[#2B3752] text-[#8BB8FF] rounded-lg px-2 py-1 text-xs font-extrabold cursor-pointer"
              >
                {todayShifts.map((sh) => {
                  const doneCount = sh.items.filter((i) =>
                    sh.completedExerciseIds.includes(i.exerciseId)
                  ).length;
                  return (
                    <option key={sh.shiftId} value={sh.shiftId}>
                      Ca {sh.caNumber} ({doneCount}/{sh.items.length})
                    </option>
                  );
                })}
              </select>
            ) : (
              <span className="text-xs font-extrabold text-white whitespace-nowrap">
                Ca {activeShift.caNumber}
              </span>
            )}
            <span className="flex items-center gap-1" aria-hidden="true">
              {activeShift.items.map((it) => {
                const done = activeShift.completedExerciseIds.includes(it.exerciseId);
                return (
                  <span
                    key={it.exerciseId}
                    className={`w-2 h-2 rounded-full ${
                      done ? 'bg-[#34D399]' : 'bg-[#2A303E]'
                    }`}
                  />
                );
              })}
            </span>
            <span className="text-xs font-mono font-bold text-[#6EE7B7]">
              {completedInShiftCount}/{activeShift.items.length}
            </span>
          </div>

          {/* 5 Compact Proposed Exercise Chips for this Ca */}
          {activeShift.items.map((item) => {
            const done = activeShift.completedExerciseIds.includes(item.exerciseId);
            const active = !isWeeklyAssessment && exerciseId === item.exerciseId;

            return (
              <button
                key={item.exerciseId}
                type="button"
                onClick={() => {
                  onSelectExercise(item.exerciseId);
                  onToggleWeeklyAssessment(false);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'obs-nav-active'
                    : done
                      ? 'bg-[#10241B] border-[#1F4A36] text-[#6EE7B7] hover:border-[#2E6B4F]'
                      : 'bg-[#14171E] border-[#242834] text-[#B5BDCE] hover:text-white hover:border-[#373E52]'
                }`}
              >
                {done && <Check className="w-3.5 h-3.5 text-[#34D399]" />}
                <span>{item.exerciseId}</span>
                <span className="hidden lg:inline font-medium opacity-80">
                  {SHORT_EX_NAMES[item.exerciseId]}
                </span>
                {!done && item.reason === 'remedial' && (
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-[#351621] text-[#FDA4AF]">
                    +{item.carryOverReps}
                  </span>
                )}
                {!done && item.reason === 'supplementary' && (
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-[#2E2212] text-[#FCD34D]">
                    Bổ trợ
                  </span>
                )}
              </button>
            );
          })}

          {isWeeklyAssessment && (
            <button
              type="button"
              onClick={() => onToggleWeeklyAssessment(false)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold border bg-[#241B38] border-[#6D47C7] text-[#DDD6FE] cursor-pointer whitespace-nowrap"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              Đánh giá tuần
            </button>
          )}
        </div>

        {/* Start New Ca inside TODAY's Real Date */}
        <button
          type="button"
          disabled={!canCreateNewShift}
          onClick={() => void onStartNewShift()}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 whitespace-nowrap transition-all ${
            !canCreateNewShift
              ? 'bg-[#13151B] border border-[#222631] text-[#586071] cursor-not-allowed'
              : allShiftDone
                ? 'obs-btn-primary cursor-pointer'
                : 'bg-[#151B29] hover:bg-[#1C2538] border border-[#273552] text-[#8BB8FF] cursor-pointer'
          }`}
          title={
            !canCreateNewShift
              ? 'Hoàn thành ít nhất 1 bài trong ca hiện tại để mở thêm Ca tập mới'
              : `Mở Ca ${(latestShift?.caNumber ?? 1) + 1} ngay trong hôm nay với phác đồ cập nhật mới nhất`
          }
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Ca {(latestShift?.caNumber ?? 1) + 1}</span>
        </button>
      </section>

      {/* 2. COMPACT ACTION ROW: Active Exercise & Single Target Line | Safety Checkbox + ⚙ Options + Primary CTA */}
      <section className="flex flex-wrap items-center justify-between gap-3 px-0.5">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-[#F5F7FB] leading-tight">
            {spec.code} — {spec.nameVi}
          </h2>
          <p className="text-xs text-[#8B93A4] mt-0.5">
            {isWeeklyAssessment ? 'Đánh giá tuần' : REHAB_LEVELS[activeLevel].nameVi} ·{' '}
            <strong className="text-[#D3D8E3]">≥ {targetAngleDeg}°</strong> ·{' '}
            <strong className="text-[#8BB8FF]">AI ≥ {minTechScorePct}%</strong> · Mục tiêu{' '}
            <strong className="text-[#D3D8E3]">{targetReps} rep</strong> ({side === 'right' ? 'Bên Phải' : 'Bên Trái'})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Compact Inline Safety Check */}
          <label
            title="Không chóng mặt, không đau ngực, dùng ghế tựa chắc chắn sát tường; dừng ngay nếu đau ≥ 7/10"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#13161D] border border-[#232836] text-[11px] font-semibold text-[#A8B0C0] cursor-pointer select-none"
          >
            <input
              type="checkbox"
              checked={safetyChecked}
              onChange={(e) => setSafetyChecked(e.target.checked)}
              className="accent-[#34D399] w-3.5 h-3.5"
            />
            <span>Đã kiểm tra an toàn</span>
          </label>

          {/* ⚙ Single Options Popover */}
          <div ref={optionsPopoverRef} className="relative">
            <button
              type="button"
              aria-label="Tuỳ chọn tập luyện"
              aria-expanded={showOptionsPopover}
              onClick={() => setShowOptionsPopover((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                showOptionsPopover
                  ? 'bg-[#1D283E] border-[#3B5998] text-[#8BB8FF]'
                  : 'bg-[#14171E] border-[#252935] text-[#B8C0D0] hover:text-white'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Tuỳ chọn</span>
            </button>

            {showOptionsPopover && (
              <div className="absolute right-0 mt-2 w-72 rounded-2xl bg-[#14171F] border border-[#2A303E] shadow-2xl p-4 z-50 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <label htmlFor="opt-side" className="text-[#9BA3B5] font-semibold">
                    Bên tập:
                  </label>
                  <select
                    id="opt-side"
                    value={side}
                    onChange={(e) => setSide(e.target.value as ActiveSide)}
                    className="obs-input rounded-lg px-2.5 py-1 text-xs font-bold"
                  >
                    <option value="right">Bên Phải</option>
                    <option value="left">Bên Trái</option>
                  </select>
                </div>

                {!isWeeklyAssessment && (
                  <div className="flex items-center justify-between">
                    <label htmlFor="opt-level" className="text-[#9BA3B5] font-semibold">
                      Cấp độ:
                    </label>
                    <select
                      id="opt-level"
                      value={activeLevel}
                      onChange={(e) => setManualLevelOverride(Number(e.target.value) as RehabLevel)}
                      className="obs-input rounded-lg px-2.5 py-1 text-xs font-bold text-[#8BB8FF]"
                    >
                      {([1, 2, 3, 4] as RehabLevel[]).map((lv) => (
                        <option key={lv} value={lv}>
                          Cấp {lv} (AI ≥ {REHAB_LEVELS[lv].minTechScorePct}%)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <label htmlFor="opt-pose" className="text-[#9BA3B5] font-semibold">
                    Khung xương:
                  </label>
                  <select
                    id="opt-pose"
                    value={modelVariant}
                    onChange={(e) => setModelVariant(e.target.value as PoseModelVariant)}
                    className="obs-input rounded-lg px-2.5 py-1 text-xs font-semibold"
                  >
                    <option value="full">Full (Chuẩn)</option>
                    <option value="lite">Lite (Nhanh)</option>
                  </select>
                </div>

                <div className="pt-2 border-t border-[#222733] space-y-2">
                  <label className="flex items-center justify-between cursor-pointer text-[#D3D8E3]">
                    <span>Lật gương video</span>
                    <input
                      type="checkbox"
                      checked={mirrorVideo}
                      onChange={(e) => setMirrorVideo(e.target.checked)}
                      className="accent-[#7CA8FA]"
                    />
                  </label>

                  <label className="flex items-center justify-between cursor-pointer text-[#D3D8E3]">
                    <span className="inline-flex items-center gap-1.5">
                      {voiceEnabled ? <Volume2 className="w-3.5 h-3.5 text-[#8BB8FF]" /> : <VolumeX className="w-3.5 h-3.5 text-[#687082]" />}
                      Giọng nói tiếng Việt
                    </span>
                    <input
                      type="checkbox"
                      checked={voiceEnabled}
                      onChange={(e) => setVoiceEnabled(e.target.checked)}
                      className="accent-[#7CA8FA]"
                    />
                  </label>

                  <label className="flex items-center justify-between cursor-pointer text-[#C4B5FD]">
                    <span>Chế độ Đánh giá tuần</span>
                    <input
                      type="checkbox"
                      checked={isWeeklyAssessment}
                      onChange={(e) => onToggleWeeklyAssessment(e.target.checked)}
                      className="accent-[#A78BFA]"
                    />
                  </label>
                </div>

                {restedExercise && (
                  <div className="pt-2 border-t border-[#222733]">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectExercise(restedExercise.id);
                        onToggleWeeklyAssessment(false);
                        setShowOptionsPopover(false);
                      }}
                      className="w-full py-1.5 px-2.5 rounded-lg bg-[#1A1E28] hover:bg-[#232938] text-[11px] text-[#9BA3B5] hover:text-white text-left cursor-pointer"
                    >
                      Mở bài tập bổ sung: <strong>{restedExercise.code}</strong> ({SHORT_EX_NAMES[restedExercise.id]})
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Primary Camera / Save Buttons */}
          {stage === 'STOPPED' ? (
            <button
              type="button"
              disabled={!aeEngine}
              onClick={() => void startLiveRehab()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl obs-btn-primary disabled:opacity-40 font-bold text-xs sm:text-sm cursor-pointer"
            >
              <Camera className="w-4 h-4" aria-hidden="true" />
              Bật Camera
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  recalibrateRequestRef.current = true;
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#161920] hover:bg-[#1E222C] border border-[#2A303E] text-[#D3D8E3] font-bold text-xs cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Khóa mốc 0
              </button>
              <button
                type="button"
                onClick={stopCamera}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#341620] hover:bg-[#481D2B] border border-[#722A3F] text-[#FDA4AF] font-bold text-xs cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
                Dừng
              </button>
            </>
          )}

          {sessionReps.length > 0 && (
            <button
              type="button"
              onClick={() => {
                stopCamera();
                setShowFinishDialog(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#143024] hover:bg-[#1A4231] border border-[#2B6E51] text-[#6EE7B7] font-extrabold text-xs sm:text-sm cursor-pointer"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              Lưu buổi ({sessionReps.length}/{targetReps})
            </button>
          )}
        </div>
      </section>

      {/* Post-Session Saved Outcome Toast (Compact 1-Row) */}
      {lastOutcomeBanner && (
        <div
          role="status"
          className="rounded-xl bg-[#10251C] border border-[#235740] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span className="text-[#D1FAE5] flex items-center gap-2">
            <Award className="w-4 h-4 text-[#6EE7B7] shrink-0" />
            <span>
              <strong className="text-[#6EE7B7]">Đã lưu {lastOutcomeBanner.exerciseId}</strong> (
              {lastOutcomeBanner.passedReps}/{lastOutcomeBanner.totalReps} đạt · AI{' '}
              {lastOutcomeBanner.avgTechScorePct}%): {lastOutcomeBanner.prescriptionSummaryVi}
            </span>
          </span>
          <button
            type="button"
            onClick={onNavigateDashboard}
            className="text-[#6EE7B7] hover:underline font-bold cursor-pointer shrink-0"
          >
            Xem Tiến độ →
          </button>
        </div>
      )}

      {(errorMsg || aeLoadError) && (
        <div
          role="alert"
          className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl bg-[#2E131B] border border-[#6E273B] text-[#FECDD3] text-xs font-medium"
        >
          <AlertTriangle className="w-4 h-4 text-[#FB7185] shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg || aeLoadError}</span>
        </div>
      )}

      {/* 3. VIDEO-FIRST STAGE (8 cols) + SINGLE COMPACT DIAGNOSIS COLUMN (4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8 space-y-2.5">
          <RehabCanvas
            videoRef={videoRef}
            poseFrame={poseFrame}
            exerciseId={exerciseId}
            side={side}
            level={activeLevel}
            isWeeklyAssessment={isWeeklyAssessment}
            targetAngleDeg={targetAngleDeg}
            minTechScorePct={minTechScorePct}
            targetReps={targetReps}
            completedReps={sessionReps.length}
            passedReps={passedCount}
            failedReps={failedCount}
            stage={stage}
            prepCountdownSec={prepCountdownSec}
            calRemainingSec={calRemainingSec}
            calibrationProgressPct={calProgressPct}
            countdownSec={countdownSec}
            segmenterPhase={segmenterPhase}
            currentAngleDeg={currentAngleDeg}
            relTrunkDeg={relTrunkDeg}
            framingOk={framingOk}
            framingMessageVi={framingMessageVi}
            mirrorVideo={mirrorVideo}
            latestRep={latestRep}
            showRepBanner={showRepBanner}
            faultyLandmarks={latestFaultyLandmarks}
          />

          {exerciseId === 'LE-02' && stsElapsedSec !== null && (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#1A1830] border border-[#3E3572] text-[#DDD6FE] text-xs font-semibold">
              <Timer className="w-4 h-4 text-[#A78BFA]" aria-hidden="true" />
              <span>
                5xSTS: <strong className="text-white">{stsElapsedSec}s</strong>{' '}
                {stsElapsedSec <= 12 ? '(Đạt ngưỡng an toàn < 12s)' : '(Mục tiêu < 12s)'}
              </span>
            </div>
          )}
        </div>

        {/* Right: Single Latest-Rep Diagnosis Card + Compact Rep Dots + Minimal Pose Cue */}
        <div className="xl:col-span-4 space-y-3.5">
          <div className="obs-card rounded-2xl p-4 space-y-4">
            {/* Compact Rep Progress Dots (✓ / ✗) */}
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#1F232D]">
              <span className="text-xs font-bold text-[#F1F4F9] inline-flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#7CA8FA]" />
                Kết quả lượt tập
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {Array.from({ length: Math.max(targetReps, sessionReps.length) }).map((_, i) => {
                  const rep = sessionReps[i];
                  if (!rep) {
                    return (
                      <span
                        key={i}
                        className="w-6 h-6 rounded-full border border-dashed border-[#2C3240] bg-[#101218] text-[10px] font-mono text-[#575F70] flex items-center justify-center"
                      >
                        {i + 1}
                      </span>
                    );
                  }
                  const isSelected = displayedRep?.repIndex === rep.repIndex;
                  return (
                    <button
                      key={rep.repIndex}
                      type="button"
                      onClick={() => setInspectedRepIdx(rep.repIndex)}
                      title={`Rep #${rep.repIndex}: ${rep.techScorePct}% · ${rep.peakAngleDeg}°`}
                      className={`w-6 h-6 rounded-full flex items-center justify-center border cursor-pointer transition-transform ${
                        isSelected ? 'scale-110 ring-2 ring-[#7CA8FA]/60' : ''
                      } ${
                        rep.passed
                          ? 'bg-[#122B20] border-[#296349] text-[#6EE7B7]'
                          : rep.failReason === 'rom_shortfall'
                            ? 'bg-[#2C2011] border-[#664A1F] text-[#FCD34D]'
                            : 'bg-[#31151E] border-[#6E273B] text-[#FDA4AF]'
                      }`}
                    >
                      {rep.passed ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {displayedRep ? (
              <div className="space-y-3.5">
                {/* Score + Single Cue */}
                <div
                  className={`p-3.5 rounded-xl border ${
                    displayedRep.passed
                      ? 'bg-[#10251C] border-[#22513C]'
                      : displayedRep.failReason === 'rom_shortfall'
                        ? 'bg-[#251D10] border-[#57411C]'
                        : 'bg-[#2A131B] border-[#66263A]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-bold flex items-center gap-1.5 ${
                        displayedRep.passed
                          ? 'text-[#6EE7B7]'
                          : displayedRep.failReason === 'rom_shortfall'
                            ? 'text-[#FCD34D]'
                            : 'text-[#FDA4AF]'
                      }`}
                    >
                      {displayedRep.passed ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 shrink-0" />
                      )}
                      Rep #{displayedRep.repIndex} · {displayedRep.feedbackTitleVi}
                    </span>
                    <span className="text-2xl font-extrabold tabular-nums text-white">
                      {displayedRep.techScorePct}%
                    </span>
                  </div>
                  <p className="text-xs text-[#CBD2E0] mt-1.5 leading-relaxed">
                    {displayedRep.feedbackCueVi}
                  </p>
                  <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between text-[11px] text-[#9BA3B5]">
                    <span>
                      Góc: <strong className="text-white">{displayedRep.peakAngleDeg}°</strong>
                    </span>
                    <span>
                      LSI: <strong className="text-[#8BB8FF]">{displayedRep.lsiPct}%</strong>
                    </span>
                  </div>
                </div>

                {/* 3 Error Group Bars */}
                <div className="space-y-2">
                  {(
                    [
                      ['trunk_lean', 'Trục lưng', 'bg-[#F59E0B]'],
                      ['joint_comp', 'Khớp lân cận', 'bg-[#FB7185]'],
                      ['uncontrolled', 'Nhịp & Tốc độ', 'bg-[#A78BFA]'],
                    ] as const
                  ).map(([key, labelVi, barColor]) => {
                    const pct = displayedRep.groupSharePct[key];
                    const isDom = !displayedRep.passed && displayedRep.dominantErrorGroup === key;
                    return (
                      <div key={key} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className={isDom ? 'font-bold text-[#FDA4AF]' : 'text-[#9BA3B5]'}>
                            {isDom ? '⚠ ' : ''}
                            {labelVi}
                          </span>
                          <span className="font-mono font-bold text-[#D3D8E3]">{pct}%</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#1E222D] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${barColor}`}
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#8890A1] leading-relaxed py-3 text-center">
                Bấm <strong className="text-[#8BB8FF]">Bật Camera</strong> và tập 1 lượt — điểm kỹ
                thuật AI và phân tích 3 nhóm khớp sẽ hiện ngay tại đây.
              </p>
            )}
          </div>

          {/* Minimal Pose Reference Thumbnail */}
          <div className="obs-card-subtle rounded-2xl p-3 flex items-center gap-3">
            <img
              src={spec.guideImage}
              alt={`Minh họa ${spec.nameVi}`}
              className="w-16 h-16 rounded-xl object-cover bg-white/95 border border-[#2B303E] shrink-0"
            />
            <p className="text-[11px] text-[#9BA3B5] leading-relaxed">{spec.correctCueVi}</p>
          </div>
        </div>
      </div>

      {/* Native <dialog> Post-Session Pain & Fatigue Check-in */}
      <dialog
        ref={finishDialogRef}
        onCancel={(e) => {
          e.preventDefault();
          setShowFinishDialog(false);
        }}
        className="m-auto w-[min(92vw,28rem)] rounded-2xl p-0 border border-[#2A303E] bg-[#13161D] text-[#EEF1F6] shadow-2xl backdrop:bg-black/75 overscroll-contain"
      >
        <div className="p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-white">Hoàn tất {spec.code}</h2>
            <p className="text-xs text-[#9BA3B5] mt-1">
              Đạt <strong className="text-[#6EE7B7]">{passedCount}</strong>/{sessionReps.length} rep
              (Ca {activeShift.caNumber}). Chấm nhanh Đau &amp; Mệt để cập nhật phác đồ cho ca tiếp theo.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="pain-slider" className="flex justify-between text-xs font-bold mb-1.5">
                <span className="text-[#D3D8E3]">Mức độ đau (0–10):</span>
                <span className={painScore >= 7 ? 'text-[#FDA4AF]' : 'text-[#8BB8FF]'}>
                  {painScore}/10
                </span>
              </label>
              <input
                id="pain-slider"
                type="range"
                min={0}
                max={10}
                value={painScore}
                onChange={(e) => setPainScore(Number(e.target.value))}
                className="w-full accent-[#7CA8FA]"
              />
              {painScore >= 7 && (
                <p className="text-[11px] text-[#FDA4AF] font-semibold mt-1">
                  ⚠ Đau ≥ 7/10: Tự động hạ cấp bảo vệ khớp, không giao tập bù.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="fatigue-slider" className="flex justify-between text-xs font-bold mb-1.5">
                <span className="text-[#D3D8E3]">Mức độ mệt (0–10):</span>
                <span className="text-[#8BB8FF]">{fatigueScore}/10</span>
              </label>
              <input
                id="fatigue-slider"
                type="range"
                min={0}
                max={10}
                value={fatigueScore}
                onChange={(e) => setFatigueScore(Number(e.target.value))}
                className="w-full accent-[#7CA8FA]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#222733]">
            <button
              type="button"
              onClick={() => setShowFinishDialog(false)}
              className="px-4 py-2 rounded-xl bg-[#1A1E27] border border-[#2C3240] text-xs font-bold text-[#C7CDD9] hover:text-white cursor-pointer"
            >
              Tập tiếp
            </button>
            <button
              type="button"
              onClick={() => void handleSaveSession()}
              className="px-5 py-2 rounded-xl obs-btn-primary text-xs font-extrabold cursor-pointer"
            >
              Lưu &amp; Tick hoàn thành ✓
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
};
