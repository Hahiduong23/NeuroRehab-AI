/**
 * Visual Pose Reference Guide Card for Volunteers.
 * Displays high-resolution anatomical pose illustrations for each of the 6 exercises,
 * 4 target height buttons (with live quota counters), camera placement tips,
 * and side-by-side Correct vs. Wrong error visual reference when recording TEST wrong samples.
 */

import React from 'react';
import { AlertTriangle, Camera, CheckCircle2, Info, Target } from 'lucide-react';
import {
  EXERCISE_SPECS,
  TEST_CORRECT_QUOTA_BY_LEVEL,
  TEST_WRONG_QUOTA_BY_ERROR,
  TRAIN_REPS_PER_LEVEL,
  WRONG_ERROR_ORDER,
} from '../core/exercises';
import type {
  AmplitudeLevel,
  DatasetSplit,
  ExerciseId,
  SampleLabel,
  WrongErrorType,
} from '../types/dataset';

interface PoseGuideCardProps {
  exerciseId: ExerciseId;
  split: DatasetSplit;
  label: SampleLabel;
  amplitudeLevel: AmplitudeLevel;
  errorType: Exclude<WrongErrorType, 'none'>;
  levelCounts: Record<AmplitudeLevel, number>;
  testLevelCounts: Record<AmplitudeLevel, number>;
  testErrorCounts: Record<Exclude<WrongErrorType, 'none'>, number>;
  onSelectLevel: (level: AmplitudeLevel) => void;
  onSelectErrorType: (err: Exclude<WrongErrorType, 'none'>) => void;
}

export const PoseGuideCard: React.FC<PoseGuideCardProps> = ({
  exerciseId,
  split,
  label,
  amplitudeLevel,
  errorType,
  levelCounts,
  testLevelCounts,
  testErrorCounts,
  onSelectLevel,
  onSelectErrorType,
}) => {
  const spec = EXERCISE_SPECS[exerciseId];
  const activeLevelInfo = spec.levels.find((l) => l.level === amplitudeLevel) ?? spec.levels[0];
  const isWrongMode = split === 'test' && label === 'wrong';
  const isTestCorrect = split === 'test' && label === 'correct';
  const activeWrongGuide = spec.wrongGuides[errorType];

  const displayedImage = isWrongMode ? activeWrongGuide.image : spec.guideImage;
  const activeCountsByLevel = isTestCorrect ? testLevelCounts : levelCounts;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
      {/* Header Banner */}
      <div
        className={`px-5 py-3.5 text-white flex flex-wrap items-center justify-between gap-2 ${
          isWrongMode ? 'bg-rose-900' : 'bg-slate-900'
        }`}
      >
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
            Hướng dẫn tạo dáng cho tình nguyện viên
          </span>
          <h2 className="text-base font-extrabold leading-tight mt-0.5">
            {spec.code} — {spec.nameVi}
          </h2>
        </div>
        <span
          className={`px-3 py-1 rounded-full text-xs font-extrabold ${
            isWrongMode
              ? 'bg-rose-500 text-white'
              : split === 'train'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-sky-500 text-slate-950'
          }`}
        >
          {isWrongMode
            ? 'TEST • MẪU SAI (5 MẪU)'
            : split === 'train'
              ? 'TRAIN • MẪU ĐÚNG'
              : 'TEST • MẪU ĐÚNG (5 MẪU)'}
        </span>
      </div>

      {/* Visual Pose Illustration */}
      <div className="p-4 space-y-4">
        <figure
          className={`rounded-xl overflow-hidden border ${
            isWrongMode ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <img
            src={displayedImage}
            alt={
              isWrongMode
                ? `Minh họa tư thế SAI bài ${spec.nameVi}: ${activeWrongGuide.titleVi}`
                : `Minh họa tư thế tập chuẩn bài ${spec.nameVi}`
            }
            className="w-full max-h-64 object-contain mx-auto bg-[#f8fafc]"
          />
          <figcaption
            className={`px-3.5 py-2 text-xs font-semibold border-t text-center ${
              isWrongMode
                ? 'bg-rose-100/80 border-rose-200 text-rose-950'
                : 'bg-slate-100/80 border-slate-200 text-slate-600'
            }`}
          >
            {isWrongMode
              ? `${spec.code} • ${activeWrongGuide.titleVi} — Cố tình mô phỏng đúng tư thế lỗi trong ảnh (${TEST_WRONG_QUOTA_BY_ERROR[errorType]} lần)`
              : `${spec.nameVi} (${spec.nameEn}) — Khớp theo dõi chính: ${spec.primaryJointLabelVi}`}
          </figcaption>
        </figure>

        {/* Mode-specific Selector: 4 Target Amplitude Levels (for Train/Test Correct) OR 3 Error Types (for Test Wrong) */}
        {!isWrongMode ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
              <span className="font-bold text-slate-800 flex items-center gap-1.5">
                <Target className="w-4 h-4 text-sky-600" aria-hidden="true" />
                {isTestCorrect
                  ? 'Phân bổ 5 rep Test Đúng theo 4 tầm (tự nhảy tầm khi đủ):'
                  : 'Chọn tầm biên độ đang quay (4 tầm khớp 4 Cấp độ):'}
              </span>
              <span className="text-slate-500 font-semibold">
                {isTestCorrect
                  ? 'T1: 1 • T2: 2 • T3: 1 • T4: 1'
                  : `Mục tiêu: ${TRAIN_REPS_PER_LEVEL} lần/tầm`}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {spec.levels.map((lv) => {
                const count = activeCountsByLevel[lv.level] ?? 0;
                const quota = isTestCorrect
                  ? TEST_CORRECT_QUOTA_BY_LEVEL[lv.level]
                  : TRAIN_REPS_PER_LEVEL;
                const done = count >= quota;
                const selected = lv.level === amplitudeLevel;
                return (
                  <button
                    key={lv.level}
                    type="button"
                    onClick={() => onSelectLevel(lv.level)}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      selected
                        ? 'bg-sky-50 border-sky-600 ring-2 ring-sky-200'
                        : done
                          ? 'bg-emerald-50/70 border-emerald-300 hover:bg-emerald-50'
                          : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-900">Tầm {lv.level}</span>
                      <span
                        className={`text-[11px] font-bold px-1.5 py-0.5 rounded-full ${
                          done
                            ? 'bg-emerald-600 text-white'
                            : selected
                              ? 'bg-sky-600 text-white'
                              : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {count}/{quota}
                      </span>
                    </div>
                    <div className="text-sm font-extrabold text-sky-700 mt-1">
                      ~{lv.targetAngleDeg}°
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                Yêu cầu tạo dáng cho {activeLevelInfo.labelVi} (~{activeLevelInfo.targetAngleDeg}°):
              </p>
              <p className="leading-relaxed">{activeLevelInfo.hintVi}</p>
              <p className="leading-relaxed text-emerald-800">{spec.correctCueVi}</p>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
              <span className="font-bold text-rose-900">
                Phân bổ 5 rep Test Sai theo 3 kiểu lỗi (bấm để xem ảnh minh họa từng lỗi):
              </span>
              <span className="text-rose-700 font-semibold">2 + 2 + 1 = 5 rep</span>
            </div>
            <div className="grid grid-cols-1 gap-2">
              {WRONG_ERROR_ORDER.map((errKey, idx) => {
                const info = spec.wrongGuides[errKey];
                const count = testErrorCounts[errKey] ?? 0;
                const quota = TEST_WRONG_QUOTA_BY_ERROR[errKey];
                const done = count >= quota;
                const selected = errorType === errKey;
                return (
                  <button
                    key={errKey}
                    type="button"
                    onClick={() => onSelectErrorType(errKey)}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                      selected
                        ? 'bg-rose-50 border-rose-500 ring-2 ring-rose-200'
                        : done
                          ? 'bg-emerald-50/70 border-emerald-300 hover:bg-emerald-50'
                          : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <img
                      src={info.image}
                      alt={info.titleVi}
                      className="w-14 h-14 rounded-lg object-contain bg-white border border-slate-200 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-rose-950 truncate">
                          {idx + 1}. {info.titleVi}
                        </span>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                            done
                              ? 'bg-emerald-600 text-white'
                              : selected
                                ? 'bg-rose-600 text-white'
                                : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {count}/{quota}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 mt-0.5 leading-snug">{info.cueVi}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Camera Setup & Start Posture */}
        <div className="grid grid-cols-1 gap-2 text-xs text-slate-700 bg-slate-50 rounded-xl p-3.5 border border-slate-200">
          <div className="flex items-start gap-2">
            <Camera className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Góc đặt camera:</strong> {spec.cameraPlacementVi}
            </span>
          </div>
          <div className="flex items-start gap-2">
            <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Tư thế chuẩn bị:</strong> {spec.startPostureVi}
            </span>
          </div>
        </div>

        {spec.safetyWarningVi && (
          <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs font-medium">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{spec.safetyWarningVi}</span>
          </div>
        )}
      </div>
    </div>
  );
};
