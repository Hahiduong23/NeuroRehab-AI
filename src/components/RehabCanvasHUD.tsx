/**
 * Real-time HTML5 Canvas HUD Renderer (60 FPS):
 * - Draws live webcam/video OR sleek clinical laboratory grid (for Simulator Mode)
 * - Renders 33-point 3D skeleton dynamically colored by compensation status
 * - Draws upright vertical spine reference axis vs actual torso axis
 * - Draws clinical Goniometer protractor arc & degree label at active joint
 * - Renders Virtual Target circle for UE-04 (Forward Reach)
 * - Draws high-contrast on-frame Rep, 4-Phase FSM, Progress Bar, and Vietnamese Feedback Toast
 */

import React, { useEffect, useRef } from 'react';
import { LM, SKELETON_CONNECTIONS } from '../ai/poseEngine';
import type { LiveAnalysisState, PoseFrameResult } from '../types/rehab';

interface RehabCanvasHUDProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  poseFrame: PoseFrameResult | null;
  analysis: LiveAnalysisState | null;
  isSimulator: boolean;
  mirrorVideo: boolean;
  showSkeleton: boolean;
  showGoniometer: boolean;
}

const PHASE_VI: Record<string, { label: string; bg: string; fg: string }> = {
  REST: { label: 'NGHỈ / SẴN SÀNG', bg: '#334155', fg: '#f8fafc' },
  CONCENTRIC: { label: 'ĐANG NÂNG / ĐẨY', bg: '#0284c7', fg: '#ffffff' },
  HOLD: { label: 'GIỮ ĐỈNH TĨNH', bg: '#10b981', fg: '#052e16' },
  ECCENTRIC: { label: 'HẠ CHẬM KIỂM SOÁT', bg: '#f59e0b', fg: '#451a03' },
};

export const RehabCanvasHUD: React.FC<RehabCanvasHUDProps> = ({
  videoRef,
  poseFrame,
  analysis,
  isSimulator,
  mirrorVideo,
  showSkeleton,
  showGoniometer,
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

    // 1. Draw Background (Live Video or Clinical Simulator Lab Grid)
    const video = videoRef.current;
    if (!isSimulator && video && video.readyState >= 2) {
      ctx.save();
      if (mirrorVideo) {
        ctx.translate(W, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, W, H);
      ctx.restore();
    } else {
      // Clinical laboratory dark-teal grid background for 3D Simulator or Idle
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(1, '#1e293b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.lineWidth = 1;
      for (let x = 0; x < W; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 0; y < H; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }

      if (isSimulator) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.fillRect(W / 2 - 115, H * 0.56, 230, 10); // Stylized clinical chair seat indicator
      }
    }

    const toPx = (nx: number, ny: number) => ({
      x: (mirrorVideo && !isSimulator ? 1 - nx : nx) * W,
      y: ny * H,
    });

    // 2. Draw Pose Skeleton, Spine Axis & Goniometer
    if (poseFrame && poseFrame.landmarks.length >= 33) {
      const lm = poseFrame.landmarks;
      const isComp = Boolean(analysis?.compensation.isCompensating);
      const boneColor = isComp
        ? '#f43f5e'
        : analysis?.phase === 'HOLD'
          ? '#10b981'
          : '#38bdf8';

      // Upright Vertical Spine Reference Axis (Mid-Hip -> Upward)
      const midHip = toPx(
        (lm[LM.LEFT_HIP].x + lm[LM.RIGHT_HIP].x) / 2,
        (lm[LM.LEFT_HIP].y + lm[LM.RIGHT_HIP].y) / 2
      );
      const midSh = toPx(
        (lm[LM.LEFT_SHOULDER].x + lm[LM.RIGHT_SHOULDER].x) / 2,
        (lm[LM.LEFT_SHOULDER].y + lm[LM.RIGHT_SHOULDER].y) / 2
      );

      // Dashed vertical plumb reference line
      ctx.save();
      ctx.setLineDash([7, 6]);
      ctx.strokeStyle = isComp ? 'rgba(251, 191, 36, 0.85)' : 'rgba(52, 211, 153, 0.75)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(midHip.x, midHip.y + 20);
      ctx.lineTo(midHip.x, midSh.y - 50);
      ctx.stroke();

      // Actual torso axis
      ctx.setLineDash([]);
      ctx.strokeStyle = isComp ? '#ef4444' : '#34d399';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(midHip.x, midHip.y);
      ctx.lineTo(midSh.x, midSh.y);
      ctx.stroke();
      ctx.restore();

      // Virtual Target Circle (for UE-04 Forward Reach)
      if (analysis?.virtualTarget) {
        const vt = analysis.virtualTarget;
        const tp = toPx(vt.x, vt.y);
        const rPx = vt.radius * Math.min(W, H);
        ctx.save();
        ctx.beginPath();
        ctx.arc(tp.x, tp.y, rPx, 0, Math.PI * 2);
        ctx.fillStyle = vt.hit ? 'rgba(16, 185, 129, 0.38)' : 'rgba(56, 189, 248, 0.22)';
        ctx.fill();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = vt.hit ? '#10b981' : '#38bdf8';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(tp.x, tp.y, rPx * 0.45, 0, Math.PI * 2);
        ctx.fillStyle = vt.hit ? '#10b981' : '#38bdf8';
        ctx.fill();

        ctx.font = 'bold 13px Arial, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(vt.hit ? 'ĐÃ CHẠM ĐÍCH!' : 'ĐÍCH VƯƠN TAY', tp.x, tp.y - rPx - 8);
        ctx.restore();
      }

      // 33-point Skeleton Lines & Joints
      if (showSkeleton) {
        for (const [i1, i2] of SKELETON_CONNECTIONS) {
          const p1 = lm[i1];
          const p2 = lm[i2];
          if ((p1.visibility ?? 1) < 0.35 || (p2.visibility ?? 1) < 0.35) continue;
          const a = toPx(p1.x, p1.y);
          const b = toPx(p2.x, p2.y);

          // Outer glow
          ctx.strokeStyle = isComp ? 'rgba(244, 63, 94, 0.35)' : 'rgba(56, 189, 248, 0.30)';
          ctx.lineWidth = 8;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();

          // Core bone
          ctx.strokeStyle = boneColor;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }

        // Head circle in Simulator mode for clear human silhouette
        if (isSimulator) {
          const nose = toPx(lm[LM.NOSE].x, lm[LM.NOSE].y);
          ctx.beginPath();
          ctx.arc(nose.x, nose.y - 4, 24, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
          ctx.fill();
          ctx.strokeStyle = boneColor;
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }

        // Joint nodes
        for (let i = 0; i < lm.length; i++) {
          if (i >= 1 && i <= 10) continue; // Keep face uncluttered
          const pt = lm[i];
          if ((pt.visibility ?? 1) < 0.35) continue;
          const c = toPx(pt.x, pt.y);
          ctx.beginPath();
          ctx.arc(c.x, c.y, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = boneColor;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(c.x, c.y, 2.2, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
        }
      }

      // Clinical Protractor / Goniometer Arc at active joint
      if (showGoniometer && analysis?.goniometer) {
        const g = analysis.goniometer;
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
        ctx.fillStyle = isComp ? 'rgba(244, 63, 94, 0.28)' : 'rgba(16, 185, 129, 0.28)';
        ctx.fill();
        ctx.strokeStyle = isComp ? '#fb7185' : '#34d399';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Crisp pill badge for angle reading
        const label = `${g.label}: ${Math.round(g.angleDeg)}°`;
        ctx.font = 'bold 15px Arial, sans-serif';
        const tw = ctx.measureText(label).width;
        const bx = Math.max(12, Math.min(W - tw - 30, v.x + 14));
        const by = Math.max(18, Math.min(H - 34, v.y - 38));

        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.beginPath();
        ctx.roundRect(bx, by, tw + 18, 28, 8);
        ctx.fill();
        ctx.strokeStyle = isComp ? '#fb7185' : '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx + 9, by + 14);
        ctx.restore();
      }
    }

    // 3. Top-Left Clinical Telemetry Card
    if (analysis) {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
      ctx.beginPath();
      ctx.roundRect(16, 16, 265, 108, 12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.font = 'bold 13px Arial, sans-serif';
      ctx.fillStyle = '#38bdf8';
      ctx.fillText(`${analysis.exerciseId} • MỤC TIÊU: ${Math.round(analysis.targetAngleDeg)}°`, 30, 38);

      ctx.font = 'bold 42px Arial, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${analysis.completedReps}`, 30, 86);

      ctx.font = 'bold 13px Arial, sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('LẦN TẬP', 86, 72);
      ctx.fillStyle = '#34d399';
      ctx.fillText(`Chuẩn: ${analysis.cleanReps}/${analysis.completedReps}`, 86, 92);

      // Phase badge
      const phaseMeta = PHASE_VI[analysis.phase] ?? PHASE_VI.REST;
      ctx.fillStyle = phaseMeta.bg;
      ctx.beginPath();
      ctx.roundRect(16, 132, 210, 30, 8);
      ctx.fill();
      ctx.font = 'bold 12.5px Arial, sans-serif';
      ctx.fillStyle = phaseMeta.fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(phaseMeta.label, 121, 147);
      ctx.restore();

      // Right-Edge Vertical Progress Bar toward Adaptive Target
      const bx = W - 38;
      const bTop = 76;
      const bBot = H - 76;
      const bH = bBot - bTop;
      const fillH = (analysis.progressPct / 100) * bH;

      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.beginPath();
      ctx.roundRect(bx, bTop, 20, bH, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.stroke();

      ctx.fillStyle = analysis.compensation.isCompensating
        ? '#f43f5e'
        : analysis.progressPct >= 90
          ? '#10b981'
          : '#38bdf8';
      ctx.beginPath();
      ctx.roundRect(bx, bBot - fillH, 20, fillH, 10);
      ctx.fill();

      ctx.font = 'bold 13px Arial, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(analysis.progressPct)}%`, bx - 8, Math.max(bTop + 14, bBot - fillH + 4));
      ctx.restore();

      // Bottom High-Contrast Feedback Banner
      const msg = analysis.feedbackVi;
      if (msg) {
        ctx.save();
        ctx.font = 'bold 15px Arial, sans-serif';
        const tw = Math.min(W - 60, ctx.measureText(msg).width + 36);
        const tx = (W - tw) / 2;
        const ty = H - 54;
        ctx.fillStyle =
          analysis.feedbackLevel === 'good'
            ? 'rgba(5, 150, 105, 0.92)'
            : analysis.feedbackLevel === 'warning'
              ? 'rgba(225, 29, 72, 0.94)'
              : 'rgba(15, 23, 42, 0.88)';
        ctx.beginPath();
        ctx.roundRect(tx, ty, tw, 38, 10);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(msg, W / 2, ty + 19, W - 80);
        ctx.restore();
      }
    } else if (!isSimulator && (!video || video.readyState < 2)) {
      ctx.save();
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 18px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Chọn nguồn Webcam, Video hoặc Chế độ Mô phỏng 3D để bắt đầu', W / 2, H / 2);
      ctx.restore();
    }
  }, [videoRef, poseFrame, analysis, isSimulator, mirrorVideo, showSkeleton, showGoniometer]);

  return (
    <canvas
      ref={canvasRef}
      width={960}
      height={540}
      aria-label="Khung hình phân tích khung xương 3D và góc khớp phục hồi chức năng"
      className="w-full aspect-video rounded-2xl bg-slate-900 border border-slate-200 shadow-lg block"
    />
  );
};
