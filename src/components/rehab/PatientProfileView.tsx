/**
 * Patient Profile & Live 3-Rep Healthy-Side Baseline Calibration View (Phase 3).
 * Lets the user configure affected side & measure their own healthy limb over 3 reps
 * via Webcam so LSI (%) and 4-Level Target ROMs are 100% personalized.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  RotateCcw,
  Save,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { MediaPipePoseEngine } from '../../ai/poseEngine';
import { EXERCISE_LIST, EXERCISE_SPECS } from '../../core/exercises';
import {
  buildNeutralCalibration,
  checkFramingVisibility,
  computePrimaryExcursionDeg,
} from '../../core/features16';
import {
  computeLevelTargetDeg,
  DEFAULT_HEALTHY_BASELINES,
} from '../../core/rehabEngine';
import { AutoRepSegmenter, type SegmenterPhase } from '../../core/repSegmenter';
import { resetAllRehabProgress, savePatientProfile } from '../../storage/rehabDb';
import type {
  ActiveSide,
  ExerciseId,
  Landmark3D,
  NeutralCalibration,
  PoseFrameResult,
} from '../../types/dataset';
import type { PatientProfile } from '../../types/rehab';
import type { CollectorStage } from '../CollectorCanvas';
import { VietnameseVoiceCoach } from '../VoiceCoach';
import { RehabCanvas } from './RehabCanvas';

interface PatientProfileViewProps {
  profile: PatientProfile;
  sessionCount: number;
  onProfileUpdated: (next: PatientProfile) => void;
  onProgressReset: () => Promise<void>;
}

const TARGET_BASELINE_REPS = 3;

export const PatientProfileView: React.FC<PatientProfileViewProps> = ({
  profile,
  sessionCount,
  onProfileUpdated,
  onProgressReset,
}) => {
  const [patientName, setPatientName] = useState(profile.patientName);
  const [patientCode, setPatientCode] = useState(profile.patientCode);
  const [affectedSide, setAffectedSide] = useState<ActiveSide>(profile.affectedSide);
  const [saveNotice, setSaveNotice] = useState('');

  // Live 3-Rep Healthy-Side Webcam Calibrator
  const [calExerciseId, setCalExerciseId] = useState<ExerciseId>('UE-01');
  const healthySide: ActiveSide = affectedSide === 'right' ? 'left' : 'right';

  const [stage, setStage] = useState<CollectorStage>('STOPPED');
  const [prepCountdownSec, setPrepCountdownSec] = useState(5);
  const [calRemainingSec, setCalRemainingSec] = useState(5);
  const [calProgressPct, setCalProgressPct] = useState(0);
  const [countdownSec, setCountdownSec] = useState(2);
  const [segmenterPhase, setSegmenterPhase] = useState<SegmenterPhase>('IDLE');
  const [currentAngleDeg, setCurrentAngleDeg] = useState(0);
  const [relTrunkDeg, setRelTrunkDeg] = useState(0);
  const [framingOk, setFramingOk] = useState(true);
  const [framingMessageVi, setFramingMessageVi] = useState('');
  const [poseFrame, setPoseFrame] = useState<PoseFrameResult | null>(null);
  const [recordedPeaks, setRecordedPeaks] = useState<number[]>([]);
  const [calError, setCalError] = useState('');
  const [calSuccessMsg, setCalSuccessMsg] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const poseEngineRef = useRef<MediaPipePoseEngine | null>(null);
  const segmenterRef = useRef<AutoRepSegmenter | null>(null);
  const voiceRef = useRef<VietnameseVoiceCoach>(new VietnameseVoiceCoach());
  const peaksRef = useRef<number[]>([]);
  const profileRef = useRef<PatientProfile>(profile);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    setPatientName(profile.patientName);
    setPatientCode(profile.patientCode);
    setAffectedSide(profile.affectedSide);
  }, [profile.patientName, profile.patientCode, profile.affectedSide]);

  const stopCalCamera = useCallback(() => {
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
      videoRef.current.srcObject = null;
    }
    segmenterRef.current?.reset();
    voiceRef.current.stop();
    setStage('STOPPED');
    setSegmenterPhase('IDLE');
    setCalProgressPct(0);
  }, []);

  useEffect(() => {
    return () => {
      stopCalCamera();
      poseEngineRef.current?.dispose();
    };
  }, [stopCalCamera]);

  const handleSaveBasicProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated: PatientProfile = {
      ...profile,
      patientName: patientName.trim() || 'Người tập phục hồi',
      patientCode: patientCode.trim().toUpperCase() || 'BN-01',
      affectedSide,
      updatedAtISO: new Date().toISOString(),
    };
    await savePatientProfile(updated);
    onProfileUpdated(updated);
    setSaveNotice('Đã lưu hồ sơ người tập thành công!');
    window.setTimeout(() => setSaveNotice(''), 3000);
  };

  const handleManualBaselineChange = async (exId: ExerciseId, newDeg: number) => {
    if (!Number.isFinite(newDeg) || newDeg < 15 || newDeg > 180) return;
    const updated: PatientProfile = {
      ...profile,
      healthyBaselineDeg: {
        ...profile.healthyBaselineDeg,
        [exId]: Math.round(newDeg),
      },
      baselineSource: {
        ...profile.baselineSource,
        [exId]: 'webcam_healthy',
      },
      updatedAtISO: new Date().toISOString(),
    };
    await savePatientProfile(updated);
    onProfileUpdated(updated);
  };

  const handleResetBaselineToDefault = async (exId: ExerciseId) => {
    const updated: PatientProfile = {
      ...profile,
      healthyBaselineDeg: {
        ...profile.healthyBaselineDeg,
        [exId]: DEFAULT_HEALTHY_BASELINES[exId],
      },
      baselineSource: {
        ...profile.baselineSource,
        [exId]: 'default',
      },
      updatedAtISO: new Date().toISOString(),
    };
    await savePatientProfile(updated);
    onProfileUpdated(updated);
  };

  const startHealthyCalibration = async () => {
    setCalError('');
    setCalSuccessMsg('');
    setRecordedPeaks([]);
    peaksRef.current = [];

    try {
      if (!poseEngineRef.current) {
        poseEngineRef.current = new MediaPipePoseEngine();
      }
      await poseEngineRef.current.initialize('full');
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

      const targetEx = calExerciseId;
      const targetSide = healthySide;
      const PREP_MS = 5000;
      const CAL_MS = 5000;
      const READY_MS = 2000;

      let localStage: CollectorStage = 'PREP';
      let stageStartMs = performance.now();
      let calFrames: Landmark3D[][] = [];
      let calFrames2D: Landmark3D[][] = [];
      let activeNeutral: NeutralCalibration | null = null;

      setStage('PREP');
      setPrepCountdownSec(5);
      setCalRemainingSec(5);
      voiceRef.current.speak(
        `Đo mốc bên lành bằng bên ${targetSide === 'left' ? 'trái' : 'phải'}. 5 giây vào vị trí.`
      );

      const loop = () => {
        if (!videoEl || videoEl.paused || videoEl.ended) return;
        const nowMs = performance.now();
        const frame = poseEngineRef.current?.detectFrame(videoEl, nowMs, 'webcam');

        if (frame) {
          setPoseFrame(frame);

          if (localStage === 'PREP') {
            const framing = checkFramingVisibility(targetEx, targetSide, frame.worldLandmarks);
            setFramingOk(framing.ok);
            setFramingMessageVi(framing.messageVi);
            setCurrentAngleDeg(
              Number(
                computePrimaryExcursionDeg(
                  targetEx,
                  targetSide,
                  frame.worldLandmarks,
                  frame.landmarks,
                  frame.aspectRatio
                ).toFixed(1)
              )
            );
            setPrepCountdownSec(Math.max(1, Math.ceil((PREP_MS - (nowMs - stageStartMs)) / 1000)));
            if (nowMs - stageStartMs >= PREP_MS) {
              localStage = 'CALIBRATING';
              stageStartMs = nowMs;
              calFrames = [];
              calFrames2D = [];
              setStage('CALIBRATING');
              voiceRef.current.speak('Giữ yên 5 giây để khóa mốc nghỉ', 'urgent');
            }
          } else if (localStage === 'CALIBRATING') {
            calFrames.push(frame.worldLandmarks);
            calFrames2D.push(frame.landmarks);
            const elapsed = nowMs - stageStartMs;
            setCalProgressPct(Math.min(100, (elapsed / CAL_MS) * 100));
            setCalRemainingSec(Math.max(1, Math.ceil((CAL_MS - elapsed) / 1000)));
            if (elapsed >= CAL_MS) {
              const res = buildNeutralCalibration(
                calFrames,
                targetEx,
                targetSide,
                calFrames2D,
                frame.aspectRatio
              );
              if (!res.ok) {
                setCalError(res.reasonVi);
                localStage = 'PREP';
                stageStartMs = nowMs;
                setStage('PREP');
                voiceRef.current.speak('Chưa khóa được mốc nghỉ, thử giữ yên lại', 'urgent');
              } else {
                activeNeutral = res.calibration;
                segmenterRef.current = new AutoRepSegmenter(targetEx, targetSide, activeNeutral, false);
                localStage = 'COUNTDOWN';
                stageStartMs = nowMs;
                setStage('COUNTDOWN');
                setCountdownSec(2);
                voiceRef.current.speak(
                  `Khóa mốc xong. Hãy thực hiện 3 lượt tối đa thật chậm bằng bên lành.`,
                  'urgent'
                );
              }
            }
          } else if (localStage === 'COUNTDOWN') {
            setCountdownSec(Math.max(1, Math.ceil((READY_MS - (nowMs - stageStartMs)) / 1000)));
            if (nowMs - stageStartMs >= READY_MS) {
              localStage = 'RECORDING';
              setStage('RECORDING');
              voiceRef.current.speak('Bắt đầu đo 3 lượt');
            }
          } else if (localStage === 'RECORDING' && segmenterRef.current && activeNeutral) {
            const out = segmenterRef.current.pushFrame(frame);
            setSegmenterPhase(out.phase);
            setCurrentAngleDeg(out.currentAngleDeg);
            setRelTrunkDeg(out.relTrunkDeg);
            setFramingOk(out.framingOk);
            setFramingMessageVi(out.framingMessageVi);

            if (out.completedRep && out.completedRep.passedQuality) {
              const pk = Math.round(out.completedRep.summary.peakAngleDeg);
              const nextPeaks = [...peaksRef.current, pk];
              peaksRef.current = nextPeaks;
              setRecordedPeaks(nextPeaks);

              if (nextPeaks.length >= TARGET_BASELINE_REPS) {
                const avgPeak = Math.round(
                  nextPeaks.reduce((a, b) => a + b, 0) / nextPeaks.length
                );
                const latestProf = profileRef.current;
                const updated: PatientProfile = {
                  ...latestProf,
                  affectedSide,
                  healthyBaselineDeg: {
                    ...latestProf.healthyBaselineDeg,
                    [targetEx]: avgPeak,
                  },
                  baselineSource: {
                    ...latestProf.baselineSource,
                    [targetEx]: 'webcam_healthy',
                  },
                  updatedAtISO: new Date().toISOString(),
                };
                void savePatientProfile(updated).then(() => {
                  onProfileUpdated(updated);
                });
                setCalSuccessMsg(
                  `Đã đo xong 3 lượt bên lành cho ${targetEx} (${nextPeaks.join('°, ')}°) → Lưu mốc 100% cá nhân = ${avgPeak}°!`
                );
                voiceRef.current.speak(
                  `Hoàn tất đo mốc bên lành, góc chuẩn cá nhân là ${avgPeak} độ`,
                  'urgent'
                );
                stopCalCamera();
                return;
              } else {
                voiceRef.current.speak(
                  `Đã ghi nhận lượt ${nextPeaks.length}, đạt ${pk} độ`,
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
      setCalError(err instanceof Error ? err.message : 'Không thể truy cập Webcam.');
      setStage('STOPPED');
    }
  };

  const handleResetAllProgress = async () => {
    const confirmed = window.confirm(
      `Bạn chắc chắn muốn xóa toàn bộ ${sessionCount} buổi tập phục hồi & đặt lại 6 bài tập về Cấp 1?\n(Bộ dữ liệu Thu Data huấn luyện AI ở tab 4 vẫn được giữ nguyên 100%.)`
    );
    if (!confirmed) return;
    await resetAllRehabProgress();
    await onProgressReset();
    setSaveNotice('Đã đặt lại tiến độ phục hồi về trạng thái ban đầu (Cấp 1).');
    window.setTimeout(() => setSaveNotice(''), 4000);
  };

  return (
    <div className="space-y-6">
      {/* Section A: Patient Profile Form */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <div className="flex items-center gap-2 mb-4">
          <UserCheck className="w-5 h-5 text-sky-600" aria-hidden="true" />
          <h2 className="text-lg font-black text-slate-900">
            Hồ Sơ Người Tập & Cấu Hình Bên Cần Phục Hồi
          </h2>
        </div>

        <form onSubmit={handleSaveBasicProfile} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <div>
            <label htmlFor="patient-name" className="block text-xs font-bold text-slate-700 mb-1">
              Họ và tên người tập
            </label>
            <input
              id="patient-name"
              type="text"
              value={patientName}
              onChange={(e) => setPatientName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="patient-code" className="block text-xs font-bold text-slate-700 mb-1">
              Mã hồ sơ
            </label>
            <input
              id="patient-code"
              type="text"
              value={patientCode}
              onChange={(e) => setPatientCode(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono font-bold text-slate-900 uppercase"
            />
          </div>

          <div>
            <label htmlFor="affected-side" className="block text-xs font-bold text-slate-700 mb-1">
              Bên yếu / cần phục hồi
            </label>
            <select
              id="affected-side"
              value={affectedSide}
              onChange={(e) => setAffectedSide(e.target.value as ActiveSide)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 bg-white"
            >
              <option value="right">Bên Phải (Đo mốc bằng Bên Trái)</option>
              <option value="left">Bên Trái (Đo mốc bằng Bên Phải)</option>
            </select>
          </div>

          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-bold shadow cursor-pointer"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            Lưu hồ sơ
          </button>
        </form>

        {saveNotice && (
          <div
            role="status"
            className="mt-3 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs font-bold text-emerald-800 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{saveNotice}</span>
          </div>
        )}
      </section>

      {/* Section B: Live 3-Rep Healthy-Side Calibrator */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-sky-600" aria-hidden="true" />
                Đo Mốc 100% Bên Lành Trực Tiếp (3 Lượt)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Hệ thống sẽ đo <strong>Bên {healthySide === 'left' ? 'Trái' : 'Phải'} (bên lành)</strong>{' '}
                trong 3 lượt thoải mái nhất để cá nhân hóa mốc 100% LSI cho bạn.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Chọn bài tập cần đo bên lành"
              disabled={stage !== 'STOPPED'}
              value={calExerciseId}
              onChange={(e) => {
                setCalExerciseId(e.target.value as ExerciseId);
                setRecordedPeaks([]);
                setCalSuccessMsg('');
              }}
              className="flex-1 min-w-[220px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 disabled:opacity-50"
            >
              {EXERCISE_LIST.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.code} — {ex.nameVi} (hiện tại: {profile.healthyBaselineDeg[ex.id]}°)
                </option>
              ))}
            </select>

            {stage === 'STOPPED' ? (
              <button
                type="button"
                onClick={startHealthyCalibration}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer shadow"
              >
                <Camera className="w-4 h-4" aria-hidden="true" />
                Bật Webcam Đo 3 Lượt
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCalCamera}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer shadow"
              >
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
                Dừng đo
              </button>
            )}
          </div>

          {calError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-bold text-rose-800">
              {calError}
            </div>
          )}

          {calSuccessMsg && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-xs font-bold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{calSuccessMsg}</span>
            </div>
          )}

          <div className="relative">
            <video ref={videoRef} playsInline muted className="hidden" />
            <RehabCanvas
              videoRef={videoRef}
              poseFrame={poseFrame}
              exerciseId={calExerciseId}
              side={healthySide}
              level={4}
              isWeeklyAssessment={false}
              targetAngleDeg={profile.healthyBaselineDeg[calExerciseId]}
              minTechScorePct={0}
              targetReps={TARGET_BASELINE_REPS}
              completedReps={recordedPeaks.length}
              passedReps={recordedPeaks.length}
              failedReps={0}
              stage={stage}
              segmenterPhase={segmenterPhase}
              prepCountdownSec={prepCountdownSec}
              calRemainingSec={calRemainingSec}
              calibrationProgressPct={calProgressPct}
              countdownSec={countdownSec}
              currentAngleDeg={currentAngleDeg}
              relTrunkDeg={relTrunkDeg}
              framingOk={framingOk}
              framingMessageVi={framingMessageVi}
              mirrorVideo={true}
              latestRep={null}
              showRepBanner={false}
              faultyLandmarks={[]}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 bg-slate-50 rounded-xl px-3.5 py-2.5 border border-slate-200">
            <span>
              Các góc đỉnh đã ghi ({recordedPeaks.length}/{TARGET_BASELINE_REPS}):{' '}
              <strong className="text-slate-900">
                {recordedPeaks.length ? recordedPeaks.map((d) => `${d}°`).join(' • ') : 'Chưa có'}
              </strong>
            </span>
            <span className="text-[11px] text-slate-500">
              {EXERCISE_SPECS[calExerciseId].startPostureVi}
            </span>
          </div>
        </div>

        {/* Baseline & 4-Level Target Table */}
        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 mb-1">
              Bảng Mốc 100% Cá Nhân & Mục Tiêu 4 Cấp Độ
            </h3>
            <p className="text-xs text-slate-600 mb-4">
              Khi cập nhật mốc 100% bên lành, góc mục tiêu từ Cấp 1 đến Cấp 4 sẽ tự động tính lại
              theo đúng tỷ lệ giải phẫu của riêng bạn.
            </p>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-[11px]">
                    <th className="py-2 pr-2">Động tác</th>
                    <th className="py-2 px-2">Mốc 100% (°)</th>
                    <th className="py-2 px-2">C1 → C4 (°)</th>
                    <th className="py-2 pl-2 text-right">Khôi phục</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {EXERCISE_LIST.map((ex) => {
                    const deg = profile.healthyBaselineDeg[ex.id];
                    const isMeasured = profile.baselineSource[ex.id] === 'webcam_healthy';
                    const c1 = computeLevelTargetDeg(ex.id, 1, deg);
                    const c2 = computeLevelTargetDeg(ex.id, 2, deg);
                    const c3 = computeLevelTargetDeg(ex.id, 3, deg);
                    const c4 = computeLevelTargetDeg(ex.id, 4, deg);

                    return (
                      <tr key={ex.id}>
                        <td className="py-2.5 pr-2">
                          <div className="font-extrabold text-slate-900">{ex.code}</div>
                          <div className="text-[11px] text-slate-500">{ex.nameVi}</div>
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={20}
                              max={180}
                              aria-label={`Mốc góc bên lành cho ${ex.code}`}
                              value={deg}
                              onChange={(e) =>
                                void handleManualBaselineChange(ex.id, Number(e.target.value))
                              }
                              className="w-16 px-2 py-1 rounded-lg border border-slate-300 font-bold text-slate-900"
                            />
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                isMeasured
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {isMeasured ? 'Cá nhân' : 'AAOS'}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 font-mono text-[11px] text-slate-700">
                          {c1}° → {c2}° → {c3}° → {c4}°
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <button
                            type="button"
                            onClick={() => void handleResetBaselineToDefault(ex.id)}
                            title="Khôi phục chuẩn AAOS mặc định"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section C: Safe Clinical Reset */}
          <div className="mt-5 pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2 text-xs text-slate-600 max-w-sm">
              <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Đặt lại tiến độ chỉ xóa nhật ký phục hồi (<strong>{sessionCount} buổi</strong>) và
                đưa 6 bài về Cấp 1 — <strong>không ảnh hưởng</strong> bộ Data thu ở tab Thu Data.
              </span>
            </div>
            <button
              type="button"
              onClick={handleResetAllProgress}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-extrabold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Đặt lại tiến độ tập
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
