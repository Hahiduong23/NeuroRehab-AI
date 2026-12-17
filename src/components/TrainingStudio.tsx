import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Cpu,
  Play,
  RotateCcw,
  Save,
  ShieldCheck,
  Square,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { generateSimulatedPoseFrame } from '../ai/demoPoseSimulator';
import { MediaPipePoseEngine, type PoseModelVariant } from '../ai/poseEngine';
import { ClinicalExerciseAnalyzer } from '../clinical/clinicalAnalyzer';
import { CLINICAL_EXERCISES, EXERCISE_LIST } from '../clinical/exercises';
import { scoreSession } from '../clinical/recoveryScorer';
import { saveSessionRecord } from '../storage/db';
import type {
  ExerciseId,
  LiveAnalysisState,
  PatientProfile,
  PoseFrameResult,
  SessionRecord,
} from '../types/rehab';
import { RehabCanvasHUD } from './RehabCanvasHUD';
import { SafetyCheckModal } from './SafetyCheckModal';
import { VietnameseVoiceCoach } from './VoiceCoach';

interface TrainingStudioProps {
  patient: PatientProfile;
  initialExerciseId: ExerciseId;
  sessionCount: number;
  onSessionSaved: (record: SessionRecord) => void;
  onViewDashboard: (exerciseId: ExerciseId) => void;
}

type SourceMode = 'simulator' | 'webcam' | 'video';

export const TrainingStudio: React.FC<TrainingStudioProps> = ({
  patient,
  initialExerciseId,
  sessionCount,
  onSessionSaved,
  onViewDashboard,
}) => {
  const [exerciseId, setExerciseId] = useState<ExerciseId>(initialExerciseId);
  const [sourceMode, setSourceMode] = useState<SourceMode>('simulator');
  const [modelVariant, setModelVariant] = useState<PoseModelVariant>('full');
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(true);
  const [showSkeleton, setShowSkeleton] = useState<boolean>(true);
  const [showGoniometer, setShowGoniometer] = useState<boolean>(true);
  const [mirrorVideo, setMirrorVideo] = useState<boolean>(true);

  // Simulator interactive clinical test toggles
  const [simCompensate, setSimCompensate] = useState<boolean>(false);
  const [simTremor, setSimTremor] = useState<boolean>(false);
  const [simAmplitudePct, setSimAmplitudePct] = useState<number>(85);

  // Runtime state
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [safetyModalOpen, setSafetyModalOpen] = useState<boolean>(false);
  const [safetyPassedOnce, setSafetyPassedOnce] = useState<boolean>(false);
  const [engineStatus, setEngineStatus] = useState<string>('Sẵn sàng');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [uploadedVideoUrl, setUploadedVideoUrl] = useState<string | null>(null);

  const [poseFrame, setPoseFrame] = useState<PoseFrameResult | null>(null);
  const [analysis, setAnalysis] = useState<LiveAnalysisState | null>(null);
  const [savedSummary, setSavedSummary] = useState<SessionRecord | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const engineRef = useRef<MediaPipePoseEngine | null>(null);
  const voiceRef = useRef<VietnameseVoiceCoach>(new VietnameseVoiceCoach());
  const analyzerRef = useRef<ClinicalExerciseAnalyzer>(
    new ClinicalExerciseAnalyzer(
      initialExerciseId,
      patient.affectedSide,
      patient.baselines[initialExerciseId]?.adaptiveTargetDeg
    )
  );

  // Live simulator refs so toggles apply instantaneously mid-run
  const simConfigRef = useRef({
    exerciseId,
    side: patient.affectedSide,
    injectCompensation: simCompensate,
    injectTremor: simTremor,
    romCapacityRatio: simAmplitudePct / 100,
  });

  useEffect(() => {
    simConfigRef.current = {
      exerciseId,
      side: patient.affectedSide,
      injectCompensation: simCompensate,
      injectTremor: simTremor,
      romCapacityRatio: simAmplitudePct / 100,
    };
  }, [exerciseId, patient.affectedSide, simCompensate, simTremor, simAmplitudePct]);

  useEffect(() => {
    setExerciseId(initialExerciseId);
  }, [initialExerciseId]);

  useEffect(() => {
    voiceRef.current.setEnabled(voiceEnabled);
  }, [voiceEnabled]);

  const exercise = CLINICAL_EXERCISES[exerciseId];
  const baseline = patient.baselines[exerciseId];

  const stopSession = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.pause();
      if (sourceMode === 'webcam') {
        videoRef.current.srcObject = null;
      }
    }
    voiceRef.current.stop();
    setIsRunning(false);
  }, [sourceMode]);

  // Reset analyzer whenever exercise or patient affected side changes
  useEffect(() => {
    stopSession();
    analyzerRef.current.configure(exerciseId, patient.affectedSide, baseline?.adaptiveTargetDeg);
    setAnalysis(null);
    setPoseFrame(null);
    setSavedSummary(null);
    setErrorMsg('');
  }, [exerciseId, patient.affectedSide, baseline?.adaptiveTargetDeg, stopSession]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopSession();
      engineRef.current?.dispose();
      if (uploadedVideoUrl) URL.revokeObjectURL(uploadedVideoUrl);
    };
  }, [stopSession, uploadedVideoUrl]);

  const startLoopAfterSafety = async () => {
    setErrorMsg('');
    setSavedSummary(null);
    analyzerRef.current.configure(exerciseId, patient.affectedSide, baseline?.adaptiveTargetDeg);
    let lastRepCount = 0;

    if (sourceMode === 'simulator') {
      setEngineStatus('Đang chạy Mô phỏng Động học 3D Thời gian thực (60 FPS)');
      setIsRunning(true);
      voiceRef.current.speak(`Bắt đầu bài tập ${exercise.nameVi}. Giữ thẳng lưng và di chuyển chậm rãi.`);
      const startPerf = performance.now();

      const tickSim = () => {
        const elapsedSec = (performance.now() - startPerf) / 1000;
        const frame = generateSimulatedPoseFrame(elapsedSec, simConfigRef.current);
        const state = analyzerRef.current.processFrame(frame);

        if (state.compensation.isCompensating) {
          voiceRef.current.speak('Chú ý giữ thẳng lưng, không nhún vai bù trừ', 'urgent');
        } else if (state.completedReps > lastRepCount) {
          lastRepCount = state.completedReps;
          const lastRep = state.repHistory[state.repHistory.length - 1];
          if (lastRep?.status === 'good') {
            voiceRef.current.speak(`Rất tốt! Hoàn thành lần ${state.completedReps}`);
          } else {
            voiceRef.current.speak(`Đã xong lần ${state.completedReps}. Chú ý giữ tư thế chuẩn hơn nhé.`);
          }
        }

        setPoseFrame(frame);
        setAnalysis(state);
        rafRef.current = requestAnimationFrame(tickSim);
      };

      rafRef.current = requestAnimationFrame(tickSim);
      return;
    }

    // Real MediaPipe 3D Pose Mode (Webcam or Uploaded Video)
    try {
      if (!engineRef.current) {
        engineRef.current = new MediaPipePoseEngine();
      }
      await engineRef.current.initialize(modelVariant, setEngineStatus);
      engineRef.current.resetFilters();

      const videoEl = videoRef.current;
      if (!videoEl) return;

      if (sourceMode === 'webcam') {
        setEngineStatus('Đang kết nối Webcam (xử lý 100% cục bộ)...');
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: 'user' },
          audio: false,
        });
        streamRef.current = stream;
        videoEl.srcObject = stream;
        await videoEl.play();
      } else if (sourceMode === 'video') {
        if (!uploadedVideoUrl) {
          setErrorMsg('Vui lòng chọn file video (.mp4, .mov, .webm) trước khi bấm Bắt đầu.');
          return;
        }
        videoEl.srcObject = null;
        videoEl.src = uploadedVideoUrl;
        videoEl.currentTime = 0;
        await videoEl.play();
      }

      setEngineStatus(`Đang phân tích 3D Pose (${engineRef.current.delegate} • 33 điểm mốc)`);
      setIsRunning(true);
      voiceRef.current.speak(`Bắt đầu bài tập ${exercise.nameVi}. Hãy di chuyển chậm và giữ thẳng lưng.`);

      const tickReal = () => {
        if (!videoEl || videoEl.paused || videoEl.ended) {
          if (sourceMode === 'video' && videoEl?.ended) {
            setIsRunning(false);
            setEngineStatus('Đã phân tích xong video!');
          }
          return;
        }

        const frame = engineRef.current?.detectFrame(
          videoEl,
          performance.now(),
          sourceMode === 'webcam' ? 'webcam' : 'video'
        );

        if (frame) {
          const state = analyzerRef.current.processFrame(frame);
          if (state.compensation.isCompensating) {
            voiceRef.current.speak('Chú ý giữ thẳng lưng, không nhún vai', 'urgent');
          } else if (state.completedReps > lastRepCount) {
            lastRepCount = state.completedReps;
            const lastRep = state.repHistory[state.repHistory.length - 1];
            if (lastRep?.status === 'good') {
              voiceRef.current.speak(`Tuyệt vời! Hoàn thành lần ${state.completedReps}`);
            }
          }
          setPoseFrame(frame);
          setAnalysis(state);
        }

        rafRef.current = requestAnimationFrame(tickReal);
      };

      rafRef.current = requestAnimationFrame(tickReal);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Không thể khởi động Camera hoặc mô hình MediaPipe Pose.';
      setErrorMsg(
        `Lỗi khởi chạy: ${msg}. Nếu trình duyệt chặn quyền Camera, hãy cấp quyền trong thanh địa chỉ hoặc thử chế độ "Mô phỏng 3D trực tiếp".`
      );
      setIsRunning(false);
    }
  };

  const handleRequestStart = () => {
    if (safetyPassedOnce) {
      void startLoopAfterSafety();
    } else {
      setSafetyModalOpen(true);
    }
  };

  const handleSaveSession = async () => {
    const reps = analyzerRef.current.getRepHistory();
    if (reps.length === 0) {
      setErrorMsg('Cần hoàn thành ít nhất 1 lần tập trước khi lưu kết quả vào hồ sơ.');
      return;
    }

    stopSession();
    const record = scoreSession({
      patientId: patient.id,
      exerciseId,
      side: patient.affectedSide,
      weekNumber: Math.max(1, Math.floor(sessionCount / 3) + 1),
      unaffectedBenchmarkDeg: baseline?.unaffectedSideDeg ?? exercise.aaosNormalDeg,
      adaptiveTargetDeg: baseline?.adaptiveTargetDeg ?? exercise.aaosNormalDeg * 0.6,
      repMetrics: reps,
      fiveRepDurationSec:
        analyzerRef.current.getFiveRepDurationSec() ||
        Number(reps.slice(0, 5).reduce((s, r) => s + r.durationSec, 0).toFixed(1)),
      isSimulated: sourceMode === 'simulator',
    });

    const id = await saveSessionRecord(record);
    const saved = { ...record, id };
    setSavedSummary(saved);
    onSessionSaved(saved);
    voiceRef.current.speak(
      `Đã lưu buổi tập thành công. Điểm phục hồi của bạn là ${saved.pillars.crsScore} trên 100 điểm.`
    );
  };

  const handleVideoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (uploadedVideoUrl) URL.revokeObjectURL(uploadedVideoUrl);
    const url = URL.createObjectURL(file);
    setUploadedVideoUrl(url);
    setErrorMsg('');
  };

  return (
    <div className="space-y-6">
      {/* Safety Red-Flag Native Dialog */}
      <SafetyCheckModal
        open={safetyModalOpen}
        exerciseName={`${exercise.code} — ${exercise.nameVi}`}
        onCancel={() => setSafetyModalOpen(false)}
        onConfirmSafe={() => {
          setSafetyModalOpen(false);
          setSafetyPassedOnce(true);
          void startLoopAfterSafety();
        }}
      />

      {/* Hidden video element used as MediaPipe frame source */}
      <video ref={videoRef} playsInline muted className="hidden" />

      {/* Top Exercise & Source Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-5">
            <label htmlFor="exercise-select" className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              1. Chọn bài tập chuẩn y khoa (FMA / 5xSTS)
            </label>
            <select
              id="exercise-select"
              value={exerciseId}
              onChange={(e) => setExerciseId(e.target.value as ExerciseId)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:border-sky-500 focus:bg-white"
            >
              <optgroup label="Nhóm Chi Trên (Tư thế Ngồi — FMA-UE)">
                {EXERCISE_LIST.filter((x) => x.category === 'upper').map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.code} — {x.nameVi}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Nhóm Chi Dưới & Thăng Bằng (FMA-LE & 5xSTS)">
                {EXERCISE_LIST.filter((x) => x.category === 'lower').map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.code} — {x.nameVi}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          <div className="lg:col-span-4">
            <span className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              2. Nguồn tín hiệu đầu vào
            </span>
            <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  stopSession();
                  setSourceMode('simulator');
                }}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  sourceMode === 'simulator'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
                Mô phỏng 3D
              </button>
              <button
                type="button"
                onClick={() => {
                  stopSession();
                  setSourceMode('webcam');
                }}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  sourceMode === 'webcam'
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                Webcam
              </button>
              <button
                type="button"
                onClick={() => {
                  stopSession();
                  setSourceMode('video');
                }}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  sourceMode === 'video'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Video .mp4
              </button>
            </div>
          </div>

          <div className="lg:col-span-3 flex flex-wrap gap-2 justify-end">
            {!isRunning ? (
              <button
                type="button"
                onClick={handleRequestStart}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 shadow-sm cursor-pointer"
              >
                <Play className="w-4 h-4" aria-hidden="true" />
                Bắt đầu tập
              </button>
            ) : (
              <button
                type="button"
                onClick={stopSession}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 text-white font-bold text-sm hover:bg-rose-700 shadow-sm cursor-pointer"
              >
                <Square className="w-4 h-4" aria-hidden="true" />
                Dừng
              </button>
            )}
            <button
              type="button"
              onClick={() => setVoiceEnabled((v) => !v)}
              aria-pressed={voiceEnabled}
              aria-label={voiceEnabled ? 'Tắt giọng nói hướng dẫn' : 'Bật giọng nói hướng dẫn'}
              className={`p-2.5 rounded-xl border font-semibold cursor-pointer ${
                voiceEnabled
                  ? 'bg-sky-50 border-sky-300 text-sky-700'
                  : 'bg-slate-50 border-slate-200 text-slate-400'
              }`}
              title="Trợ lý giọng nói Tiếng Việt"
            >
              {voiceEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Context sub-bar: Simulator Controls OR Video Upload OR Model Selector */}
        {sourceMode === 'simulator' && (
          <div className="flex flex-wrap items-center gap-4 p-3.5 rounded-xl bg-indigo-50/80 border border-indigo-200 text-sm">
            <span className="font-bold text-indigo-950">Bảng thử nghiệm mô phỏng động học:</span>
            <label htmlFor="sim-comp" className="inline-flex items-center gap-2 cursor-pointer text-indigo-900 font-medium">
              <input
                id="sim-comp"
                type="checkbox"
                checked={simCompensate}
                onChange={(e) => setSimCompensate(e.target.checked)}
                className="w-4 h-4 accent-rose-600"
              />
              Thử gây lỗi bù trừ (Nghiêng lưng & Nhún vai)
            </label>
            <label htmlFor="sim-tremor" className="inline-flex items-center gap-2 cursor-pointer text-indigo-900 font-medium">
              <input
                id="sim-tremor"
                type="checkbox"
                checked={simTremor}
                onChange={(e) => setSimTremor(e.target.checked)}
                className="w-4 h-4 accent-amber-600"
              />
              Thử gây run / giật cục (Giảm SPARC)
            </label>
            <div className="inline-flex items-center gap-2 text-indigo-900 font-medium">
              <label htmlFor="sim-amp">Biên độ tập:</label>
              <input
                id="sim-amp"
                type="range"
                min={45}
                max={100}
                value={simAmplitudePct}
                onChange={(e) => setSimAmplitudePct(Number(e.target.value))}
                className="w-24 accent-indigo-600"
              />
              <span className="font-bold w-10">{simAmplitudePct}%</span>
            </div>
          </div>
        )}

        {sourceMode === 'video' && (
          <div className="flex flex-wrap items-center gap-4 p-3.5 rounded-xl bg-teal-50 border border-teal-200 text-sm">
            <label htmlFor="video-upload" className="font-bold text-teal-950">
              Chọn video bài tập (.mp4 / .mov / .webm):
            </label>
            <input
              id="video-upload"
              type="file"
              accept="video/*"
              onChange={handleVideoFileChange}
              className="text-sm text-teal-900 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-teal-600 file:text-white file:font-semibold hover:file:bg-teal-700 cursor-pointer"
            />
          </div>
        )}

        {sourceMode !== 'simulator' && (
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 pt-1 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-4">
              <div className="inline-flex items-center gap-1.5">
                <label htmlFor="model-select" className="font-semibold">
                  Mô hình MediaPipe 3D:
                </label>
                <select
                  id="model-select"
                  value={modelVariant}
                  onChange={(e) => setModelVariant(e.target.value as PoseModelVariant)}
                  className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold bg-white"
                >
                  <option value="full">Pose Full (Chuẩn Lâm sàng)</option>
                  <option value="lite">Pose Lite (Máy cấu hình nhẹ)</option>
                </select>
              </div>
              <label htmlFor="chk-skel" className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  id="chk-skel"
                  type="checkbox"
                  checked={showSkeleton}
                  onChange={(e) => setShowSkeleton(e.target.checked)}
                />
                Khung xương 33 điểm
              </label>
              <label htmlFor="chk-gonio" className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  id="chk-gonio"
                  type="checkbox"
                  checked={showGoniometer}
                  onChange={(e) => setShowGoniometer(e.target.checked)}
                />
                Cung đo góc Goniometer
              </label>
              <label htmlFor="chk-mirror" className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  id="chk-mirror"
                  type="checkbox"
                  checked={mirrorVideo}
                  onChange={(e) => setMirrorVideo(e.target.checked)}
                />
                Lật gương Webcam
              </label>
            </div>
            <span className="font-semibold text-sky-700">{engineStatus}</span>
          </div>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-sm"
        >
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main 2-Column Live Stage */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Canvas Video Stream + Clinical Instructions */}
        <div className="xl:col-span-7 space-y-4">
          <RehabCanvasHUD
            videoRef={videoRef}
            poseFrame={poseFrame}
            analysis={analysis}
            isSimulator={sourceMode === 'simulator'}
            mirrorVideo={mirrorVideo}
            showSkeleton={showSkeleton}
            showGoniometer={showGoniometer}
          />

          {/* Action bar under canvas */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              <ShieldCheck className="w-4 h-4 text-emerald-600" aria-hidden="true" />
              <span>
                Đang tập bên yếu:{' '}
                <strong className="text-slate-900">
                  {patient.affectedSide === 'right' ? 'BÊN PHẢI' : 'BÊN TRÁI'}
                </strong>{' '}
                • Mục tiêu thích ứng:{' '}
                <strong className="text-sky-700">
                  {Math.round(baseline?.adaptiveTargetDeg ?? 90)}°
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  analyzerRef.current.reset();
                  setAnalysis(null);
                  setSavedSummary(null);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Đặt lại lượt tập
              </button>
              <button
                type="button"
                disabled={!analysis || analysis.completedReps === 0}
                onClick={() => void handleSaveSession()}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold shadow-sm transition-colors ${
                  !analysis || analysis.completedReps === 0
                    ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                    : 'bg-sky-600 text-white hover:bg-sky-700 cursor-pointer'
                }`}
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                Kết thúc & Lưu Buổi Tập ({analysis?.completedReps ?? 0} lần)
              </button>
            </div>
          </div>

          {/* Clinical Exercise Guide Box */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Hướng dẫn kỹ thuật chuẩn y khoa — {exercise.nameVi}
              </h3>
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-800">
                {exercise.clinicalRef}
              </span>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">{exercise.postureVi}</p>
            <p className="text-xs text-slate-500">
              <strong>Góc đặt Camera khuyên dùng:</strong> {exercise.cameraSetupVi}
            </p>
            <ul className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3 list-disc list-inside space-y-1">
              {exercise.safetyNotesVi.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          </div>
        </div>

        {/* Right: Real-Time Biomechanical Telemetry & Rep History Table */}
        <div className="xl:col-span-5 space-y-4">
          {/* Post-Session Clinical Summary Banner after Saving */}
          {savedSummary && (
            <div
              role="status"
              aria-live="polite"
              className="bg-emerald-50 border-2 border-emerald-500 rounded-2xl p-5 space-y-3 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-emerald-900 font-bold">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" aria-hidden="true" />
                  <span>Đã lưu buổi tập vào Hồ sơ!</span>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-xs font-extrabold">
                  FMA Mức {savedSummary.pillars.fmaGrade}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-white rounded-xl p-2.5 border border-emerald-200">
                  <div className="text-[11px] font-semibold text-slate-500">ĐIỂM CRS</div>
                  <div className="text-2xl font-extrabold text-emerald-700">
                    {savedSummary.pillars.crsScore}
                  </div>
                </div>
                <div className="bg-white rounded-xl p-2.5 border border-emerald-200">
                  <div className="text-[11px] font-semibold text-slate-500">AROM THỰC</div>
                  <div className="text-2xl font-extrabold text-sky-700">
                    {savedSummary.trueUncompensatedAromDeg}°
                  </div>
                </div>
                <div className="bg-white rounded-xl p-2.5 border border-emerald-200">
                  <div className="text-[11px] font-semibold text-slate-500">ĐỐI XỨNG LSI</div>
                  <div className="text-2xl font-extrabold text-indigo-700">
                    {savedSummary.lsiPct}%
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onViewDashboard(exerciseId)}
                className="w-full py-2.5 rounded-xl bg-emerald-700 text-white font-bold text-sm hover:bg-emerald-800 cursor-pointer"
              >
                Xem Biểu Đồ Tiến Triển Dài Hạn & Báo Cáo PDF →
              </button>
            </div>
          )}

          {/* Live Kinematic Gauges */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Activity className="w-4 h-4 text-sky-600" aria-hidden="true" />
                Thông số Động học 3D Thời gian thực
              </h3>
              <span className="text-xs font-mono text-slate-500">
                {poseFrame ? `${poseFrame.inferenceMs.toFixed(1)} ms` : '—'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs font-semibold text-slate-500">{exercise.primaryJointLabelVi}</div>
                <div className="text-2xl font-extrabold text-sky-700 mt-1">
                  {analysis ? `${analysis.currentExcursionDeg}°` : '0°'}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Mục tiêu: {Math.round(baseline?.adaptiveTargetDeg ?? 90)}° (Lành:{' '}
                  {baseline?.unaffectedSideDeg ?? exercise.aaosNormalDeg}°)
                </div>
              </div>

              <div
                className={`p-3.5 rounded-xl border ${
                  analysis?.compensation.isCompensating
                    ? 'bg-rose-50 border-rose-300'
                    : 'bg-emerald-50/70 border-emerald-200'
                }`}
              >
                <div className="text-xs font-semibold text-slate-600">Độ tinh khiết (Không bù trừ)</div>
                <div
                  className={`text-2xl font-extrabold mt-1 ${
                    analysis?.compensation.isCompensating ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  {analysis ? `${analysis.compensation.compensationScore}/100` : '100/100'}
                </div>
                <div className="text-[11px] text-slate-600 mt-0.5">
                  {analysis?.compensation.isCompensating
                    ? 'Phát hiện bù trừ!'
                    : 'Trục cột sống thẳng chuẩn'}
                </div>
              </div>
            </div>

            {/* Compensation Progress Bars */}
            <div className="space-y-2.5 text-xs">
              <div>
                <div className="flex justify-between font-semibold mb-1">
                  <span className="text-slate-700">Độ nghiêng trục cột sống (Trunk Tilt)</span>
                  <span
                    className={
                      (analysis?.compensation.trunkTiltDeg ?? 0) > exercise.thresholds.maxTrunkTiltDeg
                        ? 'text-rose-600 font-bold'
                        : 'text-emerald-700'
                    }
                  >
                    {analysis?.compensation.trunkTiltDeg ?? 0}° / ≤ {exercise.thresholds.maxTrunkTiltDeg}°
                  </span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      (analysis?.compensation.trunkTiltDeg ?? 0) > exercise.thresholds.maxTrunkTiltDeg
                        ? 'bg-rose-500'
                        : 'bg-emerald-500'
                    }`}
                    style={{
                      width: `${Math.min(100, ((analysis?.compensation.trunkTiltDeg ?? 0) / 25) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              {exercise.category === 'upper' && (
                <div>
                  <div className="flex justify-between font-semibold mb-1">
                    <span className="text-slate-700">Nhún đai vai bù trừ (Shoulder Hiking)</span>
                    <span
                      className={
                        (analysis?.compensation.shoulderHikeRatio ?? 0) >
                        exercise.thresholds.maxShoulderHikePct
                          ? 'text-rose-600 font-bold'
                          : 'text-emerald-700'
                      }
                    >
                      {analysis?.compensation.shoulderHikeRatio ?? 0}% / ≤{' '}
                      {exercise.thresholds.maxShoulderHikePct}%
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        (analysis?.compensation.shoulderHikeRatio ?? 0) >
                        exercise.thresholds.maxShoulderHikePct
                          ? 'bg-rose-500'
                          : 'bg-sky-500'
                      }`}
                      style={{
                        width: `${Math.min(100, ((analysis?.compensation.shoulderHikeRatio ?? 0) / 18) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {exercise.id === 'LE-02' && (
                <div>
                  <div className="flex justify-between font-semibold mb-1">
                    <span className="text-slate-700">Độ lệch tải trọng tâm sang chân lành</span>
                    <span
                      className={
                        (analysis?.compensation.lateralWeightShiftPct ?? 0) > 10
                          ? 'text-rose-600 font-bold'
                          : 'text-emerald-700'
                      }
                    >
                      {analysis?.compensation.lateralWeightShiftPct ?? 0}% / ≤ 10%
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        (analysis?.compensation.lateralWeightShiftPct ?? 0) > 10
                          ? 'bg-rose-500'
                          : 'bg-emerald-500'
                      }`}
                      style={{
                        width: `${Math.min(100, ((analysis?.compensation.lateralWeightShiftPct ?? 0) / 35) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Rep-by-Rep Clinical Log Table */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 mb-3">
              Chi tiết từng lần tập (AROM Thực vs. Góc Thô & Độ mượt SPARC)
            </h3>
            {analysis && analysis.repHistory.length > 0 ? (
              <div className="overflow-x-auto max-h-64 overflow-y-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <caption className="sr-only">
                    Bảng chi tiết các lần tập vừa thực hiện trong buổi tập hiện tại
                  </caption>
                  <thead className="bg-slate-100 text-slate-700 sticky top-0">
                    <tr>
                      <th scope="col" className="py-2 px-2.5 rounded-l-lg">
                        Lần
                      </th>
                      <th scope="col" className="py-2 px-2">
                        AROM Thực
                      </th>
                      <th scope="col" className="py-2 px-2">
                        Góc Thô
                      </th>
                      <th scope="col" className="py-2 px-2">
                        Nghiêng
                      </th>
                      <th scope="col" className="py-2 px-2">
                        SPARC
                      </th>
                      <th scope="col" className="py-2 px-2.5 rounded-r-lg">
                        Đánh giá
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {[...analysis.repHistory].reverse().map((r) => (
                      <tr key={r.repNumber} className="hover:bg-slate-50">
                        <td className="py-2 px-2.5 font-bold text-slate-900">#{r.repNumber}</td>
                        <td className="py-2 px-2 font-bold text-sky-700">
                          {r.uncompensatedPeakAngle}°
                        </td>
                        <td className="py-2 px-2 text-slate-500">{r.rawPeakAngle}°</td>
                        <td
                          className={`py-2 px-2 font-semibold ${
                            r.maxTrunkTiltDeg > exercise.thresholds.maxTrunkTiltDeg
                              ? 'text-rose-600'
                              : 'text-slate-700'
                          }`}
                        >
                          {r.maxTrunkTiltDeg}°
                        </td>
                        <td className="py-2 px-2 font-mono text-slate-700">{r.sparcSmoothness}</td>
                        <td className="py-2 px-2.5">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              r.status === 'good'
                                ? 'bg-emerald-100 text-emerald-800'
                                : r.status === 'compensated'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {r.status === 'good'
                              ? 'Đạt chuẩn'
                              : r.status === 'compensated'
                                ? 'Bù trừ'
                                : 'Chưa tới'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-500 py-6 text-center">
                Chưa có lần tập hoàn thành. Bấm <strong>"Bắt đầu tập"</strong> (có thể dùng chế độ{' '}
                <strong>Mô phỏng 3D</strong> để xem hệ thống chấm điểm trực tiếp ngay lập tức).
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
