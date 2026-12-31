/**
 * Precision Obsidian Custom Dropdown.
 * - Desktop / Tablet: Custom flat matte Obsidian popover listbox with colored category dots,
 *   section headers, ✓ checkmark on active option, and full keyboard navigation (↑↓, Home, End, Enter, Esc).
 * - Mobile Touch (<640px coarse pointer): Flat Obsidian-styled native <select> so iOS/Android
 *   users still get their ergonomic native bottom-sheet picker without glossy desktop chrome.
 */

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface DropdownOption<T extends string | number> {
  value: T;
  label: string;
  shortLabel?: string;
  description?: string;
  dotColor?: string;
  group?: string;
  badge?: string;
}

interface CustomDropdownProps<T extends string | number> {
  options: ReadonlyArray<DropdownOption<T>>;
  value: T;
  onChange: (next: T) => void;
  id?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  prefixLabel?: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  align?: 'left' | 'right';
  menuWidthClass?: string;
  className?: string;
}

export function CustomDropdown<T extends string | number>({
  options,
  value,
  onChange,
  id,
  ariaLabel,
  ariaLabelledBy,
  prefixLabel,
  size = 'md',
  fullWidth = false,
  align = 'left',
  menuWidthClass = 'min-w-[15rem]',
  className = '',
}: CustomDropdownProps<T>): React.ReactElement {
  const autoId = useId();
  const triggerId = id ?? `obs-dd-${autoId}`;
  const listboxId = `obs-lb-${autoId}`;

  const [open, setOpen] = useState(false);
  const [isMobileCoarse, setIsMobileCoarse] = useState(false);
  const selectedIndex = useMemo(
    () => Math.max(0, options.findIndex((o) => o.value === value)),
    [options, value]
  );
  const [activeIndex, setActiveIndex] = useState<number>(selectedIndex);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(pointer: coarse) and (max-width: 639px)');
    const sync = () => setIsMobileCoarse(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    setActiveIndex(selectedIndex);
  }, [selectedIndex]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const selectedOption = options[selectedIndex] ?? options[0];
  const heightClass = size === 'sm' ? 'h-8 text-xs px-2.5' : 'h-9 text-[13px] px-3';

  // Group options preserving order for both mobile <optgroup> and desktop section headers
  const groupedSections = useMemo(() => {
    const sections: Array<{ group: string | null; items: Array<{ opt: DropdownOption<T>; idx: number }> }> = [];
    options.forEach((opt, idx) => {
      const grp = opt.group ?? null;
      const last = sections[sections.length - 1];
      if (last && last.group === grp) {
        last.items.push({ opt, idx });
      } else {
        sections.push({ group: grp, items: [{ opt, idx }] });
      }
    });
    return sections;
  }, [options]);

  const commitValue = (opt: DropdownOption<T>) => {
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setActiveIndex(selectedIndex);
        setOpen(true);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % Math.max(1, options.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + options.length) % Math.max(1, options.length));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveIndex(Math.max(0, options.length - 1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const target = options[activeIndex];
      if (target) commitValue(target);
    }
  };

  // Mobile coarse pointer fallback: native picker sheet with flat Obsidian trigger surface
  if (isMobileCoarse) {
    return (
      <div className={`relative ${fullWidth ? 'w-full' : 'inline-flex'} ${className}`}>
        <select
          id={triggerId}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          value={String(value)}
          onChange={(e) => {
            const matched = options.find((o) => String(o.value) === e.target.value);
            if (matched) onChange(matched.value);
          }}
          className={`obs-control appearance-none rounded-xl ${heightClass} pr-8 font-medium cursor-pointer ${
            fullWidth ? 'w-full' : ''
          }`}
        >
          {groupedSections.map((sec, sIdx) =>
            sec.group ? (
              <optgroup key={`${sec.group}-${sIdx}`} label={sec.group}>
                {sec.items.map(({ opt }) => (
                  <option key={String(opt.value)} value={String(opt.value)}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
            ) : (
              sec.items.map(({ opt }) => (
                <option key={String(opt.value)} value={String(opt.value)}>
                  {opt.label}
                </option>
              ))
            )
          )}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#8B93A4]"
        />
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      onKeyDown={handleKeyDown}
      className={`relative ${fullWidth ? 'w-full' : 'inline-block'} ${className}`}
    >
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        onClick={() => {
          if (!open) setActiveIndex(selectedIndex);
          setOpen((v) => !v);
        }}
        className={`obs-control ${open ? 'obs-control-open' : ''} rounded-xl ${heightClass} ${
          fullWidth ? 'w-full' : ''
        } inline-flex items-center justify-between gap-2 text-left cursor-pointer select-none`}
      >
        <span className="inline-flex items-center gap-2 min-w-0 truncate">
          {prefixLabel && (
            <span className="text-[11px] font-medium text-[#7F889B] shrink-0">
              {prefixLabel}:
            </span>
          )}
          {selectedOption?.dotColor && (
            <span
              aria-hidden="true"
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: selectedOption.dotColor }}
            />
          )}
          <span className="font-medium text-[#EEF1F6] truncate">
            {selectedOption?.shortLabel ?? selectedOption?.label ?? ''}
          </span>
          {selectedOption?.badge && (
            <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-md bg-[#1C2333] text-[#9EC3FF] shrink-0">
              {selectedOption.badge}
            </span>
          )}
        </span>

        <ChevronDown
          aria-hidden="true"
          className={`w-3.5 h-3.5 text-[#8B93A4] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-[#9EC3FF]' : ''
          }`}
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-labelledby={ariaLabelledBy ?? triggerId}
          className={`obs-popover-menu absolute z-50 mt-1.5 max-h-96 overflow-y-auto rounded-xl p-1.5 ${
            fullWidth ? 'w-full' : menuWidthClass
          } ${align === 'right' ? 'right-0' : 'left-0'}`}
        >
          {groupedSections.map((sec, sIdx) => (
            <div key={`${sec.group ?? 'default'}-${sIdx}`} className={sIdx > 0 ? 'mt-1 pt-1 border-t border-[#222838]' : ''}>
              {sec.group && (
                <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#6F788C]">
                  {sec.group}
                </div>
              )}
              {sec.items.map(({ opt, idx }) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === activeIndex;
                return (
                  <button
                    key={String(opt.value)}
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => commitValue(opt)}
                    className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#1D283E] text-[#A6C8FF] font-semibold'
                        : isHighlighted
                          ? 'bg-white/[0.05] text-white'
                          : 'text-[#C8CFDC] hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {opt.dotColor && (
                        <span
                          aria-hidden="true"
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: opt.dotColor }}
                        />
                      )}
                      <span className="truncate">{opt.label}</span>
                    </span>

                    <span className="flex items-center gap-1.5 shrink-0">
                      {opt.badge && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#1A202E] text-[#8B93A4]">
                          {opt.badge}
                        </span>
                      )}
                      {isSelected && (
                        <Check aria-hidden="true" className="w-3.5 h-3.5 text-[#7CA8FA]" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
