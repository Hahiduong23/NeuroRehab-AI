/**
 * Live 60 FPS Data Collector Canvas HUD:
 * - Draws mirrored webcam/video frame
 * - Draws 33-point MediaPipe skeleton, neutral vertical spine guide, and primary Goniometer arc
 * - Overlays Auto-Zero (2s) calibration progress, 3-2-1 countdown, live angle vs target level,
 *   and pure Rep Segmenter status (IDLE / RECORDING_REP / POST_ROLL).
 */

import React, { useEffect, useRef } from 'react';
import { LM, SKELETON_CONNECTIONS } from '../ai/poseEngine';
import { EXERCISE_SPECS } from '../core/exercises';
import { getPrimaryGoniometer2D } from '../core/features16';
import type { SegmenterPhase } from '../core/repSegmenter';
import type {
  ActiveSide,
  AmplitudeLevel,
  ExerciseId,
  PoseFrameResult,
} from '../types/dataset';

export type CollectorStage = 'STOPPED' | 'CALIBRATING' | 'COUNTDOWN' | 'RECORDING';

interface CollectorCanvasProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  poseFrame: PoseFrameResult | null;
  exerciseId: ExerciseId;
  side: ActiveSide;
  amplitudeLevel: AmplitudeLevel;
  stage: CollectorStage;
  calibrationProgressPct: number;
  countdownSec: number;
  segmenterPhase: SegmenterPhase;
  currentAngleDeg: number;
  relTrunkDeg: number;
  framingOk: boolean;
  framingMessageVi: string;
  mirrorVideo: boolean;
  isWrongMode: boolean;
}

export const CollectorCanvas: React.FC<CollectorCanvasProps> = ({
  videoRef,
  poseFrame,
  exerciseId,
  side,
  amplitudeLevel,
  stage,
  calibrationProgressPct,
  countdownSec,
  segmenterPhase,
  currentAngleDeg,
  relTrunkDeg,
  framingOk,
  framingMessageVi,
  mirrorVideo,
  isWrongMode,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const video = videoRef.current;
    if (video && video.readyState >= 2) {
      ctx.save();
      if (mirrorVideo) {
        ctx.translate(W, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, W, H);
      ctx.restore();
    } else {
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(1, '#1e293b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 20px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Bấm "Bật Camera & Chụp Mốc 0 (2 giây)" để bắt đầu thu dữ liệu', W / 2, H / 2);
      return;
    }

    const spec = EXERCISE_SPECS[exerciseId];
    const targetDeg = spec.levels.find((l) => l.level === amplitudeLevel)?.targetAngleDeg ?? 90;

    const toPx = (nx: number, ny: number) => ({
      x: (mirrorVideo ? 1 - nx : nx) * W,
      y: ny * H,
    });

    // Draw 33-point Skeleton & Goniometer
    if (poseFrame && poseFrame.landmarks.length >= 33) {
      const lm = poseFrame.landmarks;
      const isActiveRep = segmenterPhase === 'RECORDING_REP' || segmenterPhase === 'POST_ROLL';
      const boneColor = isWrongMode
        ? '#fb7185'
        : isActiveRep
          ? '#10b981'
          : '#38bdf8';

      // Vertical spine reference line
      const midHip = toPx(
        (lm[LM.LEFT_HIP].x + lm[LM.RIGHT_HIP].x) / 2,
        (lm[LM.LEFT_HIP].y + lm[LM.RIGHT_HIP].y) / 2
      );
      const midSh = toPx(
        (lm[LM.LEFT_SHOULDER].x + lm[LM.RIGHT_SHOULDER].x) / 2,
        (lm[LM.LEFT_SHOULDER].y + lm[LM.RIGHT_SHOULDER].y) / 2
      );
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.8)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(midHip.x, midHip.y + 16);
      ctx.lineTo(midHip.x, midSh.y - 45);
      ctx.stroke();
      ctx.restore();

      // Bones
      for (const [i1, i2] of SKELETON_CONNECTIONS) {
        const p1 = lm[i1];
        const p2 = lm[i2];
        if ((p1.visibility ?? 1) < 0.35 || (p2.visibility ?? 1) < 0.35) continue;
        const a = toPx(p1.x, p1.y);
        const b = toPx(p2.x, p2.y);
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        ctx.strokeStyle = boneColor;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // Joints
      for (let i = 11; i < lm.length; i++) {
        const pt = lm[i];
        if ((pt.visibility ?? 1) < 0.35) continue;
        const c = toPx(pt.x, pt.y);
        ctx.beginPath();
        ctx.arc(c.x, c.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = boneColor;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(c.x, c.y, 2, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }

      // Primary Joint Goniometer Arc
      const g = getPrimaryGoniometer2D(exerciseId, side, lm);
      const v = toPx(g.vertex.x, g.vertex.y);
      const a = toPx(g.p1.x, g.p1.y);
      const b = toPx(g.p2.x, g.p2.y);
      const ang1 = Math.atan2(a.y - v.y, a.x - v.x);
      const ang2 = Math.atan2(b.y - v.y, b.x - v.x);
      let diff = ang2 - ang1;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(v.x, v.y);
      ctx.arc(v.x, v.y, 44, ang1, ang1 + diff, diff < 0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.fill();
      ctx.strokeStyle = boneColor;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      const pill = `${Math.round(currentAngleDeg)}°`;
      ctx.font = 'bold 16px Arial, sans-serif';
      const tw = ctx.measureText(pill).width;
      const bx = Math.max(12, Math.min(W - tw - 28, v.x + 14));
      const by = Math.max(16, Math.min(H - 36, v.y - 36));
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.beginPath();
      ctx.roundRect(bx, by, tw + 18, 28, 8);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(pill, bx + 9, by + 14);
      ctx.restore();
    }

    // Top-left Live Telemetry Badge
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
    ctx.beginPath();
    ctx.roundRect(16, 16, 295, 92, 12);
    ctx.fill();
    ctx.strokeStyle = isWrongMode ? '#fb7185' : '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = 'bold 13px Arial, sans-serif';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(
      isWrongMode
        ? `${spec.code} • CHẾ ĐỘ TEST (MẪU SAI)`
        : `${spec.code} • TẦM ${amplitudeLevel} (MỤC TIÊU ~${targetDeg}°)`,
      30,
      38
    );

    ctx.font = 'bold 30px Arial, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${Math.round(currentAngleDeg)}°`, 30, 76);

    ctx.font = 'bold 12px Arial, sans-serif';
    ctx.fillStyle = relTrunkDeg > 10 ? '#fbbf24' : '#34d399';
    ctx.fillText(`Δ Lưng (so mốc 0): ${relTrunkDeg.toFixed(1)}°`, 112, 65);

    ctx.fillStyle =
      segmenterPhase === 'RECORDING_REP'
        ? '#10b981'
        : segmenterPhase === 'POST_ROLL'
          ? '#f59e0b'
          : '#94a3b8';
    ctx.fillText(
      segmenterPhase === 'RECORDING_REP'
        ? '● ĐANG GHI NHỊP TẬP...'
        : segmenterPhase === 'POST_ROLL'
          ? '● ĐANG HOÀN TẤT LƯỢT...'
          : '○ CHỜ BẮT ĐẦU LƯỢT TẬP',
      112,
      86
    );
    ctx.restore();

    // Auto-Zero 2s Calibration Overlay
    if (stage === 'CALIBRATING') {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 26px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('NGỒI / ĐỨNG THẬT YÊN ĐỂ CHỤP MỐC 0 (AUTO-ZERO)', W / 2, H / 2 - 26);

      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 16px Arial, sans-serif';
      ctx.fillText('Giữ thẳng lưng tự nhiên — hệ thống sẽ tự trừ góc nghiêng laptop', W / 2, H / 2 + 8);

      const barW = 360;
      const bx = (W - barW) / 2;
      const by = H / 2 + 34;
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.beginPath();
      ctx.roundRect(bx, by, barW, 18, 9);
      ctx.fill();
      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.roundRect(bx, by, (barW * Math.min(100, calibrationProgressPct)) / 100, 18, 9);
      ctx.fill();
      ctx.restore();
    }

    // 3-2-1 Countdown Overlay
    if (stage === 'COUNTDOWN') {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 110px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${countdownSec}`, W / 2, H / 2 - 12);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 22px Arial, sans-serif';
      ctx.fillText('Chuẩn bị thực hiện động tác...', W / 2, H / 2 + 68);
      ctx.restore();
    }

    // Bottom Framing Alert Banner
    if (stage === 'RECORDING' && !framingOk) {
      ctx.save();
      ctx.fillStyle = 'rgba(225, 29, 72, 0.92)';
      ctx.beginPath();
      ctx.roundRect(40, H - 56, W - 80, 40, 10);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 15px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(framingMessageVi, W / 2, H - 36);
      ctx.restore();
    }
  }, [
    videoRef,
    poseFrame,
    exerciseId,
    side,
    amplitudeLevel,
    stage,
    calibrationProgressPct,
    countdownSec,
    segmenterPhase,
    currentAngleDeg,
    relTrunkDeg,
    framingOk,
    framingMessageVi,
    mirrorVideo,
    isWrongMode,
  ]);

  return (
    <canvas
      ref={canvasRef}
      width={960}
      height={540}
      aria-label="Khung hình Webcam thu dữ liệu 33 điểm mốc khung xương"
      className="w-full aspect-video rounded-2xl bg-slate-900 border border-slate-200 shadow-lg block"
    />
  );
};
