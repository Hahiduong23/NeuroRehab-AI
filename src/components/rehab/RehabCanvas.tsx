/**
 * Live 60 FPS Realtime AI Rehabilitation Canvas HUD (Phase 3):
 * - Renders webcam feed + 33-point skeleton + vertical neutral spine guide + large goniometer
 * - Highlights exact faulty joints in pulsing RED based on MLP-AE per-feature reconstruction MSE
 * - Displays giant distant-readable angle (78px), level target, rep progress, and post-rep AI result banner
 * - Supports 5s Walk-Into-Position Prep -> 5s Auto-Zero Calibration -> 2s Ready -> Realtime AI Inference
 * - Includes Fullscreen toggle for exercising 2–3 meters from the laptop
 */

import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { LM, SKELETON_CONNECTIONS } from '../../ai/poseEngine';
import { EXERCISE_SPECS } from '../../core/exercises';
import { getPrimaryGoniometer2D } from '../../core/features16';
import type { SegmenterPhase } from '../../core/repSegmenter';
import type { ActiveSide, ExerciseId, PoseFrameResult } from '../../types/dataset';
import type { EvaluatedRepRecord, RehabLevel } from '../../types/rehab';
import type { CollectorStage } from '../CollectorCanvas';

interface RehabCanvasProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  poseFrame: PoseFrameResult | null;
  exerciseId: ExerciseId;
  side: ActiveSide;
  level: RehabLevel;
  isWeeklyAssessment: boolean;
  targetAngleDeg: number;
  minTechScorePct: number;
  targetReps: number;
  completedReps: number;
  passedReps: number;
  failedReps: number;
  stage: CollectorStage;
  prepCountdownSec: number;
  calRemainingSec: number;
  calibrationProgressPct: number;
  countdownSec: number;
  segmenterPhase: SegmenterPhase;
  currentAngleDeg: number;
  relTrunkDeg: number;
  framingOk: boolean;
  framingMessageVi: string;
  mirrorVideo: boolean;
  latestRep: EvaluatedRepRecord | null;
  showRepBanner: boolean;
  faultyLandmarks: number[];
}

export const RehabCanvas: React.FC<RehabCanvasProps> = ({
  videoRef,
  poseFrame,
  exerciseId,
  side,
  level,
  isWeeklyAssessment,
  targetAngleDeg,
  minTechScorePct,
  targetReps,
  completedReps,
  passedReps,
  failedReps,
  stage,
  prepCountdownSec,
  calRemainingSec,
  calibrationProgressPct,
  countdownSec,
  segmenterPhase,
  currentAngleDeg,
  relTrunkDeg,
  framingOk,
  framingMessageVi,
  mirrorVideo,
  latestRep,
  showRepBanner,
  faultyLandmarks,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onFs = () => setIsFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement === containerRef.current) {
        await document.exitFullscreen();
      } else if (containerRef.current?.requestFullscreen) {
        await containerRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial on unsupported browsers
    }
  };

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

      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 24px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Bấm "Bật Camera & Tập Phục Hồi AI" để bắt đầu chấm điểm trực tiếp', W / 2, H / 2 - 12);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 16px Arial, sans-serif';
      ctx.fillText(
        'Mô hình 1D-CNN-AE tự huấn luyện chạy 100% cục bộ trên trình duyệt (< 1 ms/rep)',
        W / 2,
        H / 2 + 24
      );
      return;
    }

    const spec = EXERCISE_SPECS[exerciseId];
    const romTolerance = exerciseId === 'LE-03' ? 3.5 : 6.0;
    const isHitTarget = currentAngleDeg >= targetAngleDeg - romTolerance;
    const faultySet = new Set(showRepBanner && latestRep && !latestRep.passed ? faultyLandmarks : []);

    const toPx = (nx: number, ny: number) => ({
      x: (mirrorVideo ? 1 - nx : nx) * W,
      y: ny * H,
    });

    // Draw 33-Point Skeleton + Goniometer + Red Faulty Joint Halos
    if (poseFrame && poseFrame.landmarks.length >= 33) {
      const lm = poseFrame.landmarks;
      const isActiveRep = segmenterPhase === 'RECORDING_REP' || segmenterPhase === 'POST_ROLL';
      const boneColor = isHitTarget ? '#34d399' : isActiveRep ? '#10b981' : '#38bdf8';

      // Vertical neutral spine reference line
      const midHip = toPx(
        (lm[LM.LEFT_HIP].x + lm[LM.RIGHT_HIP].x) / 2,
        (lm[LM.LEFT_HIP].y + lm[LM.RIGHT_HIP].y) / 2
      );
      const midSh = toPx(
        (lm[LM.LEFT_SHOULDER].x + lm[LM.RIGHT_SHOULDER].x) / 2,
        (lm[LM.LEFT_SHOULDER].y + lm[LM.RIGHT_SHOULDER].y) / 2
      );
      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle =
        faultySet.has(LM.LEFT_SHOULDER) && faultySet.has(LM.LEFT_HIP)
          ? 'rgba(244, 63, 94, 0.95)'
          : 'rgba(52, 211, 153, 0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(midHip.x, midHip.y + 18);
      ctx.lineTo(midHip.x, midSh.y - 50);
      ctx.stroke();
      ctx.restore();

      // Bones (highlight bones touching faulty joints in bright crimson!)
      for (const [i1, i2] of SKELETON_CONNECTIONS) {
        const p1 = lm[i1];
        const p2 = lm[i2];
        if ((p1.visibility ?? 1) < 0.35 || (p2.visibility ?? 1) < 0.35) continue;
        const a = toPx(p1.x, p1.y);
        const b = toPx(p2.x, p2.y);
        const isFaultBone = faultySet.has(i1) && faultySet.has(i2);

        ctx.strokeStyle = isFaultBone ? 'rgba(244, 63, 94, 0.45)' : 'rgba(15, 23, 42, 0.5)';
        ctx.lineWidth = isFaultBone ? 12 : 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        ctx.strokeStyle = isFaultBone ? '#f43f5e' : boneColor;
        ctx.lineWidth = isFaultBone ? 5 : 3.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // Joints (with glowing crimson warning halos on Autoencoder-flagged faulty joints)
      for (let i = 11; i < lm.length; i++) {
        const pt = lm[i];
        if ((pt.visibility ?? 1) < 0.35) continue;
        const c = toPx(pt.x, pt.y);
        const isFault = faultySet.has(i);
        if (isFault) {
          ctx.beginPath();
          ctx.arc(c.x, c.y, 18, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(244, 63, 94, 0.35)';
          ctx.fill();
          ctx.strokeStyle = '#fb7185';
          ctx.lineWidth = 3;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(c.x, c.y, isFault ? 8 : 6, 0, Math.PI * 2);
        ctx.fillStyle = isFault ? '#f43f5e' : boneColor;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(c.x, c.y, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }

      // Primary Joint Goniometer Arc + Large Distant-Readable Angle Pill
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
      ctx.arc(v.x, v.y, 58, ang1, ang1 + diff, diff < 0);
      ctx.closePath();
      ctx.fillStyle = isHitTarget ? 'rgba(52, 211, 153, 0.34)' : 'rgba(56, 189, 248, 0.28)';
      ctx.fill();
      ctx.strokeStyle = boneColor;
      ctx.lineWidth = 3.5;
      ctx.stroke();

      const pill = `${Math.round(currentAngleDeg)}°`;
      ctx.font = '900 42px Arial, sans-serif';
      const tw = ctx.measureText(pill).width;
      const pillW = tw + 28;
      const pillH = 56;
      const bx = Math.max(14, Math.min(W - pillW - 14, v.x + 20));
      const by = Math.max(170, Math.min(H - pillH - 108, v.y - pillH / 2));

      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.beginPath();
      ctx.roundRect(bx, by, pillW, pillH, 14);
      ctx.fill();
      ctx.strokeStyle = isHitTarget ? '#34d399' : '#38bdf8';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = isHitTarget ? '#6ee7b7' : '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pill, bx + pillW / 2, by + pillH / 2 + 2);
      ctx.restore();
    }

    // Top-left Giant Angle & Level Target HUD
    ctx.save();
    const hudW = 330;
    const hudH = 148;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.beginPath();
    ctx.roundRect(14, 14, hudW, hudH, 16);
    ctx.fill();
    ctx.strokeStyle = isHitTarget ? '#34d399' : '#38bdf8';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = 'bold 19px Arial, sans-serif';
    ctx.fillStyle = '#fde047';
    ctx.fillText(
      isWeeklyAssessment
        ? `${spec.code} • ĐÁNH GIÁ TUẦN (≥${targetAngleDeg}°)`
        : `${spec.code} • CẤP ${level} (MỤC TIÊU ≥${targetAngleDeg}°)`,
      26,
      43
    );

    ctx.font = '900 78px Arial, sans-serif';
    ctx.fillStyle = isHitTarget ? '#34d399' : '#ffffff';
    ctx.fillText(`${Math.round(currentAngleDeg)}°`, 26, 132);

    if (isHitTarget) {
      ctx.font = '900 21px Arial, sans-serif';
      ctx.fillStyle = '#34d399';
      ctx.textAlign = 'right';
      ctx.fillText('✓ ĐỦ GÓC!', 14 + hudW - 14, 130);
    } else {
      ctx.font = 'bold 15px Arial, sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'right';
      ctx.fillText(`AI ≥ ${minTechScorePct}%`, 14 + hudW - 14, 130);
    }
    ctx.restore();

    // Top-right Rep Counter, Pass/Fail & Spine Tilt HUD
    ctx.save();
    const rightW = 300;
    const rightH = 148;
    const rightX = W - rightW - 14;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.beginPath();
    ctx.roundRect(rightX, 14, rightW, rightH, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = '900 32px Arial, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`REP: ${completedReps} / ${targetReps}`, rightX + 18, 52);

    ctx.font = 'bold 20px Arial, sans-serif';
    ctx.fillStyle = '#34d399';
    ctx.fillText(`✓ Đạt: ${passedReps}`, rightX + 18, 86);
    ctx.fillStyle = failedReps > 0 ? '#fb7185' : '#94a3b8';
    ctx.fillText(`✗ Sai: ${failedReps}`, rightX + 150, 86);

    const trunkWarnThreshold = exerciseId === 'LE-02' ? 32 : 12;
    ctx.font = 'bold 19px Arial, sans-serif';
    ctx.fillStyle = relTrunkDeg > trunkWarnThreshold ? '#fbbf24' : '#cbd5e1';
    ctx.fillText(`Δ Lưng: ${relTrunkDeg.toFixed(1)}°`, rightX + 18, 118);

    ctx.font = 'bold 17px Arial, sans-serif';
    ctx.fillStyle =
      segmenterPhase === 'RECORDING_REP'
        ? '#34d399'
        : segmenterPhase === 'POST_ROLL'
          ? '#fbbf24'
          : '#94a3b8';
    ctx.fillText(
      segmenterPhase === 'RECORDING_REP'
        ? '● ĐANG TẬP...'
        : segmenterPhase === 'POST_ROLL'
          ? '● AI CHẤM...'
          : '○ SẴN SÀNG',
      rightX + 18,
      146
    );
    ctx.restore();

    // Stage 1: 5s Walk-Into-Position Prep Overlay
    if (stage === 'PREP') {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.beginPath();
      ctx.roundRect(110, 175, W - 220, 195, 22);
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 26px Arial, sans-serif';
      ctx.fillText('VÀO VỊ TRÍ NGỒI / ĐỨNG NGAY NGẮN', W / 2, 212);
      ctx.fillStyle = '#38bdf8';
      ctx.font = '900 92px Arial, sans-serif';
      ctx.fillText(`${prepCountdownSec}`, W / 2, 290);
      ctx.fillStyle = framingOk ? '#34d399' : '#fda4af';
      ctx.font = 'bold 20px Arial, sans-serif';
      ctx.fillText(
        framingOk ? '✓ Đã thấy đủ khớp — Chuẩn bị ngồi/đứng thật yên!' : `⚠ ${framingMessageVi}`,
        W / 2,
        350
      );
      ctx.restore();
    }

    // Stage 2: 5s Auto-Zero Neutral Calibration Overlay
    if (stage === 'CALIBRATING') {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.beginPath();
      ctx.roundRect(70, 175, W - 140, 200, 22);
      ctx.fill();
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 28px Arial, sans-serif';
      ctx.fillText(`GIỮ THẬT YÊN ĐỂ KHÓA MỐC CHUẨN (CÒN ${calRemainingSec}s)`, W / 2, 220);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 19px Arial, sans-serif';
      ctx.fillText('Đang tự trừ độ nghiêng laptop & góc xoay ghế trước khi AI chấm điểm', W / 2, 258);

      const barW = 500;
      const bx = (W - barW) / 2;
      const by = 290;
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.roundRect(bx, by, barW, 26, 13);
      ctx.fill();
      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.roundRect(bx, by, (barW * Math.min(100, calibrationProgressPct)) / 100, 26, 13);
      ctx.fill();

      ctx.fillStyle = framingOk ? '#6ee7b7' : '#fda4af';
      ctx.font = 'bold 18px Arial, sans-serif';
      ctx.fillText(
        framingOk ? `Đang khóa mốc 0 • ${Math.round(calibrationProgressPct)}%` : `⚠ ${framingMessageVi}`,
        W / 2,
        345
      );
      ctx.restore();
    }

    // Stage 3: 2s Ready Countdown
    if (stage === 'COUNTDOWN') {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#34d399';
      ctx.font = '900 130px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${countdownSec}`, W / 2, H / 2 - 14);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 28px Arial, sans-serif';
      ctx.fillText('Mốc chuẩn đã khóa! Bắt đầu tập với AI...', W / 2, H / 2 + 76);
      ctx.restore();
    }

    // Giant Post-Rep Autoencoder Feedback Banner (legible from 2.5m away!)
    if (stage === 'RECORDING' && showRepBanner && latestRep) {
      ctx.save();
      const isPass = latestRep.passed;
      const isRomOnly = latestRep.failReason === 'rom_shortfall';
      const bg = isPass
        ? 'rgba(5, 150, 105, 0.94)'
        : isRomOnly
          ? 'rgba(217, 119, 6, 0.94)'
          : 'rgba(225, 29, 72, 0.95)';
      const border = isPass ? '#6ee7b7' : isRomOnly ? '#fde68a' : '#fda4af';

      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect(28, H - 102, W - 180, 86, 16);
      ctx.fill();
      ctx.strokeStyle = border;
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 28px Arial, sans-serif';
      const headline = isPass
        ? `✓ REP #${latestRep.repIndex} ĐẠT!  •  AI: ${latestRep.techScorePct}%  •  Góc: ${latestRep.peakAngleDeg}°`
        : isRomOnly
          ? `⚠ REP #${latestRep.repIndex} THIẾU GÓC  •  ${latestRep.peakAngleDeg}° / ${latestRep.targetAngleDeg}° (AI: ${latestRep.techScorePct}%)`
          : `✗ REP #${latestRep.repIndex} CHƯA ĐẠT  •  AI: ${latestRep.techScorePct}%  •  ${latestRep.feedbackTitleVi}`;
      ctx.fillText(headline, 48, H - 62);

      ctx.font = 'bold 17px Arial, sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.fillText(latestRep.feedbackCueVi, 48, H - 32);
      ctx.restore();
    } else if (stage === 'RECORDING' && !framingOk) {
      ctx.save();
      ctx.fillStyle = 'rgba(225, 29, 72, 0.94)';
      ctx.beginPath();
      ctx.roundRect(24, H - 64, W - 170, 50, 12);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 21px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(framingMessageVi, (W - 146) / 2 + 12, H - 39);
      ctx.restore();
    }
  }, [
    videoRef,
    poseFrame,
    exerciseId,
    side,
    level,
    isWeeklyAssessment,
    targetAngleDeg,
    minTechScorePct,
    targetReps,
    completedReps,
    passedReps,
    failedReps,
    stage,
    prepCountdownSec,
    calRemainingSec,
    calibrationProgressPct,
    countdownSec,
    segmenterPhase,
    currentAngleDeg,
    relTrunkDeg,
    framingOk,
    framingMessageVi,
    mirrorVideo,
    latestRep,
    showRepBanner,
    faultyLandmarks,
  ]);

  return (
    <div
      ref={containerRef}
      className={`relative group ${
        isFullscreen ? 'bg-slate-950 flex items-center justify-center w-screen h-screen p-2' : ''
      }`}
    >
      <canvas
        ref={canvasRef}
        width={960}
        height={540}
        aria-label="Khung hình Webcam tập phục hồi chức năng trực tiếp với AI Autoencoder"
        className={
          isFullscreen
            ? 'max-w-full max-h-full aspect-video rounded-xl bg-slate-900 block'
            : 'w-full aspect-video rounded-2xl bg-slate-900 border border-slate-200 shadow-lg block'
        }
      />
      <button
        type="button"
        onClick={() => void toggleFullscreen()}
        aria-label={isFullscreen ? 'Thu nhỏ khung hình' : 'Phóng to toàn màn hình'}
        className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/85 hover:bg-slate-900 text-white text-xs font-bold border border-white/25 backdrop-blur-sm shadow-md cursor-pointer"
      >
        {isFullscreen ? (
          <>
            <Minimize2 className="w-4 h-4" aria-hidden="true" />
            Thu nhỏ
          </>
        ) : (
          <>
            <Maximize2 className="w-4 h-4" aria-hidden="true" />
            Toàn màn hình
          </>
        )}
      </button>
    </div>
  );
};
