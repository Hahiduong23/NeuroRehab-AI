/**
 * Shared Automatic Rep Segmenter (Pure Cycle Boundary Detector).
 * Does NOT judge right/wrong form — only segments clean [Start -> Peak -> Return] cycles
 * with pre-roll & post-roll buffers so training data and live web inference have ZERO skew.
 */

import {
  SEQUENCE_LENGTH,
  type ActiveSide,
  type ExerciseId,
  type Landmark3D,
  type NeutralCalibration,
  type PoseFrameResult,
  type RepSummaryMeta,
} from '../types/dataset';
import { EXERCISE_SPECS } from './exercises';
import {
  extractFrameFeatures16,
  resampleArray1D,
  resampleMatrix,
  resampleWorldSequence,
} from './features16';

export type SegmenterPhase = 'IDLE' | 'RECORDING_REP' | 'POST_ROLL';

interface BufferedFrame {
  timestampMs: number;
  primaryAngleDeg: number;
  relTrunkDeg: number;
  minVisibility: number;
  features16: number[];
  world33: Landmark3D[];
}

export interface SegmentedRepCandidate {
  passedQuality: boolean;
  rejectReasonVi?: string;
  features32x16: number[][];
  angleCurve32: number[];
  rawWorldSequence: number[][][];
  summary: RepSummaryMeta;
  fpsEstimate: number;
}

export interface SegmenterTickOutput {
  phase: SegmenterPhase;
  currentAngleDeg: number;
  relTrunkDeg: number;
  framingOk: boolean;
  framingMessageVi: string;
  activeRepFrames: number;
  /** Non-null on the exact frame a rep finishes and is segmented */
  completedRep: SegmentedRepCandidate | null;
}

export class AutoRepSegmenter {
  private exerciseId: ExerciseId;
  private side: ActiveSide;
  private neutral: NeutralCalibration;
  private allowFastDuration: boolean;

  private phase: SegmenterPhase = 'IDLE';
  private preRollBuffer: BufferedFrame[] = [];
  private activeFrames: BufferedFrame[] = [];
  private postRollStartMs = 0;

  private readonly PRE_ROLL_MS = 320;
  private readonly POST_ROLL_MS = 260;

  constructor(
    exerciseId: ExerciseId,
    side: ActiveSide,
    neutral: NeutralCalibration,
    allowFastDuration = false
  ) {
    this.exerciseId = exerciseId;
    this.side = side;
    this.neutral = neutral;
    this.allowFastDuration = allowFastDuration;
  }

  setAllowFastDuration(allow: boolean): void {
    this.allowFastDuration = allow;
  }

  reset(): void {
    this.phase = 'IDLE';
    this.preRollBuffer = [];
    this.activeFrames = [];
    this.postRollStartMs = 0;
  }

  pushFrame(frame: PoseFrameResult): SegmenterTickOutput {
    const spec = EXERCISE_SPECS[this.exerciseId];
    const ext = extractFrameFeatures16(
      frame.worldLandmarks,
      this.exerciseId,
      this.side,
      this.neutral,
      frame.landmarks,
      frame.aspectRatio
    );

    const bf: BufferedFrame = {
      timestampMs: frame.timestampMs,
      primaryAngleDeg: ext.primaryAngleDeg,
      relTrunkDeg: ext.relTrunkDeg,
      minVisibility: ext.minVisibility,
      features16: ext.features16,
      world33: frame.worldLandmarks,
    };

    const restBase = this.neutral.restPrimaryAngleDeg;
    const startThreshold = restBase + spec.startDeltaDeg;
    const returnThreshold = restBase + spec.returnDeltaDeg;
    let completedRep: SegmentedRepCandidate | null = null;

    if (this.phase === 'IDLE') {
      this.preRollBuffer.push(bf);
      const cutoff = bf.timestampMs - this.PRE_ROLL_MS;
      while (this.preRollBuffer.length > 1 && this.preRollBuffer[0].timestampMs < cutoff) {
        this.preRollBuffer.shift();
      }

      if (ext.framingOk && bf.primaryAngleDeg >= startThreshold) {
        this.phase = 'RECORDING_REP';
        this.activeFrames = [...this.preRollBuffer];
        this.preRollBuffer = [];
      }
    } else if (this.phase === 'RECORDING_REP') {
      this.activeFrames.push(bf);
      const elapsedSec =
        (bf.timestampMs - this.activeFrames[0].timestampMs) / 1000;

      if (bf.primaryAngleDeg <= returnThreshold && elapsedSec >= 0.45) {
        this.phase = 'POST_ROLL';
        this.postRollStartMs = bf.timestampMs;
      } else if (elapsedSec > 14.0) {
        // Safety cap: finalize overly long stalled attempt
        completedRep = this.finalizeRep();
        this.reset();
      }
    } else if (this.phase === 'POST_ROLL') {
      this.activeFrames.push(bf);
      if (bf.timestampMs - this.postRollStartMs >= this.POST_ROLL_MS) {
        completedRep = this.finalizeRep();
        this.reset();
      }
    }

    return {
      phase: this.phase,
      currentAngleDeg: Number(ext.primaryAngleDeg.toFixed(1)),
      relTrunkDeg: Number(ext.relTrunkDeg.toFixed(1)),
      framingOk: ext.framingOk,
      framingMessageVi: ext.framingMessageVi,
      activeRepFrames: this.activeFrames.length,
      completedRep,
    };
  }

  private finalizeRep(): SegmentedRepCandidate {
    const spec = EXERCISE_SPECS[this.exerciseId];
    const frames = this.activeFrames;
    const rawFrameCount = frames.length;
    const durationSec =
      rawFrameCount >= 2
        ? Math.max(0.05, (frames[rawFrameCount - 1].timestampMs - frames[0].timestampMs) / 1000)
        : 0;
    const fpsEstimate = durationSec > 0 ? Number((rawFrameCount / durationSec).toFixed(1)) : 30;

    const angles = frames.map((f) => f.primaryAngleDeg);
    const peakAngleDeg = Math.max(...angles);
    const minAngleDeg = Math.min(...angles);
    const excursionDeg = Number((peakAngleDeg - minAngleDeg).toFixed(1));
    const maxRelTrunkDeg = Number(Math.max(...frames.map((f) => f.relTrunkDeg)).toFixed(1));
    const minVisibility = Number(Math.min(...frames.map((f) => f.minVisibility)).toFixed(2));

    // Peak angular speed & peak hold duration (time spent >= min + 85% of excursion)
    let peakSpeed = 0;
    let holdMs = 0;
    const holdBand = minAngleDeg + excursionDeg * 0.85;
    for (let i = 1; i < frames.length; i++) {
      const dt = Math.max(0.01, (frames[i].timestampMs - frames[i - 1].timestampMs) / 1000);
      const spd = Math.abs(frames[i].primaryAngleDeg - frames[i - 1].primaryAngleDeg) / dt;
      if (spd > peakSpeed) peakSpeed = spd;
      if (frames[i].primaryAngleDeg >= holdBand) {
        holdMs += frames[i].timestampMs - frames[i - 1].timestampMs;
      }
    }

    const summary: RepSummaryMeta = {
      durationSec: Number(durationSec.toFixed(2)),
      peakAngleDeg: Number(peakAngleDeg.toFixed(1)),
      minAngleDeg: Number(minAngleDeg.toFixed(1)),
      excursionDeg,
      peakAngularSpeedDegPerSec: Number(peakSpeed.toFixed(1)),
      holdDurationSec: Number((holdMs / 1000).toFixed(2)),
      maxRelTrunkDeg,
      minVisibility,
      rawFrameCount,
    };

    const features32x16 = resampleMatrix(
      frames.map((f) => f.features16),
      SEQUENCE_LENGTH
    );
    const angleCurve32 = resampleArray1D(angles, SEQUENCE_LENGTH);
    const rawWorldSequence = resampleWorldSequence(
      frames.map((f) => f.world33),
      SEQUENCE_LENGTH
    );

    // Quality Gate Checks
    const minDur = this.allowFastDuration ? 0.45 : 0.8;
    let rejectReasonVi: string | undefined;
    if (rawFrameCount < 10) {
      rejectReasonVi = `Quá ít khung hình (${rawFrameCount} frames < 10). Kiểm tra độ sáng hoặc tốc độ camera.`;
    } else if (durationSec < minDur) {
      rejectReasonVi = `Lượt tập quá ngắn (${durationSec.toFixed(2)}s < ${minDur}s) — có thể do nhiễu cử động nhẹ.`;
    } else if (durationSec > 13.5) {
      rejectReasonVi = `Lượt tập quá dài (${durationSec.toFixed(1)}s > 13.5s) — chưa hạ về tư thế nghỉ.`;
    } else if (excursionDeg < spec.minValidExcursionDeg) {
      rejectReasonVi = `Biên độ di chuyển quá nhỏ (${excursionDeg}° < ${spec.minValidExcursionDeg}°).`;
    } else if (minVisibility < 0.35) {
      rejectReasonVi = `Khớp bị che khuất trong lúc quay (độ rõ thấp nhất ${minVisibility}).`;
    }

    return {
      passedQuality: !rejectReasonVi,
      rejectReasonVi,
      features32x16,
      angleCurve32,
      rawWorldSequence,
      summary,
      fpsEstimate,
    };
  }
}
