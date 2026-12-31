/**
 * Precision Obsidian Segmented Control (2–4 options, single-click selection).
 * Accessible radiogroup with roving tabindex and Left/Right/Up/Down arrow support.
 */

import React, { useRef } from 'react';

export type SegmentedTone = 'blue' | 'emerald' | 'rose' | 'violet';

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
  tone?: SegmentedTone;
  title?: string;
}

interface SegmentedControlProps<T extends string | number> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}

const TONE_ACTIVE_CLASSES: Record<SegmentedTone, string> = {
  blue: 'obs-segmented-active',
  emerald:
    'bg-[#122B20] border border-[#255C43] text-[#6EE7B7] shadow-[0_2px_10px_rgba(16,185,129,0.14)]',
  rose:
    'bg-[#31151E] border border-[#6E273B] text-[#FDA4AF] shadow-[0_2px_10px_rgba(244,63,94,0.14)]',
  violet:
    'bg-[#221A36] border border-[#5B4399] text-[#DDD6FE] shadow-[0_2px_10px_rgba(139,92,246,0.16)]',
};

export function SegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
  ariaLabelledBy,
  size = 'md',
  fullWidth = false,
  className = '',
}: SegmentedControlProps<T>): React.ReactElement {
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (options.length === 0) return;
    let nextIdx: number | null = null;

    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      nextIdx = (idx + 1) % options.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      nextIdx = (idx - 1 + options.length) % options.length;
    } else if (e.key === 'Home') {
      e.preventDefault();
      nextIdx = 0;
    } else if (e.key === 'End') {
      e.preventDefault();
      nextIdx = options.length - 1;
    }

    if (nextIdx !== null) {
      onChange(options[nextIdx].value);
      btnRefs.current[nextIdx]?.focus();
    }
  };

  const containerHeight = size === 'sm' ? 'h-8 p-0.5' : 'h-9 p-1';
  const pillText = size === 'sm' ? 'px-2.5 text-xs' : 'px-3 text-[13px]';

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      className={`obs-segmented rounded-xl ${containerHeight} ${
        fullWidth ? 'grid w-full' : 'inline-flex items-center'
      } gap-1 select-none ${className}`}
      style={
        fullWidth
          ? { gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))` }
          : undefined
      }
    >
      {options.map((opt, idx) => {
        const active = opt.value === value;
        const tone = opt.tone ?? 'blue';
        return (
          <button
            key={String(opt.value)}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            title={opt.title}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`h-full inline-flex items-center justify-center rounded-[9px] ${pillText} font-medium whitespace-nowrap transition-all cursor-pointer ${
              active
                ? `${TONE_ACTIVE_CLASSES[tone]} font-semibold`
                : 'border border-transparent text-[#949CAE] hover:text-[#EEF1F6] hover:bg-white/[0.03]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
