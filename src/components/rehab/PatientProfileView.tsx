/**
 * Streamlined Patient Profile & On-Demand Healthy-Side Calibration (v3.2 Obsidian Dark).
 * Exactly 2 core blocks + collapsed Danger Zone:
 * 1. Patient info + affected side
 * 2. 6-exercise 100% Baseline table with inline "Đo bên lành" button opening a native <dialog> Webcam calibrator
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  RotateCcw,
  Save,
  Square,
  Trash2,
  X,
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
import { SegmentedControl } from '../ui/SegmentedControl';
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
  const [notice, setNotice] = useState('');

  // On-demand Webcam Modal for measuring healthy side (opens only when user clicks "Đo bên lành")
  const [modalExerciseId, setModalExerciseId] = useState<ExerciseId | null>(null);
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

  const dialogRef = useRef<HTMLDialogElement | null>(null);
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
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (modalExerciseId && !dlg.open) {
      setRecordedPeaks([]);
      setCalError('');
      peaksRef.current = [];
      dlg.showModal();
    } else if (!modalExerciseId && dlg.open) {
      stopCalCamera();
      dlg.close();
    }
  }, [modalExerciseId, stopCalCamera]);

  useEffect(() => {
    return () => {
      stopCalCamera();
      poseEngineRef.current?.dispose();
    };
  }, [stopCalCamera]);

  const closeModal = () => {
    stopCalCamera();
    setModalExerciseId(null);
  };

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
    setNotice('Đã lưu hồ sơ người tập.');
    window.setTimeout(() => setNotice(''), 3000);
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

  const startHealthyCalibration = async (targetEx: ExerciseId) => {
    setCalError('');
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
                voiceRef.current.speak('Khóa mốc xong. Thực hiện 3 lượt tối đa chậm rãi bằng bên lành.', 'urgent');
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
                voiceRef.current.speak(
                  `Hoàn tất đo bên lành, mốc 100 phần trăm là ${avgPeak} độ`,
                  'urgent'
                );
                setNotice(`Đã cập nhật mốc 100% của ${targetEx} = ${avgPeak}° (${nextPeaks.join('°, ')}°).`);
                window.setTimeout(() => setNotice(''), 5000);
                stopCalCamera();
                setModalExerciseId(null);
                return;
              } else {
                voiceRef.current.speak(`Đã ghi lượt ${nextPeaks.length}, đạt ${pk} độ`, 'urgent');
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
      `Xóa toàn bộ ${sessionCount} buổi tập phục hồi & đưa 6 bài về Ca 1, Cấp 1?\n(Bộ dữ liệu mẫu huấn luyện vẫn được giữ nguyên 100%.)`
    );
    if (!confirmed) return;
    await resetAllRehabProgress();
    await onProgressReset();
    setNotice('Đã đặt lại tiến độ phục hồi về Ca 1 · Cấp 1.');
    window.setTimeout(() => setNotice(''), 4000);
  };

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      <div>
        <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#F5F7FB]">
          Hồ Sơ Người Tập
        </h2>
        <p className="text-xs text-[#8B93A4] mt-0.5">
          Thiết lập bên cần phục hồi và mốc góc 100% theo thể trạng (mặc định chuẩn y khoa AAOS).
        </p>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl bg-[#10251C] border border-[#22513C] px-3.5 py-2.5 text-xs font-semibold text-[#6EE7B7] flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Block 1: Patient Basic Info & Affected Side (Unified 36px Grid) */}
      <section className="obs-card rounded-2xl p-5">
        <form
          onSubmit={handleSaveBasicProfile}
          className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-start"
        >
          <div className="sm:col-span-4">
            <label
              htmlFor="patient-name"
              className="block text-[11px] font-medium text-[#8B93A4] mb-1.5"
            >
              Họ và tên
            </label>
            <input
              id="patient-name"
              type="text"
              autoComplete="name"
              value={patientName}
              onChange={(e) => setPatientName(e.target.value)}
              className="h-9 w-full obs-input px-3 rounded-xl text-[13px] font-medium"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="patient-code"
              className="block text-[11px] font-medium text-[#8B93A4] mb-1.5"
            >
              Mã hồ sơ
            </label>
            <input
              id="patient-code"
              type="text"
              value={patientCode}
              onChange={(e) => setPatientCode(e.target.value)}
              className="h-9 w-full obs-input px-3 rounded-xl text-[13px] font-mono font-semibold uppercase"
            />
          </div>

          <div className="sm:col-span-4">
            <span
              id="affected-side-label"
              className="block text-[11px] font-medium text-[#8B93A4] mb-1.5"
            >
              Bên cần phục hồi
            </span>
            <SegmentedControl
              ariaLabelledBy="affected-side-label"
              fullWidth
              value={affectedSide}
              onChange={(next) => setAffectedSide(next)}
              options={[
                { value: 'right', label: 'Bên phải' },
                { value: 'left', label: 'Bên trái' },
              ]}
            />
            <p className="mt-1.5 text-[11px] text-[#7F889B]">
              Bên lành dùng để đo mốc:{' '}
              <strong className="font-semibold text-[#9EC3FF]">
                {affectedSide === 'right' ? 'Trái' : 'Phải'}
              </strong>
            </p>
          </div>

          <div className="sm:col-span-2">
            <span
              aria-hidden="true"
              className="hidden sm:block text-[11px] font-medium opacity-0 mb-1.5 select-none"
            >
              Lưu
            </span>
            <button
              type="submit"
              className="h-9 w-full inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl obs-btn-primary text-[13px] font-bold cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              Lưu hồ sơ
            </button>
          </div>
        </form>
      </section>

      {/* Block 2: 6-Exercise 100% Baseline Table with per-row "Đo bên lành" modal trigger */}
      <section className="obs-card rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1F232D] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#F3F5F8]">
              Mốc 100% Cá Nhân (6 động tác)
            </h3>
            <p className="text-[11px] text-[#788092] mt-0.5">
              Rê chuột vào con số góc để xem 4 cấp C1→C4; bấm <strong>Đo bên lành</strong> để đo trực tiếp 3 lượt bằng Webcam.
            </p>
          </div>
          <span className="text-[11px] text-[#8BB8FF] font-semibold">
            Đo bằng: Bên {healthySide === 'left' ? 'Trái' : 'Phải'} (bên lành)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#13151B] border-b border-[#1F232D] text-[#7C8496] text-[11px]">
                <th className="py-2.5 pl-5 pr-3">Động tác</th>
                <th className="py-2.5 px-3">Mốc 100% (°)</th>
                <th className="py-2.5 px-3">Nguồn</th>
                <th className="py-2.5 pl-3 pr-5 text-right">Hiệu chuẩn</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D202A]">
              {EXERCISE_LIST.map((ex) => {
                const deg = profile.healthyBaselineDeg[ex.id];
                const isMeasured = profile.baselineSource[ex.id] === 'webcam_healthy';
                const c1 = computeLevelTargetDeg(ex.id, 1, deg);
                const c2 = computeLevelTargetDeg(ex.id, 2, deg);
                const c3 = computeLevelTargetDeg(ex.id, 3, deg);
                const c4 = computeLevelTargetDeg(ex.id, 4, deg);

                return (
                  <tr key={ex.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 pl-5 pr-3">
                      <span className="font-bold text-[#F1F4F9]">{ex.code}</span>{' '}
                      <span className="text-[#9BA3B5]">· {ex.nameVi}</span>
                    </td>
                    <td className="py-3 px-3" title={`Mục tiêu 4 cấp: C1 ${c1}° → C2 ${c2}° → C3 ${c3}° → C4 ${c4}°`}>
                      <input
                        type="number"
                        min={20}
                        max={180}
                        aria-label={`Mốc 100% cho ${ex.code}`}
                        value={deg}
                        onChange={(e) =>
                          void handleManualBaselineChange(ex.id, Number(e.target.value))
                        }
                        className="w-16 obs-input px-2 py-1 rounded-lg font-mono font-bold text-white"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          isMeasured
                            ? 'bg-[#122B20] text-[#6EE7B7] border border-[#22523D]'
                            : 'bg-[#1B1F2A] text-[#9BA3B5] border border-[#2C3242]'
                        }`}
                      >
                        {isMeasured ? 'Bên lành' : 'Chuẩn AAOS'}
                      </span>
                    </td>
                    <td className="py-3 pl-3 pr-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setModalExerciseId(ex.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#172033] hover:bg-[#1F2D49] border border-[#2C4678] text-[#8BB8FF] font-bold cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          Đo bên lành
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleResetBaselineToDefault(ex.id)}
                          title="Khôi phục chuẩn AAOS"
                          className="p-1.5 rounded-lg text-[#788092] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Collapsible Data Management / Reset Progress */}
      <details className="obs-card-subtle rounded-2xl overflow-hidden group">
        <summary className="list-none px-5 py-3 flex items-center justify-between cursor-pointer text-xs font-semibold text-[#9BA3B5] hover:text-[#E5E9F0]">
          <span className="inline-flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-[#8B93A4]" />
            Quản lý dữ liệu tập · Đặt lại tiến độ
          </span>
          <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
        </summary>
        <div className="px-5 pb-4 pt-2 border-t border-[#1F232D] flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[#8B93A4]">
            Xóa <strong className="text-white">{sessionCount} buổi tập</strong> &amp; đưa 6 bài về
            Ca 1 · Cấp 1 để bắt đầu chu kỳ mới. Dữ liệu mẫu huấn luyện vẫn được giữ nguyên 100%.
          </p>
          <button
            type="button"
            onClick={() => void handleResetAllProgress()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2E131B] hover:bg-[#3F1925] border border-[#6E273B] text-[#FDA4AF] text-xs font-bold cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Đặt lại tiến độ
          </button>
        </div>
      </details>

      {/* On-Demand Native <dialog> Modal for Live 3-Rep Healthy-Side Webcam Calibration */}
      <dialog
        ref={dialogRef}
        onCancel={(e) => {
          e.preventDefault();
          closeModal();
        }}
        className="m-auto w-[min(94vw,46rem)] rounded-2xl p-0 border border-[#2A303E] bg-[#13161D] text-[#EEF1F6] shadow-2xl backdrop:bg-black/80 overscroll-contain"
      >
        {modalExerciseId && (
          <div className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white">
                  Đo mốc bên lành · {modalExerciseId} ({EXERCISE_SPECS[modalExerciseId].nameVi})
                </h3>
                <p className="text-xs text-[#8B93A4] mt-0.5">
                  Thực hiện 3 lượt thoải mái bằng{' '}
                  <strong className="text-[#8BB8FF]">
                    Bên {healthySide === 'left' ? 'Trái' : 'Phải'} (bên lành)
                  </strong>{' '}
                  để lấy mốc 100% cá nhân.
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Đóng cửa sổ đo"
                className="p-1.5 rounded-lg text-[#8B93A4] hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {calError && (
              <div className="rounded-xl bg-[#2E131B] border border-[#6E273B] px-3 py-2 text-xs text-[#FECDD3]">
                {calError}
              </div>
            )}

            <div className="relative">
              <video ref={videoRef} playsInline muted className="hidden" />
              <RehabCanvas
                videoRef={videoRef}
                poseFrame={poseFrame}
                exerciseId={modalExerciseId}
                side={healthySide}
                level={4}
                isWeeklyAssessment={false}
                targetAngleDeg={profile.healthyBaselineDeg[modalExerciseId]}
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

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs text-[#9BA3B5]">
                Đã ghi ({recordedPeaks.length}/{TARGET_BASELINE_REPS}):{' '}
                <strong className="font-mono text-white">
                  {recordedPeaks.length ? recordedPeaks.map((d) => `${d}°`).join(' · ') : 'Chưa có'}
                </strong>
              </span>

              <div className="flex items-center gap-2">
                {stage === 'STOPPED' ? (
                  <button
                    type="button"
                    onClick={() => void startHealthyCalibration(modalExerciseId)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl obs-btn-primary text-xs font-extrabold cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    Bật Webcam Đo 3 Lượt
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopCalCamera}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#341620] border border-[#722A3F] text-[#FDA4AF] text-xs font-extrabold cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Dừng Camera
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
};
