/**
 * Realtime AI Rehabilitation Trainer Studio (Obsidian Dark UI + Daily Roadmap Checklist).
 * Powered by the user's own PyTorch-trained MLP-AE Conditional Temporal Autoencoder
 * running 100% locally in the browser (< 1 ms/rep) on top of 33-point MediaPipe 3D pose.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  CalendarCheck2,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  FastForward,
  RotateCcw,
  Save,
  ShieldAlert,
  Sparkles,
  Square,
  Target,
  Timer,
  Volume2,
  VolumeX,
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
  DailyRoadmapRecord,
  EvaluatedRepRecord,
  ExerciseProgressState,
  PatientProfile,
  RehabLevel,
  RehabSessionRecord,
} from '../../types/rehab';
import type { CollectorStage } from '../CollectorCanvas';
import { VietnameseVoiceCoach } from '../VoiceCoach';
import { RehabCanvas } from './RehabCanvas';

interface RehabTrainerStudioProps {
  profile: PatientProfile;
  exerciseStates: Record<ExerciseId, ExerciseProgressState>;
  dailyRoadmap: DailyRoadmapRecord;
  selectedExerciseId: ExerciseId;
  onSelectExercise: (id: ExerciseId) => void;
  isWeeklyAssessment: boolean;
  onToggleWeeklyAssessment: (weekly: boolean) => void;
  onAdvanceNextDay: () => Promise<void>;
  onSessionCompleted: (session: RehabSessionRecord) => Promise<void>;
  onNavigateDashboard: () => void;
}

export const RehabTrainerStudio: React.FC<RehabTrainerStudioProps> = ({
  profile,
  exerciseStates,
  dailyRoadmap,
  selectedExerciseId,
  onSelectExercise,
  isWeeklyAssessment,
  onToggleWeeklyAssessment,
  onAdvanceNextDay,
  onSessionCompleted,
  onNavigateDashboard,
}) => {
  const exerciseId = selectedExerciseId;
  const [side, setSide] = useState<ActiveSide>(profile.affectedSide);
  const [manualLevelOverride, setManualLevelOverride] = useState<RehabLevel | null>(null);
  const [modelVariant, setModelVariant] = useState<PoseModelVariant>('full');
  const [mirrorVideo, setMirrorVideo] = useState<boolean>(true);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(true);
  const [redFlagConfirmed, setRedFlagConfirmed] = useState<boolean>(false);

  // Trained MLP-AE engine state
  const [aeEngine, setAeEngine] = useState<ConditionalAutoencoderEngine | null>(null);
  const [aeLoadError, setAeLoadError] = useState<string>('');

  // Live capture & inference state
  const [stage, setStage] = useState<CollectorStage>('STOPPED');
  const [prepCountdownSec, setPrepCountdownSec] = useState<number>(5);
  const [calRemainingSec, setCalRemainingSec] = useState<number>(5);
  const [calProgressPct, setCalProgressPct] = useState<number>(0);
  const [countdownSec, setCountdownSec] = useState<number>(2);
  const [engineStatus, setEngineStatus] = useState<string>('Sẵn sàng');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const [poseFrame, setPoseFrame] = useState<PoseFrameResult | null>(null);
  const [segmenterPhase, setSegmenterPhase] = useState<SegmenterPhase>('IDLE');
  const [currentAngleDeg, setCurrentAngleDeg] = useState<number>(0);
  const [relTrunkDeg, setRelTrunkDeg] = useState<number>(0);
  const [framingOk, setFramingOk] = useState<boolean>(true);
  const [framingMessageVi, setFramingMessageVi] = useState<string>('');
  const [neutralCal, setNeutralCal] = useState<NeutralCalibration | null>(null);

  // Current session rep log + post-rep banner + 5xSTS stopwatch
  const [sessionReps, setSessionReps] = useState<EvaluatedRepRecord[]>([]);
  const [latestRep, setLatestRep] = useState<EvaluatedRepRecord | null>(null);
  const [latestFaultyLandmarks, setLatestFaultyLandmarks] = useState<number[]>([]);
  const [showRepBanner, setShowRepBanner] = useState<boolean>(false);
  const [stsElapsedSec, setStsElapsedSec] = useState<number | null>(null);

  // Post-session Pain/Fatigue dialog + outcome summary
  const [showFinishDialog, setShowFinishDialog] = useState<boolean>(false);
  const [painScore, setPainScore] = useState<number>(1);
  const [fatigueScore, setFatigueScore] = useState<number>(2);
  const [lastOutcomeBanner, setLastOutcomeBanner] = useState<{
    session: RehabSessionRecord;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const poseEngineRef = useRef<MediaPipePoseEngine | null>(null);
  const segmenterRef = useRef<AutoRepSegmenter | null>(null);
  const voiceRef = useRef<VietnameseVoiceCoach>(new VietnameseVoiceCoach());
  const recalibrateRequestRef = useRef<boolean>(false);
  const finishDialogRef = useRef<HTMLDialogElement | null>(null);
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
    const dlg = finishDialogRef.current;
    if (!dlg) return;
    if (showFinishDialog && !dlg.open) {
      dlg.showModal();
    } else if (!showFinishDialog && dlg.open) {
      dlg.close();
    }
  }, [showFinishDialog]);

  const activePlanItem = dailyRoadmap.items.find((p) => p.exerciseId === exerciseId);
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

  const completedTodayCount = dailyRoadmap.items.filter((it) =>
    dailyRoadmap.completedExerciseIds.includes(it.exerciseId)
  ).length;
  const isCurrentDoneToday = dailyRoadmap.completedExerciseIds.includes(exerciseId);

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
    setNeutralCal(null);
    setSessionReps([]);
    setLatestRep(null);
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
    if (!aeEngine) {
      setErrorMsg('Mô hình MLP-AE đang tải, vui lòng đợi 1–2 giây rồi thử lại.');
      return;
    }
    setErrorMsg('');
    setLastOutcomeBanner(null);

    try {
      if (!poseEngineRef.current) {
        poseEngineRef.current = new MediaPipePoseEngine();
      }
      await poseEngineRef.current.initialize(modelVariant, setEngineStatus);
      poseEngineRef.current.resetFilters();

      const videoEl = videoRef.current;
      if (!videoEl) return;

      setEngineStatus('Đang bật Webcam cục bộ...');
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
      setEngineStatus(`5 giây vào vị trí chuẩn bị (${poseEngineRef.current.delegate})...`);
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
          setEngineStatus('5 giây vào vị trí để khóa lại mốc chuẩn...');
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
              setEngineStatus(`Đang khóa mốc chuẩn 5 giây (${poseEngineRef.current?.delegate})...`);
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
                setNeutralCal(activeNeutral);
                setErrorMsg('');
                segmenterRef.current = new AutoRepSegmenter(p.exerciseId, p.side, activeNeutral, true);
                localStage = 'COUNTDOWN';
                stageStartMs = nowMs;
                setStage('COUNTDOWN');
                setCountdownSec(2);
                voiceRef.current.speak('Khóa mốc chuẩn thành công, chuẩn bị tập với AI', 'urgent');
              }
            }
          } else if (localStage === 'COUNTDOWN') {
            setCountdownSec(
              Math.max(1, Math.ceil((READY_DURATION_MS - (nowMs - stageStartMs)) / 1000))
            );
            if (nowMs - stageStartMs >= READY_DURATION_MS) {
              localStage = 'RECORDING';
              setStage('RECORDING');
              setEngineStatus(
                `Đang chạy AI MLP-AE trực tiếp (${poseEngineRef.current?.delegate})`
              );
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
              setLatestRep(evalRep);
              setLatestFaultyLandmarks(evalRep.passed ? [] : aeOut.faultyLandmarkIndices);
              setShowRepBanner(true);

              if (bannerTimerRef.current !== null) {
                window.clearTimeout(bannerTimerRef.current);
              }
              bannerTimerRef.current = window.setTimeout(() => {
                setShowRepBanner(false);
              }, 3800);

              if (evalRep.passed) {
                voiceRef.current.speak(
                  nextIdx >= p.targetReps
                    ? `Đạt ${Math.round(evalRep.techScorePct)} phần trăm. Đã đủ ${p.targetReps} lượt tập, bấm lưu buổi tập nhé!`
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
    });

    await saveExerciseState(nextState);
    await addRehabSession(record);
    await onSessionCompleted(record);

    setShowFinishDialog(false);
    setLastOutcomeBanner({ session: record });
    setSessionReps([]);
    setLatestRep(null);
    setLatestFaultyLandmarks([]);
    setManualLevelOverride(null);
    setStsElapsedSec(null);
    stsStartMsRef.current = null;
    repCountRef.current = 0;
  };

  const passedCount = sessionReps.filter((r) => r.passed).length;
  const failedCount = sessionReps.length - passedCount;

  return (
    <div className="space-y-5">
      <video ref={videoRef} playsInline muted className="hidden" />

      {/* Top Header Row (Reference-matched: Crisp Title + Primary Periwinkle CTA) */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#F5F7FB]">
            {isWeeklyAssessment
              ? 'Đánh Giá Tuần Chuẩn Hóa'
              : `Lộ Trình Ngày ${dailyRoadmap.dayNumber}`}
          </h2>
          <p className="text-xs sm:text-sm text-[#8B93A4] mt-0.5">
            {isWeeklyAssessment
              ? 'Mốc góc & điểm AI cố định (≥ 75%) để so sánh công bằng giữa các tuần phục hồi.'
              : `${dailyRoadmap.focusLabelVi} • Hoàn thành từng bài để tick xanh lộ trình hôm nay.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setVoiceEnabled((v) => !v)}
            aria-label={voiceEnabled ? 'Tắt giọng nói' : 'Bật giọng nói'}
            className={`p-2.5 rounded-xl border cursor-pointer transition-colors ${
              voiceEnabled
                ? 'bg-[#172033] border-[#2C4678] text-[#8BB8FF]'
                : 'bg-[#14171D] border-[#252934] text-[#6E7687]'
            }`}
          >
            {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          {stage === 'STOPPED' ? (
            <button
              type="button"
              disabled={!aeEngine}
              onClick={() => void startLiveRehab()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl obs-btn-primary disabled:opacity-40 font-bold text-xs sm:text-sm cursor-pointer transition-all"
            >
              <Camera className="w-4 h-4" aria-hidden="true" />
              Bật Camera &amp; Tập AI
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  recalibrateRequestRef.current = true;
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#161920] hover:bg-[#1E222C] border border-[#2A303E] text-[#D3D8E3] font-bold text-xs cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Khóa mốc 0
              </button>
              <button
                type="button"
                onClick={stopCamera}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#341620] hover:bg-[#481D2B] border border-[#722A3F] text-[#FDA4AF] font-bold text-xs cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
                Dừng Camera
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
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#143024] hover:bg-[#1A4231] border border-[#2B6E51] text-[#6EE7B7] font-extrabold text-xs sm:text-sm cursor-pointer"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              Lưu buổi ({sessionReps.length} rep)
            </button>
          )}
        </div>
      </div>

      {/* 3 Precision Obsidian KPI Cards (Mirroring Screenshot Top Stat Row) */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="obs-card rounded-2xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#9BA3B5]">Tiến độ Ngày {dailyRoadmap.dayNumber}</span>
            <span className="w-7 h-7 rounded-lg bg-[#1A1D25] border border-[#282D3A] flex items-center justify-center text-[#6EE7B7]">
              <CalendarCheck2 className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight tabular-nums text-[#F5F7FB]">
              {completedTodayCount}
              <span className="text-lg text-[#687082] font-semibold">/{dailyRoadmap.items.length}</span>
            </span>
            {completedTodayCount >= dailyRoadmap.items.length && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#132C21] text-[#6EE7B7] border border-[#22513C]">
                • Hoàn tất!
              </span>
            )}
          </div>
          <div className="mt-1.5 text-[11px] text-[#788092]">
            {completedTodayCount >= dailyRoadmap.items.length
              ? 'Đã xong đủ 5 bài hôm nay — bấm Sang Ngày tiếp theo!'
              : `Còn ${dailyRoadmap.items.length - completedTodayCount} bài trong lộ trình hôm nay`}
          </div>
        </div>

        <div className="obs-card rounded-2xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#9BA3B5]">Mục tiêu bài đang tập</span>
            <span className="w-7 h-7 rounded-lg bg-[#1A1D25] border border-[#282D3A] flex items-center justify-center text-[#8BB8FF]">
              <Target className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight tabular-nums text-[#F5F7FB]">
              {targetAngleDeg}°
            </span>
            <span className="text-xs font-bold text-[#8BB8FF]">AI ≥ {minTechScorePct}%</span>
          </div>
          <div className="mt-1.5 text-[11px] text-[#788092] truncate">
            {spec.code} · {isWeeklyAssessment ? 'Đánh giá tuần' : REHAB_LEVELS[activeLevel].nameVi}
          </div>
        </div>

        <div className="obs-card rounded-2xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#9BA3B5]">Lượt tập phiên hiện tại</span>
            <span className="w-7 h-7 rounded-lg bg-[#1A1D25] border border-[#282D3A] flex items-center justify-center text-[#C4B5FD]">
              <Activity className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight tabular-nums text-[#F5F7FB]">
              {sessionReps.length}
              <span className="text-lg text-[#687082] font-semibold">/{targetReps}</span>
            </span>
            {latestRep && (
              <span
                className={`text-xs font-bold ${
                  latestRep.passed ? 'text-[#6EE7B7]' : 'text-[#FDA4AF]'
                }`}
              >
                Gần nhất {latestRep.techScorePct}%
              </span>
            )}
          </div>
          <div className="mt-1.5 text-[11px] text-[#788092]">
            Đạt <strong className="text-[#6EE7B7]">{passedCount}</strong> • Chưa đạt{' '}
            <strong className="text-[#FDA4AF]">{failedCount}</strong>
            {isCurrentDoneToday && ' • ✓ Đã tick hôm nay'}
          </div>
        </div>
      </section>

      {/* Pre-Session Red-Flag Safety Banner (Compact Dark Amber) */}
      {!redFlagConfirmed && (
        <div className="rounded-2xl bg-[#221A10] border border-[#4D3819] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 text-[#FBBF24] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs text-[#FDE68A]/90 leading-relaxed">
              <strong className="text-[#FDE68A]">Kiểm tra an toàn trước buổi tập:</strong> Đảm bảo
              không chóng mặt, không đau ngực/khó thở và dùng ghế tựa chắc chắn đặt sát tường. Dừng
              ngay nếu đau tăng ≥ 7/10.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRedFlagConfirmed(true)}
            className="px-3.5 py-1.5 rounded-xl bg-[#3A2B14] hover:bg-[#4F3B1B] border border-[#745524] text-[#FDE68A] text-xs font-bold cursor-pointer shrink-0"
          >
            Đã kiểm tra &amp; Sẵn sàng
          </button>
        </div>
      )}

      {/* Post-Session Prescription Outcome Banner */}
      {lastOutcomeBanner && (
        <div
          role="status"
          className="rounded-2xl bg-[#10251C] border border-[#235740] p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[#6EE7B7] font-bold text-sm">
              <Award className="w-4 h-4" aria-hidden="true" />
              Đã lưu &amp; tick hoàn thành {lastOutcomeBanner.session.exerciseId} (
              {lastOutcomeBanner.session.passedReps}/{lastOutcomeBanner.session.totalReps} rep đạt •
              AI {lastOutcomeBanner.session.avgTechScorePct}% • LSI{' '}
              {lastOutcomeBanner.session.avgLsiPct}%)
            </div>
            <p className="text-xs text-[#D1FAE5]/90">
              <strong>Cập nhật cho Ngày {dailyRoadmap.dayNumber + 1}:</strong>{' '}
              {lastOutcomeBanner.session.prescriptionSummaryVi}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void onAdvanceNextDay()}
              className="px-3 py-2 rounded-xl bg-[#172338] hover:bg-[#1E2E4A] border border-[#304C80] text-[#8BB8FF] text-xs font-bold cursor-pointer"
            >
              Xem Ngày {dailyRoadmap.dayNumber + 1} →
            </button>
            <button
              type="button"
              onClick={onNavigateDashboard}
              className="px-3.5 py-2 rounded-xl obs-btn-primary text-xs font-bold cursor-pointer"
            >
              Xem Biểu Đồ Thật
            </button>
          </div>
        </div>
      )}

      {/* Today's 5-Exercise Roadmap Cards (With Live ✓ Completion Checkmarks) */}
      <section className="obs-card rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#7CA8FA]" aria-hidden="true" />
            <h3 className="text-xs sm:text-sm font-bold text-[#F1F4F9]">
              Lộ Trình 5 Bài Hôm Nay (Ngày {dailyRoadmap.dayNumber} • {completedTodayCount}/
              {dailyRoadmap.items.length} hoàn thành)
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleWeeklyAssessment(!isWeeklyAssessment)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                isWeeklyAssessment
                  ? 'bg-[#251B3A] border-[#6D47C7] text-[#DDD6FE]'
                  : 'bg-[#171A22] border-[#272C39] text-[#A2AAB9] hover:text-white'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              {isWeeklyAssessment ? 'Đang bật Đánh giá tuần' : 'Đánh giá tuần'}
            </button>
            <button
              type="button"
              onClick={() => void onAdvanceNextDay()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-[#172033] hover:bg-[#1F2C47] border border-[#2D4470] text-[#8BB8FF] cursor-pointer"
            >
              <FastForward className="w-3 h-3" />
              Sang Ngày {dailyRoadmap.dayNumber + 1}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {dailyRoadmap.items.map((item) => {
            const ex = EXERCISE_SPECS[item.exerciseId];
            const done = dailyRoadmap.completedExerciseIds.includes(item.exerciseId);
            const selected = !isWeeklyAssessment && exerciseId === item.exerciseId;
            const liveState = exerciseStates[item.exerciseId];
            const hasNextDayCarry = liveState.pendingCarryOverReps > 0;

            return (
              <button
                key={item.exerciseId}
                type="button"
                onClick={() => {
                  onSelectExercise(item.exerciseId);
                  onToggleWeeklyAssessment(false);
                }}
                className={`text-left p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                  selected
                    ? 'bg-gradient-to-b from-[#1A253C] to-[#131A29] border-[#4A76C5] shadow-[0_0_20px_rgba(124,168,250,0.16)]'
                    : done
                      ? 'bg-[#101C17] border-[#1F4433] hover:border-[#2C644A]'
                      : 'bg-[#13151B] border-[#222631] hover:border-[#343B4D]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      done
                        ? 'bg-[#132C21] text-[#6EE7B7] border border-[#22513C]'
                        : item.reason === 'remedial'
                          ? 'bg-[#31151E] text-[#FDA4AF] border border-[#612336]'
                          : item.reason === 'supplementary'
                            ? 'bg-[#2C2011] text-[#FCD34D] border border-[#5B411B]'
                            : 'bg-[#1C202B] text-[#A2AAB9] border border-[#2D3343]'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-current" />
                    {done
                      ? 'Đã xong ✓'
                      : item.reason === 'remedial'
                        ? `Tập bù +${item.carryOverReps}`
                        : item.reason === 'supplementary'
                          ? 'Bổ trợ khớp'
                          : `Cấp ${item.level}`}
                  </span>
                  <span className="text-[11px] font-mono font-bold text-[#8B93A4]">
                    {item.totalTargetReps} rep
                  </span>
                </div>

                <div>
                  <div className="text-xs font-bold text-[#F1F4F9] leading-snug">
                    {ex.code} — {ex.nameVi.split('(')[0].trim()}
                  </div>
                  <div className="text-[11px] text-[#7D8597] mt-0.5">
                    ≥ {item.targetAngleDeg}° • AI ≥ {item.minTechScorePct}%
                  </div>
                  {done && hasNextDayCarry && (
                    <div className="text-[10px] text-[#FDA4AF] mt-1 font-semibold">
                      ↳ Mai: Tập bù +{liveState.pendingCarryOverReps} rep
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Compact Dark Config Strip */}
      <section className="obs-card-subtle rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1.5">
            <label htmlFor="rehab-ex-pick" className="text-[#7E8799] font-semibold">
              Động tác:
            </label>
            <select
              id="rehab-ex-pick"
              value={exerciseId}
              onChange={(e) => onSelectExercise(e.target.value as ExerciseId)}
              className="obs-input rounded-lg px-2.5 py-1.5 font-bold text-xs"
            >
              {EXERCISE_LIST.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.code} — {ex.nameVi}
                </option>
              ))}
            </select>
          </div>

          <div className="inline-flex items-center gap-1.5">
            <label htmlFor="rehab-side-pick" className="text-[#7E8799] font-semibold">
              Bên:
            </label>
            <select
              id="rehab-side-pick"
              value={side}
              onChange={(e) => setSide(e.target.value as ActiveSide)}
              className="obs-input rounded-lg px-2.5 py-1.5 font-bold text-xs"
            >
              <option value="right">Bên Phải</option>
              <option value="left">Bên Trái</option>
            </select>
          </div>

          {!isWeeklyAssessment && (
            <div className="inline-flex items-center gap-1.5">
              <label htmlFor="rehab-level-pick" className="text-[#7E8799] font-semibold">
                Cấp:
              </label>
              <select
                id="rehab-level-pick"
                value={activeLevel}
                onChange={(e) => setManualLevelOverride(Number(e.target.value) as RehabLevel)}
                className="obs-input rounded-lg px-2.5 py-1.5 font-bold text-xs text-[#8BB8FF]"
              >
                {([1, 2, 3, 4] as RehabLevel[]).map((lv) => (
                  <option key={lv} value={lv}>
                    {REHAB_LEVELS[lv].nameVi} (AI ≥ {REHAB_LEVELS[lv].minTechScorePct}%)
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1.5">
            <label htmlFor="rehab-mp-var" className="text-[#7E8799] font-semibold">
              Pose:
            </label>
            <select
              id="rehab-mp-var"
              value={modelVariant}
              onChange={(e) => setModelVariant(e.target.value as PoseModelVariant)}
              className="obs-input rounded-lg px-2 py-1 text-xs font-semibold"
            >
              <option value="full">Full (Chuẩn)</option>
              <option value="lite">Lite (Nhanh)</option>
            </select>
          </div>

          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#B5BDCE]">
            <input
              type="checkbox"
              checked={mirrorVideo}
              onChange={(e) => setMirrorVideo(e.target.checked)}
              className="accent-[#7CA8FA]"
            />
            Lật gương
          </label>
        </div>
      </section>

      {(errorMsg || aeLoadError) && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#2E131B] border border-[#6E273B] text-[#FECDD3] text-xs font-medium"
        >
          <AlertTriangle className="w-4 h-4 text-[#FB7185] shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg || aeLoadError}</span>
        </div>
      )}

      {/* Main 2-Column Live Webcam & Explainable AI Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Live Webcam + Skeleton + Post-Rep Banner */}
        <div className="xl:col-span-7 space-y-3">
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

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8B93A4] px-1">
            <span className="inline-flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-[#6EE7B7]" aria-hidden="true" />
              {aeEngine ? (
                <span>
                  <strong className="text-[#E5E9F0]">{aeEngine.metadata.modelName}</strong> (ROC-AUC{' '}
                  {aeEngine.metadata.benchmarkSummary.rocAuc}) • {engineStatus}
                </span>
              ) : (
                <span>Đang tải trọng số mô hình MLP-AE...</span>
              )}
            </span>

            {neutralCal && (
              <span className="text-[#6EE7B7] font-semibold">
                Mốc 0: Xoay {Math.round(((neutralCal.bodyYawRad ?? 0) * 180) / Math.PI)}° • Nghỉ{' '}
                {neutralCal.restPrimaryAngleDeg}°
              </span>
            )}
          </div>

          {exerciseId === 'LE-02' && stsElapsedSec !== null && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-[#1A1830] border border-[#3E3572] text-[#DDD6FE] text-xs font-semibold">
              <Timer className="w-4 h-4 text-[#A78BFA]" aria-hidden="true" />
              <span>
                Nghiệm pháp 5xSTS (5 lần Ngồi–Đứng):{' '}
                <strong className="text-sm text-white">{stsElapsedSec} giây</strong>{' '}
                {stsElapsedSec <= 12
                  ? '(Tốt — nguy cơ té ngã thấp)'
                  : stsElapsedSec <= 15
                    ? '(Trung bình — tiếp tục rèn sức mạnh đùi)'
                    : '(Chậm > 15s — tập chậm an toàn có người hỗ trợ)'}
              </span>
            </div>
          )}
        </div>

        {/* Right: Live MLP-AE Diagnosis + Exercise Guide + Rep Table */}
        <div className="xl:col-span-5 space-y-4">
          {/* Live MLP-AE Diagnosis */}
          <div className="obs-card rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#F3F5F8] flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-[#7CA8FA]" aria-hidden="true" />
                Chẩn Đoán Autoencoder Trực Tiếp
              </h3>
              {latestRep && (
                <span className="text-[11px] font-mono text-[#7E8799]">
                  {latestRep.inferenceMs} ms/rep
                </span>
              )}
            </div>

            {latestRep ? (
              <div className="space-y-3">
                <div
                  className={`p-3.5 rounded-xl border ${
                    latestRep.passed
                      ? 'bg-[#10251C] border-[#22513C]'
                      : latestRep.failReason === 'rom_shortfall'
                        ? 'bg-[#251D10] border-[#57411C]'
                        : 'bg-[#2A131B] border-[#66263A]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs sm:text-sm font-bold flex items-center gap-1.5 ${
                        latestRep.passed
                          ? 'text-[#6EE7B7]'
                          : latestRep.failReason === 'rom_shortfall'
                            ? 'text-[#FCD34D]'
                            : 'text-[#FDA4AF]'
                      }`}
                    >
                      {latestRep.passed ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 shrink-0" />
                      )}
                      Rep #{latestRep.repIndex}: {latestRep.feedbackTitleVi}
                    </span>
                    <span className="text-xl font-extrabold tabular-nums text-white">
                      {latestRep.techScorePct}%
                    </span>
                  </div>
                  <p className="text-xs text-[#CBD2E0] mt-1.5 leading-relaxed">
                    {latestRep.feedbackCueVi}
                  </p>
                  <div className="grid grid-cols-3 gap-2 mt-2.5 pt-2 border-t border-white/10 text-[11px] font-semibold text-[#9BA3B5]">
                    <div>
                      Góc: <span className="text-white">{latestRep.peakAngleDeg}°</span>/
                      {latestRep.targetAngleDeg}°
                    </div>
                    <div>
                      LSI: <span className="text-[#8BB8FF]">{latestRep.lsiPct}%</span>
                    </div>
                    <div>
                      MSE: <span className="font-mono text-white">{latestRep.mse.toFixed(4)}</span>
                    </div>
                  </div>
                </div>

                {/* 3 Explainable AI Error Group Bars */}
                <div className="space-y-2">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-[#7C8496]">
                    Phân rã 3 nhóm lỗi (Explainable AI)
                  </span>
                  {(
                    [
                      ['trunk_lean', 'Trục lưng (Nghiêng / Ngả)', 'bg-[#F59E0B]'],
                      ['joint_comp', 'Khớp lân cận (Vai / Khuỷu / Chậu)', 'bg-[#FB7185]'],
                      ['uncontrolled', 'Nhịp & Tốc độ (Vung nhanh / Giữ)', 'bg-[#A78BFA]'],
                    ] as const
                  ).map(([key, labelVi, barColor]) => {
                    const pct = latestRep.groupSharePct[key];
                    const isDom = !latestRep.passed && latestRep.dominantErrorGroup === key;
                    return (
                      <div key={key} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span
                            className={
                              isDom
                                ? 'font-bold text-[#FDA4AF]'
                                : 'font-medium text-[#A8B0C0]'
                            }
                          >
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
              <div className="p-4 rounded-xl bg-[#111318] border border-dashed border-[#2A303E] text-xs text-[#8890A1] text-center leading-relaxed">
                Bấm <strong className="text-[#8BB8FF]">Bật Camera &amp; Tập AI</strong> và hoàn
                thành 1 lượt tập — mô hình <strong className="text-white">MLP-AE</strong> sẽ chấm
                điểm kỹ thuật (0–100%), đo MSE và tô đỏ trực tiếp khớp bị lệch.
              </div>
            )}
          </div>

          {/* Exercise Pose Reference Card */}
          <div className="obs-card rounded-2xl p-3.5 flex items-start gap-3.5">
            <img
              src={spec.guideImage}
              alt={`Minh họa ${spec.nameVi}`}
              className="w-20 h-20 rounded-xl object-cover bg-white/95 border border-[#2B303E] shrink-0"
            />
            <div className="text-xs space-y-1 min-w-0">
              <div className="font-bold text-[#F3F5F8]">
                {spec.code} — {spec.nameVi}
              </div>
              <p className="text-[#8BB8FF] font-semibold">
                {isWeeklyAssessment
                  ? `Đánh giá tuần: ≥ ${targetAngleDeg}° • AI ≥ ${minTechScorePct}%`
                  : `${REHAB_LEVELS[activeLevel].nameVi}: ≥ ${targetAngleDeg}° • AI ≥ ${minTechScorePct}%`}
              </p>
              <p className="text-[#9BA3B5] leading-snug">{spec.correctCueVi}</p>
            </div>
          </div>

          {/* Live Rep-by-Rep Dark Table */}
          <div className="obs-card rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#F1F4F9]">
                Nhật ký từng lượt ({sessionReps.length}/{targetReps})
              </span>
              <span className="text-[#8B93A4]">
                Đạt <strong className="text-[#6EE7B7]">{passedCount}</strong> • Sai{' '}
                <strong className="text-[#FDA4AF]">{failedCount}</strong>
              </span>
            </div>

            {sessionReps.length === 0 ? (
              <p className="text-xs text-[#676F80]">Chưa có lượt tập nào trong phiên này.</p>
            ) : (
              <ul className="max-h-48 overflow-y-auto divide-y divide-[#1F232D] text-xs">
                {[...sessionReps].reverse().map((r) => (
                  <li key={r.repIndex} className="py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold text-[10px] shrink-0 ${
                          r.passed
                            ? 'bg-[#132C21] text-[#6EE7B7] border border-[#22513C]'
                            : r.failReason === 'rom_shortfall'
                              ? 'bg-[#2C2011] text-[#FCD34D] border border-[#5B411B]'
                              : 'bg-[#31151E] text-[#FDA4AF] border border-[#612336]'
                        }`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-current" />#{r.repIndex}{' '}
                        {r.passed ? 'Đạt' : r.failReason === 'rom_shortfall' ? 'Thiếu góc' : 'Sai'}
                      </span>
                      <span className="truncate text-[#C7CDD9]">
                        {r.passed ? `${r.peakAngleDeg}° • LSI ${r.lsiPct}%` : r.feedbackTitleVi}
                      </span>
                    </div>
                    <span className="font-mono font-bold text-white shrink-0">
                      {r.techScorePct}%
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* Native <dialog> Post-Session Pain & Fatigue Check-in (Obsidian Dark) */}
      <dialog
        ref={finishDialogRef}
        onCancel={(e) => {
          e.preventDefault();
          setShowFinishDialog(false);
        }}
        className="m-auto w-[min(92vw,30rem)] rounded-2xl p-0 border border-[#2A303E] bg-[#13161D] text-[#EEF1F6] shadow-2xl backdrop:bg-black/75 overscroll-contain"
      >
        <div className="p-6 space-y-5">
          <div>
            <h2 className="text-lg font-bold text-white">Hoàn tất buổi tập {spec.code}</h2>
            <p className="text-xs text-[#9BA3B5] mt-1">
              Đã ghi nhận <strong className="text-white">{sessionReps.length} rep thật</strong> (Đạt{' '}
              <strong className="text-[#6EE7B7]">{passedCount}</strong>, Sai{' '}
              <strong className="text-[#FDA4AF]">{failedCount}</strong>). Chấm nhanh mức đau &amp;
              mệt để AI tính phác đồ Ngày {dailyRoadmap.dayNumber + 1}.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="pain-slider" className="flex justify-between text-xs font-bold mb-1.5">
                <span className="text-[#D3D8E3]">Mức độ đau khớp / cơ (0–10):</span>
                <span className={painScore >= 7 ? 'text-[#FDA4AF]' : 'text-[#8BB8FF]'}>
                  {painScore} / 10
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
                  ⚠ Đau ≥ 7/10: Tự động hạ cấp bảo vệ khớp và không giao tập bù.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="fatigue-slider" className="flex justify-between text-xs font-bold mb-1.5">
                <span className="text-[#D3D8E3]">Mức độ mệt mỏi (0–10):</span>
                <span className="text-[#8BB8FF]">{fatigueScore} / 10</span>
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
              Lưu buổi &amp; Tick hoàn thành ✓
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
};
