/**
 * Realtime AI Rehabilitation Trainer Studio (Phase 3 Main Screen).
 * Powered by the user's own PyTorch-trained MLP-AE Conditional Temporal Autoencoder
 * running 100% locally in the browser (< 1 ms/rep) on top of 33-point MediaPipe 3D pose.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  RotateCcw,
  Save,
  ShieldAlert,
  Sparkles,
  Square,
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
  buildTodayPlan,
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
} from '../../types/rehab';
import type { CollectorStage } from '../CollectorCanvas';
import { VietnameseVoiceCoach } from '../VoiceCoach';
import { RehabCanvas } from './RehabCanvas';

interface RehabTrainerStudioProps {
  profile: PatientProfile;
  exerciseStates: Record<ExerciseId, ExerciseProgressState>;
  jumpExerciseSignal?: { id: ExerciseId; seq: number } | null;
  onSessionCompleted: (session: RehabSessionRecord) => Promise<void>;
  onNavigateDashboard: () => void;
}

export const RehabTrainerStudio: React.FC<RehabTrainerStudioProps> = ({
  profile,
  exerciseStates,
  jumpExerciseSignal,
  onSessionCompleted,
  onNavigateDashboard,
}) => {
  const todayPlan = useMemo(
    () => buildTodayPlan(profile, exerciseStates),
    [profile, exerciseStates]
  );

  const [exerciseId, setExerciseId] = useState<ExerciseId>(
    () => todayPlan[0]?.exerciseId ?? 'UE-01'
  );
  const [side, setSide] = useState<ActiveSide>(profile.affectedSide);
  const [isWeeklyAssessment, setIsWeeklyAssessment] = useState<boolean>(false);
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

  // Post-session check-in dialog (native <dialog> per modern-web-guidance)
  const [showFinishDialog, setShowFinishDialog] = useState<boolean>(false);
  const [painScore, setPainScore] = useState<number>(1);
  const [fatigueScore, setFatigueScore] = useState<number>(2);
  const [lastOutcomeBanner, setLastOutcomeBanner] = useState<{
    session: RehabSessionRecord;
  } | null>(null);

  const finishDialogRef = useRef<HTMLDialogElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const poseEngineRef = useRef<MediaPipePoseEngine | null>(null);
  const segmenterRef = useRef<AutoRepSegmenter | null>(null);
  const voiceRef = useRef<VietnameseVoiceCoach>(new VietnameseVoiceCoach());
  const recalibrateRequestRef = useRef<boolean>(false);
  const bannerTimerRef = useRef<number | null>(null);
  const stsStartMsRef = useRef<number | null>(null);
  const repCountRef = useRef<number>(0);

  // Sync side when profile changes
  useEffect(() => {
    setSide(profile.affectedSide);
  }, [profile.affectedSide]);

  // Load user's trained MLP-AE weights JSON on mount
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
    if (jumpExerciseSignal) {
      setExerciseId(jumpExerciseSignal.id);
      setManualLevelOverride(null);
    }
  }, [jumpExerciseSignal]);

  // Sync native <dialog> open/close cleanly
  useEffect(() => {
    const dlg = finishDialogRef.current;
    if (!dlg) return;
    if (showFinishDialog && !dlg.open) {
      dlg.showModal();
    } else if (!showFinishDialog && dlg.open) {
      dlg.close();
    }
  }, [showFinishDialog]);

  const activePlanItem = todayPlan.find((p) => p.exerciseId === exerciseId);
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

  // Reset current exercise session buffer when switching exercise or side
  useEffect(() => {
    stopCamera();
    setNeutralCal(null);
    setSessionReps([]);
    setLatestRep(null);
    setLatestFaultyLandmarks([]);
    setStsElapsedSec(null);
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
                // Allow fast duration so uncontrolled fast reps ARE still segmented & caught by MLP-AE!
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

            // Start 5xSTS stopwatch on first LE-02 movement initiation
            if (p.exerciseId === 'LE-02' && stsStartMsRef.current === null && startedFreshRep) {
              stsStartMsRef.current = nowMs;
            }

            if (out.completedRep && out.completedRep.passedQuality) {
              const nextIdx = repCountRef.current + 1;
              repCountRef.current = nextIdx;

              // Run User-Trained Conditional MLP-AE Inference (< 1 ms!)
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

      {/* Pre-Session Clinical Red-Flag Safety Check */}
      {!redFlagConfirmed && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs sm:text-sm text-amber-950">
              <p className="font-extrabold">Kiểm tra an toàn trước buổi tập (Red-Flag Check):</p>
              <p className="mt-0.5 text-amber-900">
                Đảm bảo hiện tại <strong>không chóng mặt, không đau ngực/khó thở, không co cứng cơ cấp</strong> và có ghế tựa vững đặt sát tường (không dùng ghế xoay). Dừng ngay nếu đau tăng ≥ 7/10.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRedFlagConfirmed(true)}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold cursor-pointer shrink-0 shadow-sm"
          >
            Tôi đã sẵn sàng & An toàn
          </button>
        </div>
      )}

      {/* Post-Session Prescription Outcome Banner */}
      {lastOutcomeBanner && (
        <div
          role="status"
          className="bg-emerald-50 border-2 border-emerald-400 rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-4"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-emerald-900 font-extrabold text-sm">
              <Award className="w-5 h-5 text-emerald-600" aria-hidden="true" />
              Đã lưu buổi tập {lastOutcomeBanner.session.exerciseId} (
              {lastOutcomeBanner.session.passedReps}/{lastOutcomeBanner.session.totalReps} rep đạt •
              AI trung bình {lastOutcomeBanner.session.avgTechScorePct}% • LSI{' '}
              {lastOutcomeBanner.session.avgLsiPct}%)
            </div>
            <p className="text-xs sm:text-sm text-emerald-950 font-medium">
              <strong>Phác đồ cập nhật cho ngày mai:</strong>{' '}
              {lastOutcomeBanner.session.prescriptionSummaryVi}
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateDashboard}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer shrink-0"
          >
            Xem Biểu Đồ Tiến Độ Thật →
          </button>
        </div>
      )}

      {/* Today's Adaptive Prescription Strip (Priority 1 Remedial -> Priority 2 Supplementary -> Scheduled) */}
      <section aria-label="Phác đồ tập hôm nay" className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-sky-600" aria-hidden="true" />
              Phác Đồ Thích Ứng Hôm Nay (Tối đa 5 bài an toàn • 4 Cấp độ tăng dần)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Bấm chọn bất kỳ bài nào để tập ngay; bài tập sai nhiều từ buổi trước tự động ghim ưu tiên đầu danh sách kèm bài bổ trợ.
            </p>
          </div>

          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-900 cursor-pointer">
            <input
              type="checkbox"
              checked={isWeeklyAssessment}
              onChange={(e) => setIsWeeklyAssessment(e.target.checked)}
              className="accent-indigo-600 w-4 h-4"
            />
            <ClipboardCheck className="w-4 h-4 text-indigo-600" aria-hidden="true" />
            Chế độ Đánh giá tuần (mục tiêu cố định + 5xSTS)
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {todayPlan.map((item) => {
            const ex = EXERCISE_SPECS[item.exerciseId];
            const selected = item.exerciseId === exerciseId;
            return (
              <button
                key={item.exerciseId}
                type="button"
                onClick={() => {
                  setExerciseId(item.exerciseId);
                  setManualLevelOverride(null);
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  selected
                    ? 'bg-sky-50 border-sky-600 ring-2 ring-sky-200 shadow-sm'
                    : item.reason === 'remedial'
                      ? 'bg-rose-50/60 border-rose-300 hover:bg-rose-50'
                      : item.reason === 'supplementary'
                        ? 'bg-amber-50/60 border-amber-300 hover:bg-amber-50'
                        : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-extrabold text-slate-900">{ex.code}</span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      item.reason === 'remedial'
                        ? 'bg-rose-600 text-white'
                        : item.reason === 'supplementary'
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-800 text-white'
                    }`}
                  >
                    {item.reasonBadgeVi}
                  </span>
                </div>
                <div className="text-xs font-bold text-slate-800 mt-1 line-clamp-1">
                  {ex.nameVi}
                </div>
                <div className="text-[11px] text-slate-600 mt-1">
                  {item.totalTargetReps} rep • ≥{item.targetAngleDeg}° • AI ≥{item.minTechScorePct}%
                </div>
              </button>
            );
          })}
        </div>

        {/* Full 6-exercise selector + Side + Level Override (for quick realtime testing) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-1.5">
              <label htmlFor="rehab-ex-pick" className="font-bold text-slate-600">
                Chọn nhanh cả 6 bài:
              </label>
              <select
                id="rehab-ex-pick"
                value={exerciseId}
                onChange={(e) => {
                  setExerciseId(e.target.value as ExerciseId);
                  setManualLevelOverride(null);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold text-slate-900"
              >
                {EXERCISE_LIST.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.code} — {x.nameVi} (Cấp {exerciseStates[x.id].currentLevel})
                  </option>
                ))}
              </select>
            </div>

            <div className="inline-flex items-center gap-1.5">
              <label htmlFor="rehab-side-pick" className="font-bold text-slate-600">
                Chi tập:
              </label>
              <select
                id="rehab-side-pick"
                value={side}
                onChange={(e) => setSide(e.target.value as ActiveSide)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold text-slate-900"
              >
                <option value="right">Bên Phải</option>
                <option value="left">Bên Trái</option>
              </select>
            </div>

            {!isWeeklyAssessment && (
              <div className="inline-flex items-center gap-1.5">
                <label htmlFor="rehab-level-pick" className="font-bold text-slate-600">
                  Cấp độ:
                </label>
                <select
                  id="rehab-level-pick"
                  value={activeLevel}
                  onChange={(e) => setManualLevelOverride(Number(e.target.value) as RehabLevel)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold text-sky-800"
                >
                  {([1, 2, 3, 4] as RehabLevel[]).map((lv) => (
                    <option key={lv} value={lv}>
                      {REHAB_LEVELS[lv].nameVi} (AI ≥ {REHAB_LEVELS[lv].minTechScorePct}%)
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="inline-flex items-center gap-1.5">
              <label htmlFor="rehab-mp-var" className="font-semibold text-slate-600">
                Pose:
              </label>
              <select
                id="rehab-mp-var"
                value={modelVariant}
                onChange={(e) => setModelVariant(e.target.value as PoseModelVariant)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-semibold"
              >
                <option value="full">Full (Chuẩn)</option>
                <option value="lite">Lite (Nhanh)</option>
              </select>
            </div>

            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={mirrorVideo}
                onChange={(e) => setMirrorVideo(e.target.checked)}
              />
              Lật gương
            </label>
          </div>

          {/* Primary Camera & Save Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setVoiceEnabled((v) => !v)}
              aria-label={voiceEnabled ? 'Tắt giọng nói' : 'Bật giọng nói'}
              className={`p-2 rounded-xl border cursor-pointer ${
                voiceEnabled
                  ? 'bg-sky-50 border-sky-300 text-sky-700'
                  : 'bg-slate-50 border-slate-200 text-slate-400'
              }`}
            >
              {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            {stage === 'STOPPED' ? (
              <button
                type="button"
                disabled={!aeEngine}
                onClick={() => void startLiveRehab()}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs sm:text-sm shadow-sm ${
                  aeEngine
                    ? 'bg-sky-600 hover:bg-sky-700 text-white cursor-pointer'
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                }`}
              >
                <Camera className="w-4 h-4" aria-hidden="true" />
                Bật Camera & Tập AI (5s + 5s)
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    recalibrateRequestRef.current = true;
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Khóa lại mốc 0
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs cursor-pointer"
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
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm shadow-sm cursor-pointer"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                Hoàn tất & Lưu buổi ({sessionReps.length} rep)
              </button>
            )}
          </div>
        </div>
      </section>

      {(errorMsg || aeLoadError) && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-sm font-medium"
        >
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg || aeLoadError}</span>
        </div>
      )}

      {/* Main 2-Column Realtime AI Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Live Webcam + Skeleton + Post-Rep Giant Banner */}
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

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 px-1">
            <span className="inline-flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-emerald-600" aria-hidden="true" />
              {aeEngine ? (
                <span>
                  AI tự huấn luyện:{' '}
                  <strong className="text-slate-900">
                    {aeEngine.metadata.modelName} (ROC-AUC {aeEngine.metadata.benchmarkSummary.rocAuc})
                  </strong>{' '}
                  • {engineStatus}
                </span>
              ) : (
                <span>Đang tải trọng số mô hình MLP-AE...</span>
              )}
            </span>

            {neutralCal && (
              <span className="text-emerald-700 font-semibold">
                Mốc 0 (5s): Xoay {Math.round(((neutralCal.bodyYawRad ?? 0) * 180) / Math.PI)}° •
                Nghỉ {neutralCal.restPrimaryAngleDeg}°
              </span>
            )}
          </div>

          {exerciseId === 'LE-02' && stsElapsedSec !== null && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-950 text-xs font-bold">
              <Timer className="w-4 h-4 text-indigo-600" aria-hidden="true" />
              <span>
                Nghiệm pháp 5xSTS (5 lần Ngồi–Đứng):{' '}
                <strong className="text-base text-indigo-700">{stsElapsedSec} giây</strong>{' '}
                {stsElapsedSec <= 12
                  ? '(Tốt — nguy cơ té ngã thấp)'
                  : stsElapsedSec <= 15
                    ? '(Trung bình — tiếp tục rèn sức mạnh chi dưới)'
                    : '(Chậm > 15s — cần tập chậm an toàn có người hỗ trợ)'}
              </span>
            </div>
          )}
        </div>

        {/* Right: Live Autoencoder Diagnosis + Exercise Guide + Rep History */}
        <div className="xl:col-span-5 space-y-4">
          {/* Live MLP-AE Rep Evaluation & Reconstruction Residual Breakdown */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-sky-600" aria-hidden="true" />
                Chẩn Đoán Autoencoder Trực Tiếp (MLP-AE)
              </h3>
              {latestRep && (
                <span className="text-[11px] font-bold text-slate-500">
                  {latestRep.inferenceMs} ms/rep
                </span>
              )}
            </div>

            {latestRep ? (
              <div className="space-y-3">
                <div
                  className={`p-3.5 rounded-xl border ${
                    latestRep.passed
                      ? 'bg-emerald-50 border-emerald-300'
                      : latestRep.failReason === 'rom_shortfall'
                        ? 'bg-amber-50 border-amber-300'
                        : 'bg-rose-50 border-rose-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-sm font-extrabold flex items-center gap-1.5 ${
                        latestRep.passed
                          ? 'text-emerald-900'
                          : latestRep.failReason === 'rom_shortfall'
                            ? 'text-amber-900'
                            : 'text-rose-900'
                      }`}
                    >
                      {latestRep.passed ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                      ) : (
                        <XCircle className="w-5 h-5 text-rose-600" />
                      )}
                      Rep #{latestRep.repIndex}: {latestRep.feedbackTitleVi}
                    </span>
                    <span className="text-xl font-black text-slate-900">
                      {latestRep.techScorePct}%
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                    {latestRep.feedbackCueVi}
                  </p>
                  <div className="grid grid-cols-3 gap-2 mt-2.5 pt-2 border-t border-black/10 text-[11px] font-bold text-slate-700">
                    <div>
                      Góc đỉnh: <span className="text-slate-950">{latestRep.peakAngleDeg}°</span> /{' '}
                      {latestRep.targetAngleDeg}°
                    </div>
                    <div>
                      LSI bên lành: <span className="text-sky-700">{latestRep.lsiPct}%</span>
                    </div>
                    <div>
                      MSE: <span className="text-slate-950">{latestRep.mse.toFixed(4)}</span>
                    </div>
                  </div>
                </div>

                {/* 3 Biomechanical Error Group Bars (Live Explainability!) */}
                <div className="space-y-2">
                  <span className="block text-[11px] font-bold uppercase text-slate-500">
                    Phân rã sai số tái tạo theo vùng khớp (Explainable AI)
                  </span>
                  {(
                    [
                      ['trunk_lean', 'Trục thân mình (Nghiêng / Ngả lưng)', 'bg-amber-500'],
                      ['joint_comp', 'Khớp lân cận (Vai / Khuỷu / Hông-Chậu)', 'bg-rose-500'],
                      ['uncontrolled', 'Nhịp & Tốc độ (Quá nhanh / Giữ đỉnh)', 'bg-violet-500'],
                    ] as const
                  ).map(([key, labelVi, barColor]) => {
                    const pct = latestRep.groupSharePct[key];
                    const isDom = !latestRep.passed && latestRep.dominantErrorGroup === key;
                    return (
                      <div key={key} className="space-y-0.5">
                        <div className="flex justify-between text-xs">
                          <span className={isDom ? 'font-extrabold text-rose-700' : 'font-semibold text-slate-700'}>
                            {isDom ? '⚠ ' : ''}
                            {labelVi}
                          </span>
                          <span className="font-bold text-slate-600">{pct}%</span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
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
              <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-xs text-slate-600 text-center">
                Bật camera và hoàn thành 1 lượt tập — mô hình <strong>MLP-AE</strong> sẽ chấm điểm
                kỹ thuật (0–100%), đo sai số tái tạo MSE và tô đỏ trực tiếp khớp lệch nếu có.
              </div>
            )}
          </div>

          {/* Exercise Pose Reference & Level Target Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex items-start gap-3.5">
            <img
              src={spec.guideImage}
              alt={`Minh họa ${spec.nameVi}`}
              className="w-24 h-24 rounded-xl object-contain bg-slate-50 border border-slate-200 shrink-0"
            />
            <div className="text-xs space-y-1">
              <div className="font-extrabold text-slate-900">
                {spec.code} — {spec.nameVi}
              </div>
              <p className="text-sky-800 font-bold">
                {isWeeklyAssessment
                  ? `Đánh giá tuần: Mục tiêu ≥ ${targetAngleDeg}° • AI ≥ ${minTechScorePct}%`
                  : `${REHAB_LEVELS[activeLevel].nameVi}: Mục tiêu ≥ ${targetAngleDeg}° • AI ≥ ${minTechScorePct}%`}
              </p>
              <p className="text-slate-600 leading-snug">{spec.correctCueVi}</p>
              <p className="text-slate-500">
                <strong>Camera:</strong> {spec.cameraPlacementVi}
              </p>
            </div>
          </div>

          {/* Live Rep-by-Rep Log */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-extrabold text-slate-900">
                Nhật ký từng lượt trong buổi ({sessionReps.length}/{targetReps})
              </span>
              <span className="font-bold text-emerald-700">
                Đạt {passedCount} • Sai {failedCount}
              </span>
            </div>

            {sessionReps.length === 0 ? (
              <p className="text-xs text-slate-400">Chưa có lượt tập nào trong phiên hiện tại.</p>
            ) : (
              <ul className="max-h-48 overflow-y-auto divide-y divide-slate-100 text-xs">
                {[...sessionReps].reverse().map((r) => (
                  <li key={r.repIndex} className="py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`px-2 py-0.5 rounded-full font-extrabold text-[11px] shrink-0 ${
                          r.passed
                            ? 'bg-emerald-100 text-emerald-800'
                            : r.failReason === 'rom_shortfall'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        #{r.repIndex} {r.passed ? 'ĐẠT' : r.failReason === 'rom_shortfall' ? 'THIẾU GÓC' : 'SAI'}
                      </span>
                      <span className="truncate text-slate-700 font-medium">
                        {r.passed ? `Góc ${r.peakAngleDeg}° • LSI ${r.lsiPct}%` : r.feedbackTitleVi}
                      </span>
                    </div>
                    <span className="font-extrabold text-slate-900 shrink-0">
                      {r.techScorePct}%
                    </span>
                  </li>
                ))}
              </ul>
            )}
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
        className="m-auto w-[min(92vw,30rem)] rounded-2xl p-0 border border-slate-200 shadow-2xl backdrop:bg-slate-900/65 overscroll-contain"
      >
        <div className="p-6 space-y-5 bg-white text-slate-900">
          <div>
            <h2 className="text-lg font-extrabold">Hoàn tất buổi tập {spec.code}</h2>
            <p className="text-xs text-slate-600 mt-1">
              Đã ghi nhận <strong>{sessionReps.length} rep thật</strong> (Đạt{' '}
              <strong className="text-emerald-700">{passedCount}</strong>, Sai{' '}
              <strong className="text-rose-700">{failedCount}</strong>). Hãy chấm nhanh mức đau &
              mệt để AI tính phác đồ an toàn cho ngày mai.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="pain-slider" className="flex justify-between text-xs font-bold mb-1">
                <span>Mức độ đau khớp / cơ (0 = Không đau, 10 = Rất đau):</span>
                <span className={painScore >= 7 ? 'text-rose-600 font-extrabold' : 'text-sky-700'}>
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
                className="w-full accent-sky-600"
              />
              {painScore >= 7 && (
                <p className="text-[11px] text-rose-700 font-semibold mt-1">
                  ⚠ Đau ≥ 7/10: Hệ thống sẽ tự động hạ cấp an toàn và không giao tập bù.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="fatigue-slider" className="flex justify-between text-xs font-bold mb-1">
                <span>Mức độ mệt mỏi (0 = Khỏe, 10 = Kiệt sức):</span>
                <span className="text-sky-700">{fatigueScore} / 10</span>
              </label>
              <input
                id="fatigue-slider"
                type="range"
                min={0}
                max={10}
                value={fatigueScore}
                onChange={(e) => setFatigueScore(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowFinishDialog(false)}
              className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Tập tiếp
            </button>
            <button
              type="button"
              onClick={() => void handleSaveSession()}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer shadow-sm"
            >
              Lưu buổi tập & Cập nhật phác đồ
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
};
