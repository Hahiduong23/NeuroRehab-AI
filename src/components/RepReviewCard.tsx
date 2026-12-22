/**
 * Post-Rep Visual Quality Review Card.
 * Displays the 32-point angle-vs-time curve of the just-segmented rep alongside
 * quick Keep (Enter) / Discard (Backspace) controls to guarantee clean labels.
 */

import React, { useEffect } from 'react';
import { AlertCircle, Check, Trash2 } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SegmentedRepCandidate } from '../core/repSegmenter';

interface RepReviewCardProps {
  candidate: SegmentedRepCandidate;
  targetAngleDeg: number;
  isWrongMode: boolean;
  onKeep: () => void;
  onDiscard: () => void;
}

export const RepReviewCard: React.FC<RepReviewCardProps> = ({
  candidate,
  targetAngleDeg,
  isWrongMode,
  onKeep,
  onDiscard,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Enter' && candidate.passedQuality) {
        e.preventDefault();
        onKeep();
      } else if (e.key === 'Backspace' || e.key === 'Escape') {
        e.preventDefault();
        onDiscard();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [candidate.passedQuality, onKeep, onDiscard]);

  const data = candidate.angleCurve32.map((ang, idx) => ({
    frame: idx + 1,
    angle: ang,
  }));

  return (
    <div
      role="region"
      aria-label="Kiểm tra lượt tập vừa cắt"
      className={`rounded-2xl border-2 p-4 shadow-md space-y-3 ${
        candidate.passedQuality
          ? 'bg-white border-sky-500'
          : 'bg-rose-50 border-rose-400'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span
            className={`text-[11px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full ${
              candidate.passedQuality
                ? 'bg-sky-100 text-sky-800'
                : 'bg-rose-200 text-rose-900'
            }`}
          >
            {candidate.passedQuality
              ? 'Vừa cắt xong 1 Rep — Kiểm tra nhanh trước khi lưu'
              : 'Lượt tập không đạt tiêu chuẩn chất lượng tự động'}
          </span>
        </div>
        <div className="text-xs font-mono text-slate-500">
          {candidate.summary.rawFrameCount} frames → 32×16 • {candidate.fpsEstimate} FPS
        </div>
      </div>

      {!candidate.passedQuality && candidate.rejectReasonVi && (
        <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-100 text-rose-900 text-xs font-semibold">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{candidate.rejectReasonVi}</span>
        </div>
      )}

      {/* Angle Curve Preview */}
      <div className="h-36 w-full bg-slate-50 rounded-xl p-2 border border-slate-200">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 6, right: 12, left: -18, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="frame" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} unit="°" />
            <Tooltip formatter={(v) => [`${v}°`, 'Góc khớp']} />
            {!isWrongMode && (
              <ReferenceLine
                y={targetAngleDeg}
                stroke="#10b981"
                strokeDasharray="4 4"
                label={{ value: `Tầm ~${targetAngleDeg}°`, fill: '#059669', fontSize: 10 }}
              />
            )}
            <Line
              type="monotone"
              dataKey="angle"
              stroke={isWrongMode ? '#e11d48' : '#0284c7'}
              strokeWidth={2.5}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Quick Numeric Summary */}
      <div className="grid grid-cols-4 gap-2 text-center text-xs">
        <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-[10px] text-slate-500 font-semibold">GÓC ĐỈNH</div>
          <div className="text-sm font-extrabold text-sky-700">{candidate.summary.peakAngleDeg}°</div>
        </div>
        <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-[10px] text-slate-500 font-semibold">THỜI LƯỢNG</div>
          <div className="text-sm font-extrabold text-slate-900">{candidate.summary.durationSec}s</div>
        </div>
        <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-[10px] text-slate-500 font-semibold">GIỮ ĐỈNH</div>
          <div className="text-sm font-extrabold text-emerald-700">{candidate.summary.holdDurationSec}s</div>
        </div>
        <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-[10px] text-slate-500 font-semibold">Δ LƯNG MAX</div>
          <div className="text-sm font-extrabold text-amber-700">{candidate.summary.maxRelTrunkDeg}°</div>
        </div>
      </div>

      {/* Keep / Discard Actions */}
      <div className="flex gap-3 pt-1">
        <button
          type="button"
          onClick={onDiscard}
          className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-rose-300 bg-white text-rose-700 font-bold text-sm hover:bg-rose-50 cursor-pointer"
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
          Bỏ mẫu này (Backspace)
        </button>
        {candidate.passedQuality && (
          <button
            type="button"
            onClick={onKeep}
            className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 shadow-sm cursor-pointer"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            Giữ & Lưu mẫu (Enter)
          </button>
        )}
      </div>
    </div>
  );
};
