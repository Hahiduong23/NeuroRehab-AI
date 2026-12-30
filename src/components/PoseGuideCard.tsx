/**
 * Visual Pose Reference Guide Card for Volunteers (Obsidian Dark Theme).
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
    <div className="obs-card rounded-2xl overflow-hidden">
      <div
        className={`px-4 py-3.5 border-b flex flex-wrap items-center justify-between gap-2 ${
          isWrongMode
            ? 'bg-[#29131B] border-[#5E2335]'
            : 'bg-[#12151C] border-[#1F232D]'
        }`}
      >
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#8BB8FF]">
            Hướng dẫn tạo dáng cho tình nguyện viên
          </span>
          <h2 className="text-sm font-bold text-white leading-tight mt-0.5">
            {spec.code} — {spec.nameVi}
          </h2>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${
            isWrongMode
              ? 'bg-[#3C1723] text-[#FDA4AF] border border-[#722A3F]'
              : split === 'train'
                ? 'bg-[#122B20] text-[#6EE7B7] border border-[#22523D]'
                : 'bg-[#172033] text-[#8BB8FF] border border-[#2C4678]'
          }`}
        >
          {isWrongMode
            ? 'TEST • MẪU SAI (5)'
            : split === 'train'
              ? 'TRAIN • MẪU ĐÚNG'
              : 'TEST • MẪU ĐÚNG (5)'}
        </span>
      </div>

      <div className="p-4 space-y-4">
        <figure
          className={`rounded-xl overflow-hidden border ${
            isWrongMode ? 'border-[#5E2335]' : 'border-[#252A36]'
          }`}
        >
          <img
            src={displayedImage}
            alt={
              isWrongMode
                ? `Minh họa tư thế SAI bài ${spec.nameVi}: ${activeWrongGuide.titleVi}`
                : `Minh họa tư thế tập chuẩn bài ${spec.nameVi}`
            }
            className="w-full max-h-60 object-contain mx-auto bg-[#F8FAFC]"
          />
          <figcaption
            className={`px-3.5 py-2 text-xs font-semibold border-t text-center ${
              isWrongMode
                ? 'bg-[#29131B] border-[#5E2335] text-[#FECDD3]'
                : 'bg-[#111318] border-[#1F232D] text-[#A2AAB9]'
            }`}
          >
            {isWrongMode
              ? `${spec.code} • ${activeWrongGuide.titleVi} (${TEST_WRONG_QUOTA_BY_ERROR[errorType]} lần)`
              : `${spec.nameVi} (${spec.nameEn}) — ${spec.primaryJointLabelVi}`}
          </figcaption>
        </figure>

        {!isWrongMode ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
              <span className="font-bold text-[#E5E9F0] flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-[#7CA8FA]" aria-hidden="true" />
                {isTestCorrect ? 'Phân bổ 5 rep Test Đúng:' : 'Chọn tầm biên độ đang quay:'}
              </span>
              <span className="text-[#7C8496] font-semibold">
                {isTestCorrect ? 'T1:1 • T2:2 • T3:1 • T4:1' : `${TRAIN_REPS_PER_LEVEL} lần/tầm`}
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
                        ? 'obs-nav-active'
                        : done
                          ? 'bg-[#10251C] border-[#22513C] text-[#6EE7B7]'
                          : 'bg-[#14171E] border-[#242936] text-[#A2AAB9] hover:border-[#363E52]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">Tầm {lv.level}</span>
                      <span
                        className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full ${
                          done
                            ? 'bg-[#143526] text-[#6EE7B7]'
                            : selected
                              ? 'bg-[#7CA8FA] text-[#08101E]'
                              : 'bg-white/10 text-[#B8C0D0]'
                        }`}
                      >
                        {count}/{quota}
                      </span>
                    </div>
                    <div className="text-sm font-extrabold text-[#8BB8FF] mt-1">
                      ~{lv.targetAngleDeg}°
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="p-3 rounded-xl bg-[#10221A] border border-[#1E4433] text-xs text-[#D1FAE5] space-y-1">
              <p className="font-bold flex items-center gap-1.5 text-[#6EE7B7]">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                Yêu cầu {activeLevelInfo.labelVi} (~{activeLevelInfo.targetAngleDeg}°):
              </p>
              <p className="leading-relaxed">{activeLevelInfo.hintVi}</p>
              <p className="leading-relaxed text-[#A7F3D0]/85">{spec.correctCueVi}</p>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
              <span className="font-bold text-[#FDA4AF]">
                Phân bổ 5 rep Test Sai theo 3 kiểu lỗi:
              </span>
              <span className="text-[#9BA3B5] font-mono">2 + 2 + 1 = 5 rep</span>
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
                        ? 'bg-[#2E131B] border-[#7E2D45]'
                        : done
                          ? 'bg-[#10251C] border-[#22513C]'
                          : 'bg-[#14171E] border-[#242936] hover:border-[#3A4154]'
                    }`}
                  >
                    <img
                      src={info.image}
                      alt={info.titleVi}
                      className="w-12 h-12 rounded-lg object-contain bg-white border border-[#2B303E] shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white truncate">
                          {idx + 1}. {info.titleVi}
                        </span>
                        <span
                          className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full shrink-0 ${
                            done
                              ? 'bg-[#143526] text-[#6EE7B7]'
                              : selected
                                ? 'bg-[#FB7185] text-[#1A060B]'
                                : 'bg-white/10 text-[#C7CDD9]'
                          }`}
                        >
                          {count}/{quota}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#A2AAB9] mt-0.5 leading-snug">{info.cueVi}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 text-xs text-[#A8B0C0] bg-[#111318] rounded-xl p-3 border border-[#1F232D]">
          <div className="flex items-start gap-2">
            <Camera className="w-4 h-4 text-[#7CA8FA] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong className="text-[#E5E9F0]">Góc đặt camera:</strong> {spec.cameraPlacementVi}
            </span>
          </div>
          <div className="flex items-start gap-2">
            <Info className="w-4 h-4 text-[#C4B5FD] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong className="text-[#E5E9F0]">Tư thế chuẩn bị:</strong> {spec.startPostureVi}
            </span>
          </div>
        </div>

        {spec.safetyWarningVi && (
          <div className="flex items-start gap-2 p-3 rounded-xl bg-[#221A10] border border-[#4D3819] text-[#FDE68A] text-xs font-medium">
            <AlertTriangle className="w-4 h-4 text-[#FBBF24] shrink-0 mt-0.5" aria-hidden="true" />
            <span>{spec.safetyWarningVi}</span>
          </div>
        )}
      </div>
    </div>
  );
};
