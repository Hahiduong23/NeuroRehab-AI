/**
 * Live 60 FPS Data Collector Canvas HUD:
 * - Draws mirrored webcam/video frame
 * - Draws 33-point MediaPipe skeleton, neutral vertical spine guide, and primary Goniometer arc
 * - Overlays Auto-Zero (2s) calibration progress, 3-2-1 countdown, live angle vs target level,
 *   and pure Rep Segmenter status (IDLE / RECORDING_REP / POST_ROLL).
 */

import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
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

export type CollectorStage = 'STOPPED' | 'PREP' | 'CALIBRATING' | 'COUNTDOWN' | 'RECORDING';

interface CollectorCanvasProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  poseFrame: PoseFrameResult | null;
  exerciseId: ExerciseId;
  side: ActiveSide;
  amplitudeLevel: AmplitudeLevel;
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
  isWrongMode: boolean;
  repProgressText?: string;
  levelSwitchNotice?: string;
}

export const CollectorCanvas: React.FC<CollectorCanvasProps> = ({
  videoRef,
  poseFrame,
  exerciseId,
  side,
  amplitudeLevel,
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
  isWrongMode,
  repProgressText,
  levelSwitchNotice,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement === containerRef.current) {
        await document.exitFullscreen();
      } else if (containerRef.current?.requestFullscreen) {
        await containerRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial on unsupported mobile browsers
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

      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 22px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Bấm "Bật Camera (5s Vào Vị Trí + 5s Khóa Mốc)" để bắt đầu', W / 2, H / 2);
      return;
    }

    const spec = EXERCISE_SPECS[exerciseId];
    const targetDeg = spec.levels.find((l) => l.level === amplitudeLevel)?.targetAngleDeg ?? 90;
    const isNearTarget =
      !isWrongMode &&
      ((exerciseId === 'LE-02' || exerciseId === 'UE-03') && amplitudeLevel === 4
        ? currentAngleDeg >= targetDeg - 6
        : Math.abs(currentAngleDeg - targetDeg) <= (exerciseId === 'LE-02' ? 8 : 12));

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
        : isNearTarget
          ? '#34d399'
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
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(midHip.x, midHip.y + 18);
      ctx.lineTo(midHip.x, midSh.y - 50);
      ctx.stroke();
      ctx.restore();

      // Bones
      for (const [i1, i2] of SKELETON_CONNECTIONS) {
        const p1 = lm[i1];
        const p2 = lm[i2];
        if ((p1.visibility ?? 1) < 0.35 || (p2.visibility ?? 1) < 0.35) continue;
        const a = toPx(p1.x, p1.y);
        const b = toPx(p2.x, p2.y);
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.5)';
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        ctx.strokeStyle = boneColor;
        ctx.lineWidth = 3.5;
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
        ctx.arc(c.x, c.y, 6, 0, Math.PI * 2);
        ctx.fillStyle = boneColor;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(c.x, c.y, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }

      // Primary Joint Goniometer Arc + Large High-Contrast Pill (readable from 2m+ away)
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
      ctx.fillStyle = isNearTarget ? 'rgba(52, 211, 153, 0.34)' : 'rgba(56, 189, 248, 0.28)';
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
      const by = Math.max(170, Math.min(H - pillH - 66, v.y - pillH / 2));

      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.beginPath();
      ctx.roundRect(bx, by, pillW, pillH, 14);
      ctx.fill();
      ctx.strokeStyle = isNearTarget ? '#34d399' : isWrongMode ? '#fb7185' : '#38bdf8';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = isNearTarget ? '#6ee7b7' : '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pill, bx + pillW / 2, by + pillH / 2 + 2);
      ctx.restore();
    }

    // Top-left Giant Angle & Target HUD (legible from 2–3m away)
    ctx.save();
    const hudW = 320;
    const hudH = 148;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.beginPath();
    ctx.roundRect(14, 14, hudW, hudH, 16);
    ctx.fill();
    ctx.strokeStyle = isWrongMode ? '#fb7185' : isNearTarget ? '#34d399' : '#38bdf8';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = 'bold 20px Arial, sans-serif';
    ctx.fillStyle = isWrongMode ? '#fda4af' : '#fde047';
    ctx.fillText(
      isWrongMode
        ? `${spec.code} • TEST SAI`
        : `MỤC TIÊU TẦM ${amplitudeLevel}: ~${targetDeg}°`,
      28,
      44
    );

    ctx.font = '900 78px Arial, sans-serif';
    ctx.fillStyle = isNearTarget ? '#34d399' : '#ffffff';
    ctx.fillText(`${Math.round(currentAngleDeg)}°`, 26, 132);

    if (isNearTarget) {
      ctx.font = '900 22px Arial, sans-serif';
      ctx.fillStyle = '#34d399';
      ctx.textAlign = 'right';
      ctx.fillText('✓ ĐẠT!', 14 + hudW - 16, 130);
    }
    ctx.restore();

    // Top-right Compact Large Spine & Rep Status HUD (keeps center clear, avoids fullscreen button on bottom-right)
    ctx.save();
    const trunkWarnThreshold = exerciseId === 'LE-02' ? 32 : 12;
    const rightW = 296;
    const rightH = repProgressText ? 122 : 90;
    const rightX = W - rightW - 14;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    ctx.beginPath();
    ctx.roundRect(rightX, 14, rightW, rightH, 16);
    ctx.fill();
    ctx.strokeStyle = relTrunkDeg > trunkWarnThreshold ? '#fbbf24' : 'rgba(148, 163, 184, 0.5)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = 'bold 24px Arial, sans-serif';
    ctx.fillStyle = relTrunkDeg > trunkWarnThreshold ? '#fbbf24' : '#34d399';
    ctx.fillText(`Δ Lưng: ${relTrunkDeg.toFixed(1)}°`, rightX + 18, 48);

    ctx.font = 'bold 20px Arial, sans-serif';
    ctx.fillStyle =
      segmenterPhase === 'RECORDING_REP'
        ? '#34d399'
        : segmenterPhase === 'POST_ROLL'
          ? '#fbbf24'
          : '#cbd5e1';
    ctx.fillText(
      segmenterPhase === 'RECORDING_REP'
        ? '● ĐANG GHI NHỊP...'
        : segmenterPhase === 'POST_ROLL'
          ? '● HOÀN TẤT LƯỢT...'
          : '○ CHỜ BẮT ĐẦU',
      rightX + 18,
      82
    );

    if (repProgressText) {
      ctx.font = 'bold 20px Arial, sans-serif';
      ctx.fillStyle = '#38bdf8';
      ctx.fillText(repProgressText, rightX + 18, 114);
    }
    ctx.restore();

    // Step 1: 5-Second Walk-Into-Position Prep Overlay (keeps center person clearly visible!)
    if (stage === 'PREP') {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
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
        framingOk
          ? '✓ Đã thấy đủ khớp — Chuẩn bị ngồi/đứng thật yên!'
          : `⚠ ${framingMessageVi}`,
        W / 2,
        350
      );
      ctx.restore();
    }

    // Step 2: 5-Second Auto-Zero Neutral Calibration Overlay
    if (stage === 'CALIBRATING') {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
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
      ctx.fillText(
        'Đang khóa mốc 0 cột sống, độ nghiêng laptop & góc xoay ghế (5 giây)',
        W / 2,
        258
      );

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
        framingOk
          ? `Ổn định • ${Math.round(calibrationProgressPct)}%`
          : `⚠ ${framingMessageVi}`,
        W / 2,
        345
      );
      ctx.restore();
    }

    // Step 3: Short 2-Second Ready Countdown Overlay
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
      ctx.fillText('Mốc chuẩn đã khóa! Chuẩn bị bắt đầu tập...', W / 2, H / 2 + 76);
      ctx.restore();
    }

    // Level-Switch 2.5s Cooldown Banner (prevents accidental rep capture into next level)
    if (stage === 'RECORDING' && levelSwitchNotice) {
      ctx.save();
      ctx.fillStyle = 'rgba(234, 179, 8, 0.96)';
      ctx.beginPath();
      ctx.roundRect(40, H - 126, W - 80, 62, 16);
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.font = '900 26px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(levelSwitchNotice, W / 2, H - 95);
      ctx.restore();
    }

    // Bottom Framing Alert Banner
    if (stage === 'RECORDING' && !framingOk) {
      ctx.save();
      ctx.fillStyle = 'rgba(225, 29, 72, 0.94)';
      ctx.beginPath();
      ctx.roundRect(24, H - 64, W - 48, 50, 12);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 22px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(framingMessageVi, W / 2, H - 39);
      ctx.restore();
    }
  }, [
    videoRef,
    poseFrame,
    exerciseId,
    side,
    amplitudeLevel,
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
    isWrongMode,
    repProgressText,
    levelSwitchNotice,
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
        aria-label="Khung hình Webcam thu dữ liệu 33 điểm mốc khung xương"
        className={
          isFullscreen
            ? 'max-w-full max-h-full aspect-video rounded-xl bg-slate-900 block'
            : 'w-full aspect-video rounded-2xl bg-slate-900 border border-slate-200 shadow-lg block'
        }
      />

      <button
        type="button"
        onClick={() => void toggleFullscreen()}
        aria-label={isFullscreen ? 'Thu nhỏ khung hình camera' : 'Phóng to toàn màn hình để nhìn rõ từ xa'}
        title={isFullscreen ? 'Thu nhỏ (Esc)' : 'Phóng to toàn màn hình (dễ nhìn từ xa)'}
        className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/80 hover:bg-slate-900 text-white text-xs font-bold border border-white/20 backdrop-blur-sm shadow-md cursor-pointer transition-colors"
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
