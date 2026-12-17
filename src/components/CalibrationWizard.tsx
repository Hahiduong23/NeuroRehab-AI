/**
 * Bilateral Baseline Calibration Wizard ("Đo Bên Lành Trước → Bên Liệt Sau").
 * Establishes a personalized anatomical benchmark for each patient to calculate
 * Limb Symmetry Index (LSI %) and Adaptive Target Threshold (Baseline + 5°).
 */

import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Compass, RotateCcw } from 'lucide-react';
import { CLINICAL_EXERCISES, EXERCISE_LIST } from '../clinical/exercises';
import { updateExerciseBaseline } from '../storage/db';
import type { BaselineCalibration, ExerciseId, PatientProfile } from '../types/rehab';

interface CalibrationWizardProps {
  patient: PatientProfile;
  onUpdated: (patient: PatientProfile) => void;
  onGoToTraining: (exerciseId: ExerciseId) => void;
}

export const CalibrationWizard: React.FC<CalibrationWizardProps> = ({
  patient,
  onUpdated,
  onGoToTraining,
}) => {
  const [selectedId, setSelectedId] = useState<ExerciseId>('UE-01');
  const currentBase = patient.baselines[selectedId];
  const ex = CLINICAL_EXERCISES[selectedId];

  const [unaffectedDeg, setUnaffectedDeg] = useState<number>(currentBase.unaffectedSideDeg);
  const [affectedDeg, setAffectedDeg] = useState<number>(currentBase.affectedSideDeg);
  const [savedNotice, setSavedNotice] = useState<string>('');

  const handleSelectExercise = (id: ExerciseId) => {
    setSelectedId(id);
    const b = patient.baselines[id];
    setUnaffectedDeg(b.unaffectedSideDeg);
    setAffectedDeg(b.affectedSideDeg);
    setSavedNotice('');
  };

  const initialLsi = Math.min(100, Math.round((affectedDeg / Math.max(15, unaffectedDeg)) * 100));
  const recommendedTarget = Math.min(
    Math.min(ex.aaosNormalDeg, unaffectedDeg),
    Math.round(affectedDeg + 5)
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const calibration: BaselineCalibration = {
      exerciseId: selectedId,
      unaffectedSideDeg: unaffectedDeg,
      affectedSideDeg: affectedDeg,
      adaptiveTargetDeg: recommendedTarget,
      calibratedAtISO: new Date().toISOString(),
    };
    const updated = await updateExerciseBaseline(patient.id, calibration);
    onUpdated(updated);
    setSavedNotice(
      `Đã lưu mốc chuẩn hóa cho bài ${ex.code}: Bên lành ${unaffectedDeg}° • Bên liệt ${affectedDeg}° → Mục tiêu buổi tập: ${recommendedTarget}°!`
    );
  };

  return (
    <div className="space-y-6">
      <div className="bg-gradient-to-r from-slate-900 to-sky-950 text-white rounded-2xl p-6 shadow-md">
        <div className="flex items-start gap-4">
          <div className="p-3 rounded-xl bg-sky-500/20 text-sky-300 shrink-0">
            <Compass className="w-7 h-7" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-xl font-bold">
              Hiệu Chuẩn Đối Xứng Cá Nhân: Đo Bên Lành Trước → Bên Liệt Sau
            </h2>
            <p className="text-sky-100/90 text-sm mt-1.5 leading-relaxed max-w-3xl">
              Đặc trưng của đột quỵ là yếu/liệt nửa người (bên yếu hiện tại của hồ sơ:{' '}
              <strong>{patient.affectedSide === 'right' ? 'BÊN PHẢI' : 'BÊN TRÁI'}</strong>). Việc
              lấy biên độ tối đa của <strong>Bên Lành</strong> làm mốc chuẩn giúp triệt tiêu sai số
              tuổi tác và góc đặt camera, đồng thời tự động đặt{' '}
              <strong>Ngưỡng Mục tiêu Thích ứng = Baseline + 5°</strong> để người bệnh tiến bộ an
              toàn.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Exercise List */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 className="text-base font-bold text-slate-900 mb-3">Chọn bài tập cần hiệu chuẩn</h3>
          <div className="space-y-2.5">
            {EXERCISE_LIST.map((item) => {
              const b = patient.baselines[item.id];
              const lsi = Math.min(100, Math.round((b.affectedSideDeg / Math.max(15, b.unaffectedSideDeg)) * 100));
              const active = item.id === selectedId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectExercise(item.id)}
                  className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                    active
                      ? 'bg-sky-50 border-sky-500 ring-2 ring-sky-200'
                      : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-slate-900">
                      {item.code} • {item.nameVi}
                    </span>
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                        lsi >= 85
                          ? 'bg-emerald-100 text-emerald-800'
                          : lsi >= 50
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      LSI {lsi}%
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1 flex items-center justify-between">
                    <span>
                      Bên lành: <strong>{b.unaffectedSideDeg}°</strong> | Bên liệt:{' '}
                      <strong>{b.affectedSideDeg}°</strong>
                    </span>
                    <span className="text-sky-700 font-semibold">Mục tiêu: {b.adaptiveTargetDeg}°</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Calibration Form */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5"
        >
          <div>
            <span className="inline-block text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-sky-100 text-sky-800">
              {ex.clinicalRef}
            </span>
            <h3 className="text-lg font-bold text-slate-900 mt-2">
              Thiết lập Mốc Nền: {ex.nameVi}
            </h3>
            <p className="text-sm text-slate-600 mt-1">{ex.postureVi}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2.5">
              <label
                htmlFor="unaffected-deg"
                className="block text-sm font-bold text-emerald-950"
              >
                Bước 1: Biên độ Bên Lành ({patient.affectedSide === 'right' ? 'Trái' : 'Phải'})
              </label>
              <p className="text-xs text-emerald-800">
                Chuẩn sinh lý AAOS: <strong>{ex.aaosNormalDeg}°</strong>. Ghi nhận góc đỉnh trung
                vị sau 3 lần tập bên lành.
              </p>
              <div className="flex items-center gap-3 pt-1">
                <input
                  id="unaffected-deg"
                  type="range"
                  min={Math.max(15, ex.restAngleDeg)}
                  max={Math.min(180, ex.aaosNormalDeg + 15)}
                  value={unaffectedDeg}
                  onChange={(e) => setUnaffectedDeg(Number(e.target.value))}
                  className="flex-1 accent-emerald-600"
                />
                <span className="text-xl font-extrabold text-emerald-700 w-16 text-right">
                  {unaffectedDeg}°
                </span>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-sky-50/70 border border-sky-200 space-y-2.5">
              <label htmlFor="affected-deg" className="block text-sm font-bold text-sky-950">
                Bước 2: Biên độ Nền Bên Liệt ({patient.affectedSide === 'right' ? 'Phải' : 'Trái'})
              </label>
              <p className="text-xs text-sky-800">
                Ghi nhận góc lớn nhất đạt được <strong>không bị nghiêng lưng / nhún vai</strong> ở
                buổi đánh giá đầu.
              </p>
              <div className="flex items-center gap-3 pt-1">
                <input
                  id="affected-deg"
                  type="range"
                  min={10}
                  max={unaffectedDeg}
                  value={Math.min(affectedDeg, unaffectedDeg)}
                  onChange={(e) => setAffectedDeg(Number(e.target.value))}
                  className="flex-1 accent-sky-600"
                />
                <span className="text-xl font-extrabold text-sky-700 w-16 text-right">
                  {Math.min(affectedDeg, unaffectedDeg)}°
                </span>
              </div>
            </div>
          </div>

          {/* Computed Preview */}
          <div className="grid grid-cols-3 gap-4 pt-1">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-center">
              <div className="text-xs font-semibold text-slate-500 uppercase">Đối xứng ban đầu (LSI)</div>
              <div className="text-2xl font-extrabold text-slate-900 mt-1">{initialLsi}%</div>
            </div>
            <div className="p-4 rounded-xl bg-sky-50 border border-sky-200 text-center">
              <div className="text-xs font-semibold text-sky-700 uppercase">Mục tiêu buổi tập (+5°)</div>
              <div className="text-2xl font-extrabold text-sky-700 mt-1">{recommendedTarget}°</div>
            </div>
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-center">
              <div className="text-xs font-semibold text-amber-800 uppercase">Ngưỡng nghiêng lưng</div>
              <div className="text-2xl font-extrabold text-amber-700 mt-1">
                ≤ {ex.thresholds.maxTrunkTiltDeg}°
              </div>
            </div>
          </div>

          {savedNotice && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-sm font-medium"
            >
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>{savedNotice}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                setUnaffectedDeg(ex.aaosNormalDeg);
                setAffectedDeg(Math.round(ex.aaosNormalDeg * 0.45));
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-semibold text-sm hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              Đặt lại mặc định
            </button>

            <div className="flex gap-3">
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-slate-900 text-white font-bold text-sm hover:bg-slate-800 cursor-pointer"
              >
                Lưu Mốc Chuẩn Hóa
              </button>
              <button
                type="button"
                onClick={() => onGoToTraining(selectedId)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 text-white font-bold text-sm hover:bg-sky-700 cursor-pointer"
              >
                Vào Tập Bài Này
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
