/**
 * Equal-Width Step Card for the 5-Exercise Ca Tập Progress Grid.
 * Displays clear 3-state visual hierarchy:
 * - Selected (steel-blue border + soft glow)
 * - Completed (tinted emerald surface + ✓ step badge)
 * - Pending (clean matte neutral)
 */

import React from 'react';
import { Check } from 'lucide-react';

export interface StepCardProps {
  stepNumber: number;
  code: string;
  shortName: string;
  subMeta: string;
  isSelected: boolean;
  isCompleted: boolean;
  badgeText?: string;
  badgeTone?: 'remedial' | 'supplementary';
  onClick: () => void;
}

export const StepCard: React.FC<StepCardProps> = ({
  stepNumber,
  code,
  shortName,
  subMeta,
  isSelected,
  isCompleted,
  badgeText,
  badgeTone = 'remedial',
  onClick,
}) => {
  const cardSurfaceClass = isSelected
    ? isCompleted
      ? 'bg-gradient-to-b from-[#132920] to-[#101E28] border-[#6495F5] shadow-[0_6px_20px_-6px_rgba(59,130,246,0.32)]'
      : 'bg-gradient-to-b from-[#1A253B] to-[#131A29] border-[#6495F5] shadow-[0_6px_20px_-6px_rgba(59,130,246,0.34)]'
    : isCompleted
      ? 'bg-[#0F2119] border-[#1F4A36] hover:border-[#2E6B4F]'
      : 'bg-[#12151C] border-[#232834] hover:border-[#363E52] hover:bg-[#151923]';

  const stepCircleClass = isCompleted
    ? 'bg-[#173D2C] border border-[#2C7252] text-[#34D399]'
    : isSelected
      ? 'bg-[#22365C] border border-[#6495F5]/70 text-[#A6C8FF]'
      : 'bg-[#1A1E28] border border-[#2B3140] text-[#8B93A4]';

  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={isSelected ? 'step' : undefined}
      className={`group relative w-full rounded-xl border p-2.5 text-left transition-all cursor-pointer select-none ${cardSurfaceClass}`}
    >
      {/* Top Row: Step Circle + Code + Corner Badge */}
      <div className="flex items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <span
            className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[11px] font-bold shrink-0 ${stepCircleClass}`}
          >
            {isCompleted ? (
              <Check aria-hidden="true" className="w-3 h-3 stroke-[2.75]" />
            ) : (
              stepNumber
            )}
          </span>
          <span
            className={`text-xs font-bold tracking-tight ${
              isSelected
                ? 'text-[#A6C8FF]'
                : isCompleted
                  ? 'text-[#6EE7B7]'
                  : 'text-[#D8DEE9]'
            }`}
          >
            {code}
          </span>
        </span>

        {!isCompleted && badgeText ? (
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold leading-none shrink-0 ${
              badgeTone === 'remedial'
                ? 'bg-[#351621] text-[#FDA4AF] border border-[#612336]'
                : 'bg-[#2E2212] text-[#FCD34D] border border-[#5B411B]'
            }`}
          >
            {badgeText}
          </span>
        ) : isSelected ? (
          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold leading-none bg-[#213354] text-[#9EC3FF] shrink-0">
            {isCompleted ? 'Xem lại' : 'Đang chọn'}
          </span>
        ) : isCompleted ? (
          <span className="text-[10px] font-semibold text-[#34D399]/85 shrink-0">
            Đã xong
          </span>
        ) : null}
      </div>

      {/* Exercise Short Name */}
      <div
        className={`mt-1.5 text-[13px] font-semibold truncate ${
          isSelected
            ? 'text-white'
            : isCompleted
              ? 'text-[#D1FAE5]'
              : 'text-[#E5E9F2] group-hover:text-white'
        }`}
      >
        {shortName}
      </div>

      {/* Level & Rep Target Meta */}
      <div className="mt-0.5 text-[11px] text-[#838C9E] truncate">{subMeta}</div>
    </button>
  );
};
