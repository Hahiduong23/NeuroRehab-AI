/**
 * Post-Rep Visual Quality Review Card (Obsidian Dark Theme).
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
      className={`rounded-2xl border p-4 space-y-3 ${
        candidate.passedQuality
          ? 'bg-[#14171F] border-[#3B5998]'
          : 'bg-[#26121A] border-[#722A3F]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={`text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full ${
            candidate.passedQuality
              ? 'bg-[#172338] text-[#8BB8FF] border border-[#2C4678]'
              : 'bg-[#3A1622] text-[#FDA4AF] border border-[#722A3F]'
          }`}
        >
          {candidate.passedQuality
            ? 'Vừa cắt xong 1 Rep — Kiểm tra nhanh'
            : 'Lượt tập không đạt tiêu chuẩn chất lượng'}
        </span>
        <div className="text-xs font-mono text-[#7E8799]">
          {candidate.summary.rawFrameCount} frames → 32×16 • {candidate.fpsEstimate} FPS
        </div>
      </div>

      {!candidate.passedQuality && candidate.rejectReasonVi && (
        <div className="flex items-start gap-2 p-3 rounded-xl bg-[#341620] text-[#FECDD3] text-xs font-semibold">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{candidate.rejectReasonVi}</span>
        </div>
      )}

      <div className="h-36 w-full bg-[#0F1116] rounded-xl p-2 border border-[#20242E]">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 6, right: 12, left: -18, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#222631" />
            <XAxis dataKey="frame" tick={{ fontSize: 10, fill: '#8A92A3' }} />
            <YAxis tick={{ fontSize: 10, fill: '#8A92A3' }} unit="°" />
            <Tooltip
              contentStyle={{
                backgroundColor: '#14171E',
                borderColor: '#2B3140',
                borderRadius: '10px',
                color: '#EEF1F6',
              }}
              formatter={(v) => [`${v}°`, 'Góc khớp']}
            />
            {!isWrongMode && (
              <ReferenceLine
                y={targetAngleDeg}
                stroke="#34D399"
                strokeDasharray="4 4"
                label={{ value: `~${targetAngleDeg}°`, fill: '#6EE7B7', fontSize: 10 }}
              />
            )}
            <Line
              type="monotone"
              dataKey="angle"
              stroke={isWrongMode ? '#FB7185' : '#7CA8FA'}
              strokeWidth={2.5}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="grid grid-cols-4 gap-2 text-center text-xs">
        <div className="p-2 rounded-lg bg-[#101218] border border-[#20242E]">
          <div className="text-[10px] text-[#788092] font-semibold">GÓC ĐỈNH</div>
          <div className="text-sm font-bold text-[#8BB8FF] font-mono">
            {candidate.summary.peakAngleDeg}°
          </div>
        </div>
        <div className="p-2 rounded-lg bg-[#101218] border border-[#20242E]">
          <div className="text-[10px] text-[#788092] font-semibold">THỜI LƯỢNG</div>
          <div className="text-sm font-bold text-white font-mono">
            {candidate.summary.durationSec}s
          </div>
        </div>
        <div className="p-2 rounded-lg bg-[#101218] border border-[#20242E]">
          <div className="text-[10px] text-[#788092] font-semibold">GIỮ ĐỈNH</div>
          <div className="text-sm font-bold text-[#6EE7B7] font-mono">
            {candidate.summary.holdDurationSec}s
          </div>
        </div>
        <div className="p-2 rounded-lg bg-[#101218] border border-[#20242E]">
          <div className="text-[10px] text-[#788092] font-semibold">Δ LƯNG MAX</div>
          <div className="text-sm font-bold text-[#FCD34D] font-mono">
            {candidate.summary.maxRelTrunkDeg}°
          </div>
        </div>
      </div>

      <div className="flex gap-3 pt-1">
        <button
          type="button"
          onClick={onDiscard}
          className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-[#6E273B] bg-[#2E131B] text-[#FDA4AF] font-bold text-xs sm:text-sm hover:bg-[#3F1925] cursor-pointer"
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
          Bỏ mẫu (Backspace)
        </button>
        {candidate.passedQuality && (
          <button
            type="button"
            onClick={onKeep}
            className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl obs-btn-primary font-bold text-xs sm:text-sm cursor-pointer"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            Giữ &amp; Lưu mẫu (Enter)
          </button>
        )}
      </div>
    </div>
  );
};
