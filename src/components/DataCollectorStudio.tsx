/**
 * Live 33-Point Skeleton Data Collector Studio:
 * - Volunteer metadata (Subject ID, Side, Split/Label, Target Level or Wrong Error Type)
 * - Side-by-side Visual Pose Guide Card with anatomical images
 * - 2-Second Auto-Zero Neutral Posture Calibration -> 3-2-1 Countdown -> Auto Rep Segmenter
 * - Visual Rep Review Card (Keep / Discard) or Hands-free Auto-Keep for clean sets
 * - Voice cues in Vietnamese via Web Speech API
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  RotateCcw,
  Square,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MediaPipePoseEngine, type PoseModelVariant } from '../ai/poseEngine';
import {
  EXERCISE_LIST,
  EXERCISE_SPECS,
  TRAIN_REPS_PER_LEVEL,
} from '../core/exercises';
import { buildNeutralCalibration } from '../core/features16';
import {
  AutoRepSegmenter,
  type SegmentedRepCandidate,
  type SegmenterPhase,
} from '../core/repSegmenter';
import { addRecordedSample } from '../storage/datasetDb';
import type {
  ActiveSide,
  AmplitudeLevel,
  DatasetSplit,
  ExerciseId,
  Landmark3D,
  NeutralCalibration,
  PoseFrameResult,
  RecordedRepSample,
  SampleLabel,
  WrongErrorType,
} from '../types/dataset';
import { CollectorCanvas, type CollectorStage } from './CollectorCanvas';
import { PoseGuideCard } from './PoseGuideCard';
import { RepReviewCard } from './RepReviewCard';
import { VietnameseVoiceCoach } from './VoiceCoach';

interface DataCollectorStudioProps {
  samples: RecordedRepSample[];
  subjectId: string;
  onSubjectIdChange: (id: string) => void;
  exerciseId: ExerciseId;
  onExerciseIdChange: (id: ExerciseId) => void;
  split: DatasetSplit;
  label: SampleLabel;
  amplitudeLevel: AmplitudeLevel;
  onSplitLabelChange: (split: DatasetSplit, label: SampleLabel) => void;
  onLevelChange: (level: AmplitudeLevel) => void;
  onSampleSaved: () => Promise<void>;
}

export const DataCollectorStudio: React.FC<DataCollectorStudioProps> = ({
  samples,
  subjectId,
  onSubjectIdChange,
  exerciseId,
  onExerciseIdChange,
  split,
  label,
  amplitudeLevel,
  onSplitLabelChange,
  onLevelChange,
  onSampleSaved,
}) => {
  const [side, setSide] = useState<ActiveSide>('right');
  const [errorType, setErrorType] = useState<Exclude<WrongErrorType, 'none'>>('trunk_lean');
  const [modelVariant, setModelVariant] = useState<PoseModelVariant>('full');
  const [mirrorVideo, setMirrorVideo] = useState<boolean>(true);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(true);
  const [autoKeepValid, setAutoKeepValid] = useState<boolean>(false);
  const [videoSource, setVideoSource] = useState<'webcam' | 'video'>('webcam');
  const [uploadedVideoUrl, setUploadedVideoUrl] = useState<string | null>(null);

  const [stage, setStage] = useState<CollectorStage>('STOPPED');
  const [calProgressPct, setCalProgressPct] = useState<number>(0);
  const [countdownSec, setCountdownSec] = useState<number>(3);
  const [engineStatus, setEngineStatus] = useState<string>('Sẵn sàng');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [toastMsg, setToastMsg] = useState<string>('');

  const [poseFrame, setPoseFrame] = useState<PoseFrameResult | null>(null);
  const [segmenterPhase, setSegmenterPhase] = useState<SegmenterPhase>('IDLE');
  const [currentAngleDeg, setCurrentAngleDeg] = useState<number>(0);
  const [relTrunkDeg, setRelTrunkDeg] = useState<number>(0);
  const [framingOk, setFramingOk] = useState<boolean>(true);
  const [framingMessageVi, setFramingMessageVi] = useState<string>('');
  const [neutralCal, setNeutralCal] = useState<NeutralCalibration | null>(null);
  const [pendingRep, setPendingRep] = useState<SegmentedRepCandidate | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const engineRef = useRef<MediaPipePoseEngine | null>(null);
  const segmenterRef = useRef<AutoRepSegmenter | null>(null);
  const voiceRef = useRef<VietnameseVoiceCoach>(new VietnameseVoiceCoach());
  const sessionTagRef = useRef<string>(new Date().toISOString().slice(0, 10));

  // Mutable live refs read inside rAF loop so switching level/label takes effect immediately
  const liveParamsRef = useRef({
    subjectId,
    exerciseId,
    side,
    split,
    label,
    amplitudeLevel,
    errorType,
    autoKeepValid,
  });

  useEffect(() => {
    liveParamsRef.current = {
      subjectId,
      exerciseId,
      side,
      split,
      label,
      amplitudeLevel,
      errorType,
      autoKeepValid,
    };
    segmenterRef.current?.setAllowFastDuration(split === 'test' && label === 'wrong');
  }, [subjectId, exerciseId, side, split, label, amplitudeLevel, errorType, autoKeepValid]);

  useEffect(() => {
    voiceRef.current.setEnabled(voiceEnabled);
  }, [voiceEnabled]);

  const spec = EXERCISE_SPECS[exerciseId];
  const isWrongMode = split === 'test' && label === 'wrong';

  // Count Train samples per amplitude level for current volunteer & exercise
  const levelCounts = useMemo(() => {
    const counts: Record<AmplitudeLevel, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const s of samples) {
      if (
        s.subjectId === subjectId &&
        s.exerciseId === exerciseId &&
        s.split === 'train' &&
        s.label === 'correct'
      ) {
        counts[s.amplitudeLevel] = (counts[s.amplitudeLevel] ?? 0) + 1;
      }
    }
    return counts;
  }, [samples, subjectId, exerciseId]);

  const stopCamera = useCallback(() => {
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
      if (videoSource === 'webcam') {
        videoRef.current.srcObject = null;
      }
    }
    segmenterRef.current?.reset();
    voiceRef.current.stop();
    setStage('STOPPED');
    setSegmenterPhase('IDLE');
    setCalProgressPct(0);
  }, [videoSource]);

  // Reset calibration when exercise or side changes
  useEffect(() => {
    stopCamera();
    setNeutralCal(null);
    setPendingRep(null);
    setErrorMsg('');
  }, [exerciseId, side, stopCamera]);

  useEffect(() => {
    return () => {
      stopCamera();
      engineRef.current?.dispose();
      if (uploadedVideoUrl) URL.revokeObjectURL(uploadedVideoUrl);
    };
  }, [stopCamera, uploadedVideoUrl]);

  const commitSampleToDb = useCallback(
    async (candidate: SegmentedRepCandidate, neutral: NeutralCalibration) => {
      const p = liveParamsRef.current;
      const exSpec = EXERCISE_SPECS[p.exerciseId];
      const record: RecordedRepSample = {
        sampleUuid:
          typeof crypto !== 'undefined' && 'randomUUID' in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        schemaVersion: '2.0',
        subjectId: p.subjectId.trim().toUpperCase() || 'S01',
        sessionTag: sessionTagRef.current,
        exerciseId: p.exerciseId,
        exerciseIndex: exSpec.index,
        side: p.side,
        split: p.split,
        label: p.label,
        amplitudeLevel: p.amplitudeLevel,
        errorType: p.label === 'wrong' ? p.errorType : 'none',
        recordedAtISO: new Date().toISOString(),
        fpsEstimate: candidate.fpsEstimate,
        neutralCalibration: neutral,
        features32x16: candidate.features32x16,
        angleCurve32: candidate.angleCurve32,
        rawWorldSequence: candidate.rawWorldSequence,
        summary: candidate.summary,
      };

      await addRecordedSample(record);
      await onSampleSaved();
      setToastMsg(
        `Đã lưu mẫu ${record.exerciseId} (${
          record.label === 'correct' ? `Tầm ${record.amplitudeLevel}` : 'TEST SAI'
        } • Góc đỉnh ${record.summary.peakAngleDeg}°)!`
      );
      voiceRef.current.speak('Đã lưu mẫu thành công');

      // Auto-advance to next amplitude level in TRAIN mode once current level reaches 4/4!
      if (p.split === 'train' && p.label === 'correct') {
        const currentCountAfterSave = (levelCounts[p.amplitudeLevel] ?? 0) + 1;
        if (currentCountAfterSave >= TRAIN_REPS_PER_LEVEL && p.amplitudeLevel < 4) {
          const nextLv = (p.amplitudeLevel + 1) as AmplitudeLevel;
          onLevelChange(nextLv);
          voiceRef.current.speak(`Đã đủ tầm ${p.amplitudeLevel}, chuyển sang tầm ${nextLv}`);
        }
      }
    },
    [levelCounts, onLevelChange, onSampleSaved]
  );

  const startCaptureFlow = async () => {
    setErrorMsg('');
    setToastMsg('');
    setPendingRep(null);

    try {
      if (!engineRef.current) {
        engineRef.current = new MediaPipePoseEngine();
      }
      await engineRef.current.initialize(modelVariant, setEngineStatus);
      engineRef.current.resetFilters();

      const videoEl = videoRef.current;
      if (!videoEl) return;

      if (videoSource === 'webcam') {
        setEngineStatus('Đang bật Webcam (100% cục bộ)...');
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: 'user' },
          audio: false,
        });
        streamRef.current = stream;
        videoEl.srcObject = stream;
        await videoEl.play();
      } else {
        if (!uploadedVideoUrl) {
          setErrorMsg('Vui lòng chọn file video (.mp4 / .mov) trước khi bấm Bắt đầu.');
          return;
        }
        videoEl.srcObject = null;
        videoEl.src = uploadedVideoUrl;
        videoEl.currentTime = 0;
        await videoEl.play();
      }

      // Phase 1: 2-Second Auto-Zero Neutral Posture Capture
      setStage('CALIBRATING');
      setCalProgressPct(0);
      setEngineStatus(`Đang chụp mốc ngồi/đứng nghỉ 2 giây (${engineRef.current.delegate})...`);
      voiceRef.current.speak('Hãy ngồi thẳng giữ yên trong 2 giây để máy lấy mốc chuẩn');

      const calStartMs = performance.now();
      const calDurationMs = 2000;
      const calFrames: Landmark3D[][] = [];
      let localStage: CollectorStage = 'CALIBRATING';
      let countdownStartMs = 0;
      let activeNeutral: NeutralCalibration | null = null;

      const loop = () => {
        if (!videoEl || videoEl.paused || videoEl.ended) {
          if (videoSource === 'video' && videoEl?.ended) {
            setStage('STOPPED');
            setEngineStatus('Đã duyệt xong video.');
          }
          return;
        }

        const nowMs = performance.now();
        const frame = engineRef.current?.detectFrame(videoEl, nowMs, videoSource);

        if (frame) {
          setPoseFrame(frame);

          if (localStage === 'CALIBRATING') {
            calFrames.push(frame.worldLandmarks);
            const pct = Math.min(100, ((nowMs - calStartMs) / calDurationMs) * 100);
            setCalProgressPct(pct);

            if (nowMs - calStartMs >= calDurationMs) {
              const p = liveParamsRef.current;
              const calRes = buildNeutralCalibration(calFrames, p.exerciseId, p.side);
              if (!calRes.ok) {
                setErrorMsg(calRes.reasonVi);
                voiceRef.current.speak('Chụp mốc nghỉ chưa đạt, hãy giữ yên và thử lại', 'urgent');
                stopCamera();
                return;
              }
              activeNeutral = calRes.calibration;
              setNeutralCal(activeNeutral);
              segmenterRef.current = new AutoRepSegmenter(
                p.exerciseId,
                p.side,
                activeNeutral,
                p.split === 'test' && p.label === 'wrong'
              );
              localStage = 'COUNTDOWN';
              countdownStartMs = nowMs;
              setStage('COUNTDOWN');
              setCountdownSec(3);
              voiceRef.current.speak('Chụp mốc thành công. Chuẩn bị 3, 2, 1');
            }
          } else if (localStage === 'COUNTDOWN') {
            const rem = Math.ceil(3 - (nowMs - countdownStartMs) / 1000);
            setCountdownSec(Math.max(1, rem));
            if (nowMs - countdownStartMs >= 2600) {
              localStage = 'RECORDING';
              setStage('RECORDING');
              setEngineStatus(`Đang thu dữ liệu 33 mốc 3D (${engineRef.current?.delegate})`);
              voiceRef.current.speak('Bắt đầu tập');
            }
          } else if (localStage === 'RECORDING' && segmenterRef.current && activeNeutral) {
            const out = segmenterRef.current.pushFrame(frame);
            setSegmenterPhase(out.phase);
            setCurrentAngleDeg(out.currentAngleDeg);
            setRelTrunkDeg(out.relTrunkDeg);
            setFramingOk(out.framingOk);
            setFramingMessageVi(out.framingMessageVi);

            if (out.completedRep) {
              if (out.completedRep.passedQuality && liveParamsRef.current.autoKeepValid) {
                void commitSampleToDb(out.completedRep, activeNeutral);
              } else {
                setPendingRep(out.completedRep);
                if (out.completedRep.passedQuality) {
                  voiceRef.current.speak('Xong 1 lần tập, bấm Giữ hoặc Bỏ');
                } else {
                  voiceRef.current.speak('Mẫu vừa rồi chưa đạt chất lượng, hãy làm lại', 'urgent');
                }
              }
            }
          }
        }

        rafRef.current = requestAnimationFrame(loop);
      };

      rafRef.current = requestAnimationFrame(loop);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể truy cập Webcam.';
      setErrorMsg(`Lỗi bật Camera: ${msg}. Vui lòng cấp quyền Camera trên trình duyệt rồi thử lại.`);
      setStage('STOPPED');
    }
  };

  const targetAngleDeg =
    spec.levels.find((l) => l.level === amplitudeLevel)?.targetAngleDeg ?? 90;

  return (
    <div className="space-y-5">
      <video ref={videoRef} playsInline muted className="hidden" />

      {/* Top Volunteer & Exercise Control Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end">
          {/* Subject ID */}
          <div className="md:col-span-2">
            <label htmlFor="subject-id-input" className="block text-xs font-bold uppercase text-slate-500 mb-1">
              Mã người quay
            </label>
            <input
              id="subject-id-input"
              type="text"
              value={subjectId}
              onChange={(e) => onSubjectIdChange(e.target.value.toUpperCase())}
              placeholder="VD: S01"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-extrabold text-slate-900 uppercase"
            />
          </div>

          {/* Exercise Picker */}
          <div className="md:col-span-4">
            <label htmlFor="collector-exercise" className="block text-xs font-bold uppercase text-slate-500 mb-1">
              Động tác đang thu (6 bài)
            </label>
            <select
              id="collector-exercise"
              value={exerciseId}
              onChange={(e) => onExerciseIdChange(e.target.value as ExerciseId)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-900"
            >
              <optgroup label="Nhóm Chi Trên (Ngồi ghế)">
                {EXERCISE_LIST.filter((x) => x.category === 'upper').map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.code} — {x.nameVi}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Nhóm Chi Dưới & Thăng Bằng">
                {EXERCISE_LIST.filter((x) => x.category === 'lower').map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.code} — {x.nameVi}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          {/* Active Side */}
          <div className="md:col-span-2">
            <label htmlFor="active-side-select" className="block text-xs font-bold uppercase text-slate-500 mb-1">
              Tay / Chân tập
            </label>
            <select
              id="active-side-select"
              value={side}
              onChange={(e) => setSide(e.target.value as ActiveSide)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-900"
            >
              <option value="right">Bên Phải</option>
              <option value="left">Bên Trái</option>
            </select>
          </div>

          {/* Recording Mode: TRAIN ĐÚNG | TEST ĐÚNG | TEST SAI */}
          <div className="md:col-span-4">
            <span className="block text-xs font-bold uppercase text-slate-500 mb-1">
              Chế độ thu nhãn dữ liệu
            </span>
            <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => onSplitLabelChange('train', 'correct')}
                className={`py-2 px-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  split === 'train'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Train ĐÚNG
              </button>
              <button
                type="button"
                onClick={() => onSplitLabelChange('test', 'correct')}
                className={`py-2 px-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  split === 'test' && label === 'correct'
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Test ĐÚNG
              </button>
              <button
                type="button"
                onClick={() => onSplitLabelChange('test', 'wrong')}
                className={`py-2 px-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  isWrongMode
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Test SAI
              </button>
            </div>
          </div>
        </div>

        {/* Camera Controls & Options */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
            <div className="inline-flex items-center gap-1.5">
              <label htmlFor="src-mode" className="font-semibold">Nguồn:</label>
              <select
                id="src-mode"
                value={videoSource}
                onChange={(e) => {
                  stopCamera();
                  setVideoSource(e.target.value as 'webcam' | 'video');
                }}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold bg-white"
              >
                <option value="webcam">Webcam trực tiếp</option>
                <option value="video">Video quay sẵn (.mp4)</option>
              </select>
            </div>

            <div className="inline-flex items-center gap-1.5">
              <label htmlFor="mp-variant" className="font-semibold">MediaPipe:</label>
              <select
                id="mp-variant"
                value={modelVariant}
                onChange={(e) => setModelVariant(e.target.value as PoseModelVariant)}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold bg-white"
              >
                <option value="full">Bản Full (Chuẩn nhất)</option>
                <option value="lite">Bản Lite (Nhẹ/Nhanh)</option>
              </select>
            </div>

            <label htmlFor="chk-autokeep" className="inline-flex items-center gap-1.5 font-semibold cursor-pointer text-emerald-800">
              <input
                id="chk-autokeep"
                type="checkbox"
                checked={autoKeepValid}
                onChange={(e) => setAutoKeepValid(e.target.checked)}
                className="accent-emerald-600 w-4 h-4"
              />
              Tự lưu rep đạt chuẩn (rảnh tay quay liên tục)
            </label>

            <label htmlFor="chk-mirror-cam" className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                id="chk-mirror-cam"
                type="checkbox"
                checked={mirrorVideo}
                onChange={(e) => setMirrorVideo(e.target.checked)}
              />
              Lật gương
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setVoiceEnabled((v) => !v)}
              aria-pressed={voiceEnabled}
              aria-label={voiceEnabled ? 'Tắt giọng nói hướng dẫn' : 'Bật giọng nói hướng dẫn'}
              className={`p-2.5 rounded-xl border cursor-pointer ${
                voiceEnabled
                  ? 'bg-sky-50 border-sky-300 text-sky-700'
                  : 'bg-slate-50 border-slate-200 text-slate-400'
              }`}
              title="Bật / Tắt giọng nói đếm nhịp"
            >
              {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            {stage === 'STOPPED' ? (
              <button
                type="button"
                onClick={() => void startCaptureFlow()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 text-white font-bold text-sm hover:bg-sky-700 shadow-sm cursor-pointer"
              >
                <Camera className="w-4 h-4" aria-hidden="true" />
                Bật Camera & Chụp Mốc 0 (2 giây)
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    void startCaptureFlow();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Chụp lại mốc 0
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 text-white font-bold text-sm hover:bg-rose-700 shadow-sm cursor-pointer"
                >
                  <Square className="w-4 h-4" aria-hidden="true" />
                  Dừng Camera
                </button>
              </>
            )}
          </div>
        </div>

        {videoSource === 'video' && (
          <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-teal-50 border border-teal-200 text-xs">
            <Upload className="w-4 h-4 text-teal-700" aria-hidden="true" />
            <label htmlFor="upload-mp4-data" className="font-bold text-teal-950">
              Chọn video quay sẵn (.mp4 / .mov):
            </label>
            <input
              id="upload-mp4-data"
              type="file"
              accept="video/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (uploadedVideoUrl) URL.revokeObjectURL(uploadedVideoUrl);
                setUploadedVideoUrl(URL.createObjectURL(f));
              }}
              className="text-xs text-teal-900 file:mr-2 file:py-1 file:px-3 file:rounded-lg file:border-0 file:bg-teal-600 file:text-white file:font-semibold cursor-pointer"
            />
          </div>
        )}
      </div>

      {/* Status & Error Banners */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-sm font-medium"
        >
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-sm font-semibold"
        >
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Main 2-Column Layout: Left = Live Webcam Canvas + Rep Review | Right = Visual Pose Guide Card */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 space-y-4">
          <CollectorCanvas
            videoRef={videoRef}
            poseFrame={poseFrame}
            exerciseId={exerciseId}
            side={side}
            amplitudeLevel={amplitudeLevel}
            stage={stage}
            calibrationProgressPct={calProgressPct}
            countdownSec={countdownSec}
            segmenterPhase={segmenterPhase}
            currentAngleDeg={currentAngleDeg}
            relTrunkDeg={relTrunkDeg}
            framingOk={framingOk}
            framingMessageVi={framingMessageVi}
            mirrorVideo={mirrorVideo}
            isWrongMode={isWrongMode}
            repProgressText={
              split === 'train'
                ? `Đã lưu Tầm ${amplitudeLevel}: ${levelCounts[amplitudeLevel]}/${TRAIN_REPS_PER_LEVEL}`
                : undefined
            }
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 px-1">
            <span>Trạng thái AI: <strong className="text-slate-700">{engineStatus}</strong></span>
            {neutralCal && (
              <span className="text-emerald-700 font-semibold">
                Mốc 0 đã khóa: Lưng nghiêng {neutralCal.trunkLateral0Deg}° • Ngả {neutralCal.trunkSagittal0Deg}° • Góc nghỉ {neutralCal.restPrimaryAngleDeg}°
              </span>
            )}
          </div>

          {pendingRep && neutralCal && (
            <RepReviewCard
              candidate={pendingRep}
              targetAngleDeg={targetAngleDeg}
              isWrongMode={isWrongMode}
              onKeep={() => {
                const rep = pendingRep;
                setPendingRep(null);
                void commitSampleToDb(rep, neutralCal);
              }}
              onDiscard={() => {
                setPendingRep(null);
                setToastMsg('Đã bỏ qua mẫu vừa rồi.');
              }}
            />
          )}
        </div>

        {/* Right: Visual Pose Guide Card for Volunteers */}
        <div className="xl:col-span-5">
          <PoseGuideCard
            exerciseId={exerciseId}
            split={split}
            label={label}
            amplitudeLevel={amplitudeLevel}
            errorType={errorType}
            levelCounts={levelCounts}
            onSelectLevel={onLevelChange}
            onSelectErrorType={setErrorType}
          />
        </div>
      </div>
    </div>
  );
};
