/**
 * Shared 3D Geometric Feature Extractor (16 normalized features per frame),
 * 2-Second Auto-Zero Neutral Posture Calibration, and 32-Frame Linear Time Resampler.
 *
 * CRITICAL: This exact module is shared by:
 * 1. Web Data Collector (recording training & test datasets)
 * 2. Python ML Pipeline (exact mirror for parity verification)
 * 3. Live Conditional Autoencoder Inference (Phase 3)
 */

import { LM } from '../ai/poseEngine';
import {
  NUM_FEATURES,
  SEQUENCE_LENGTH,
  type ActiveSide,
  type ExerciseId,
  type Landmark3D,
  type NeutralCalibration,
} from '../types/dataset';

export function midpoint3D(a: Landmark3D, b: Landmark3D): Landmark3D {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    z: (a.z + b.z) / 2,
    visibility: Math.min(a.visibility ?? 1, b.visibility ?? 1),
  };
}

export function distance3D(a: Landmark3D, b: Landmark3D): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** 3D dot-product joint angle in [0..180] degrees at vertex B (optional zScale attenuates monocular Z depth bias) */
export function calculateAngle3D(
  a: Landmark3D,
  b: Landmark3D,
  c: Landmark3D,
  zScale = 1.0
): number {
  const ux = a.x - b.x;
  const uy = a.y - b.y;
  const uz = (a.z - b.z) * zScale;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  const vz = (c.z - b.z) * zScale;

  const magU = Math.hypot(ux, uy, uz);
  const magV = Math.hypot(vx, vy, vz);
  if (magU < 1e-6 || magV < 1e-6) return 0;

  const dot = ux * vx + uy * vy + uz * vz;
  const cos = Math.max(-1, Math.min(1, dot / (magU * magV)));
  return (Math.acos(cos) * 180) / Math.PI;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Signed lateral torso tilt in degrees (coronal X-Y plane, canonicalized by activeSide) */
function rawTrunkAngles(world: Landmark3D[], side: ActiveSide) {
  const midHip = midpoint3D(world[LM.LEFT_HIP], world[LM.RIGHT_HIP]);
  const midSh = midpoint3D(world[LM.LEFT_SHOULDER], world[LM.RIGHT_SHOULDER]);
  const torsoLen = Math.max(0.25, distance3D(midHip, midSh));

  const dx = midSh.x - midHip.x;
  const upY = Math.max(0.05, -(midSh.y - midHip.y)); // MediaPipe +y is downward
  const dz = midSh.z - midHip.z;

  // Canonicalize lateral sign: positive = leaning AWAY from active side
  const sideSign = side === 'right' ? 1 : -1;
  const trunkLateralDeg = (Math.atan2(dx * sideSign, upY) * 180) / Math.PI;
  // Positive = leaning backward (+z away from camera)
  const trunkSagittalDeg = (Math.atan2(dz, upY) * 180) / Math.PI;

  const activeSh = world[side === 'right' ? LM.RIGHT_SHOULDER : LM.LEFT_SHOULDER];
  const otherSh = world[side === 'right' ? LM.LEFT_SHOULDER : LM.RIGHT_SHOULDER];
  // Positive = active shoulder higher than other shoulder (smaller y in MediaPipe)
  const shoulderDeltaY = (otherSh.y - activeSh.y) / torsoLen;

  const lh = world[LM.LEFT_HIP];
  const rh = world[LM.RIGHT_HIP];
  const hipDx = Math.max(0.05, Math.abs(lh.x - rh.x));
  const activeHip = side === 'right' ? rh : lh;
  const otherHip = side === 'right' ? lh : rh;
  const pelvisTiltDeg = (Math.atan2(otherHip.y - activeHip.y, hipDx) * 180) / Math.PI;

  return { trunkLateralDeg, trunkSagittalDeg, shoulderDeltaY, pelvisTiltDeg, torsoLen };
}

/**
 * Primary joint angle (degrees) used for rep boundary segmentation and ROM measurement.
 * Always increases positively as the patient executes the exercise away from resting posture.
 */
export function computePrimaryExcursionDeg(
  exerciseId: ExerciseId,
  side: ActiveSide,
  world: Landmark3D[]
): number {
  const isR = side === 'right';
  const sh = isR ? LM.RIGHT_SHOULDER : LM.LEFT_SHOULDER;
  const el = isR ? LM.RIGHT_ELBOW : LM.LEFT_ELBOW;
  const wr = isR ? LM.RIGHT_WRIST : LM.LEFT_WRIST;
  const hip = isR ? LM.RIGHT_HIP : LM.LEFT_HIP;
  const kn = isR ? LM.RIGHT_KNEE : LM.LEFT_KNEE;
  const an = isR ? LM.RIGHT_ANKLE : LM.LEFT_ANKLE;

  switch (exerciseId) {
    case 'UE-01':
    case 'UE-02':
      return calculateAngle3D(world[hip], world[sh], world[el]);
    case 'UE-03': {
      // Attenuate monocular Z-depth (0.35x) to eliminate MediaPipe's wrist forward-Z bias during elbow curl
      const internal = calculateAngle3D(world[sh], world[el], world[wr], 0.35);
      return Math.max(0, 180 - internal);
    }
    case 'LE-01':
      return calculateAngle3D(world[hip], world[kn], world[an]);
    case 'LE-02': {
      const lKnee = calculateAngle3D(world[LM.LEFT_HIP], world[LM.LEFT_KNEE], world[LM.LEFT_ANKLE]);
      const rKnee = calculateAngle3D(world[LM.RIGHT_HIP], world[LM.RIGHT_KNEE], world[LM.RIGHT_ANKLE]);
      return (lKnee + rKnee) / 2;
    }
    case 'LE-03': {
      const h = world[hip];
      const downRef: Landmark3D = { x: h.x, y: h.y + 0.5, z: h.z };
      return calculateAngle3D(downRef, h, world[kn]);
    }
  }
}

export function requiredLandmarkIndices(exerciseId: ExerciseId, side: ActiveSide): number[] {
  const isR = side === 'right';
  const baseTorso = [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_HIP, LM.RIGHT_HIP];
  if (exerciseId === 'UE-01' || exerciseId === 'UE-02' || exerciseId === 'UE-03') {
    return [
      ...baseTorso,
      isR ? LM.RIGHT_ELBOW : LM.LEFT_ELBOW,
      isR ? LM.RIGHT_WRIST : LM.LEFT_WRIST,
    ];
  }
  if (exerciseId === 'LE-02') {
    return [
      ...baseTorso,
      LM.LEFT_KNEE,
      LM.RIGHT_KNEE,
      LM.LEFT_ANKLE,
      LM.RIGHT_ANKLE,
    ];
  }
  return [
    ...baseTorso,
    isR ? LM.RIGHT_KNEE : LM.LEFT_KNEE,
    isR ? LM.RIGHT_ANKLE : LM.LEFT_ANKLE,
  ];
}

export function checkFramingVisibility(
  exerciseId: ExerciseId,
  side: ActiveSide,
  world: Landmark3D[]
): { ok: boolean; minVis: number; messageVi: string } {
  const indices = requiredLandmarkIndices(exerciseId, side);
  let minVis = 1.0;
  for (const idx of indices) {
    const v = world[idx]?.visibility ?? 0;
    if (v < minVis) minVis = v;
  }
  if (minVis < 0.45) {
    return {
      ok: false,
      minVis: Number(minVis.toFixed(2)),
      messageVi: 'Chưa thấy rõ đủ khớp cần đo — hãy lùi xa camera thêm 30–50 cm hoặc bật thêm đèn.',
    };
  }
  return {
    ok: true,
    minVis: Number(minVis.toFixed(2)),
    messageVi: 'Khung hình rõ nét — sẵn sàng ghi mẫu.',
  };
}

/**
 * Computes a validated 2-second Neutral Resting Calibration from captured idle frames.
 * Rejects calibration if user was moving significantly or landmarks were occluded.
 */
export function buildNeutralCalibration(
  worldFrames: Landmark3D[][],
  exerciseId: ExerciseId,
  side: ActiveSide
): { ok: true; calibration: NeutralCalibration } | { ok: false; reasonVi: string } {
  if (worldFrames.length < 10) {
    return { ok: false, reasonVi: 'Chưa đủ khung hình đứng/ngồi yên. Vui lòng thử hiệu chuẩn lại.' };
  }

  let sumLat = 0;
  let sumSag = 0;
  let sumSh = 0;
  let sumPel = 0;
  let sumTorso = 0;
  let sumPrimary = 0;
  const primaryVals: number[] = [];

  for (const w of worldFrames) {
    const raw = rawTrunkAngles(w, side);
    const prim = computePrimaryExcursionDeg(exerciseId, side, w);
    sumLat += raw.trunkLateralDeg;
    sumSag += raw.trunkSagittalDeg;
    sumSh += raw.shoulderDeltaY;
    sumPel += raw.pelvisTiltDeg;
    sumTorso += raw.torsoLen;
    sumPrimary += prim;
    primaryVals.push(prim);
  }

  const n = worldFrames.length;
  const meanPrim = sumPrimary / n;
  const maxDrift = Math.max(...primaryVals.map((v) => Math.abs(v - meanPrim)));
  if (maxDrift > 14) {
    return {
      ok: false,
      reasonVi: 'Bạn đang cử động trong lúc chụp mốc nghỉ 2 giây. Hãy ngồi/đứng thật yên rồi bấm lại.',
    };
  }

  const meanLat = sumLat / n;
  if (Math.abs(meanLat) > 18) {
    return {
      ok: false,
      reasonVi: `Tư thế nghỉ đang bị nghiêng lệch ${Math.abs(meanLat).toFixed(0)}°. Hãy ngồi thẳng lưng trước khi chụp mốc 0.`,
    };
  }

  return {
    ok: true,
    calibration: {
      trunkLateral0Deg: Number(meanLat.toFixed(2)),
      trunkSagittal0Deg: Number((sumSag / n).toFixed(2)),
      shoulderDeltaY0: Number((sumSh / n).toFixed(4)),
      pelvisTilt0Deg: Number((sumPel / n).toFixed(2)),
      torsoLengthMeters: Number((sumTorso / n).toFixed(4)),
      restPrimaryAngleDeg: Number(meanPrim.toFixed(1)),
      capturedAtISO: new Date().toISOString(),
    },
  };
}

export interface FrameExtractionResult {
  features16: number[];
  primaryAngleDeg: number;
  relTrunkDeg: number;
  minVisibility: number;
  framingOk: boolean;
  framingMessageVi: string;
}

/**
 * Extracts the exact 16 normalized biomechanical features for 1 frame.
 * Side-canonicalized so Left & Right side exercises share identical feature geometry.
 */
export function extractFrameFeatures16(
  world: Landmark3D[],
  exerciseId: ExerciseId,
  side: ActiveSide,
  neutral: NeutralCalibration
): FrameExtractionResult {
  const isR = side === 'right';
  const aSh = isR ? LM.RIGHT_SHOULDER : LM.LEFT_SHOULDER;
  const aEl = isR ? LM.RIGHT_ELBOW : LM.LEFT_ELBOW;
  const aWr = isR ? LM.RIGHT_WRIST : LM.LEFT_WRIST;
  const aHip = isR ? LM.RIGHT_HIP : LM.LEFT_HIP;
  const aKn = isR ? LM.RIGHT_KNEE : LM.LEFT_KNEE;
  const aAn = isR ? LM.RIGHT_ANKLE : LM.LEFT_ANKLE;

  const oSh = isR ? LM.LEFT_SHOULDER : LM.RIGHT_SHOULDER;
  const oEl = isR ? LM.LEFT_ELBOW : LM.RIGHT_ELBOW;
  const oWr = isR ? LM.LEFT_WRIST : LM.RIGHT_WRIST;
  const oHip = isR ? LM.LEFT_HIP : LM.RIGHT_HIP;
  const oKn = isR ? LM.LEFT_KNEE : LM.RIGHT_KNEE;
  const oAn = isR ? LM.LEFT_ANKLE : LM.RIGHT_ANKLE;

  const activeShoulder = calculateAngle3D(world[aHip], world[aSh], world[aEl]);
  const activeElbow = calculateAngle3D(world[aSh], world[aEl], world[aWr]);
  const activeHip = calculateAngle3D(world[aSh], world[aHip], world[aKn]);
  const activeKnee = calculateAngle3D(world[aHip], world[aKn], world[aAn]);
  const otherElbow = calculateAngle3D(world[oSh], world[oEl], world[oWr]);
  const otherKnee = calculateAngle3D(world[oHip], world[oKn], world[oAn]);

  const raw = rawTrunkAngles(world, side);
  const relLat = raw.trunkLateralDeg - neutral.trunkLateral0Deg;
  const relSag = raw.trunkSagittalDeg - neutral.trunkSagittal0Deg;
  const relHike = raw.shoulderDeltaY - neutral.shoulderDeltaY0;
  const relPelvis = raw.pelvisTiltDeg - neutral.pelvisTilt0Deg;
  const relTrunkDeg = Math.hypot(relLat, relSag);

  // Side-canonicalized limb coordinates relative to proximal anchor (Shoulder for UE, Hip for LE)
  const isUpper = exerciseId.startsWith('UE');
  const anchor = world[isUpper ? aSh : aHip];
  const midPt = world[isUpper ? aEl : aKn];
  const distalPt = world[isUpper ? aWr : aAn];
  const xSign = isR ? -1 : 1; // Outward lateral direction is always positive
  const scale = Math.max(0.25, neutral.torsoLengthMeters || raw.torsoLen);

  const features16: number[] = [
    Number((activeShoulder / 180).toFixed(5)),
    Number((activeElbow / 180).toFixed(5)),
    Number((activeHip / 180).toFixed(5)),
    Number((activeKnee / 180).toFixed(5)),
    Number((otherElbow / 180).toFixed(5)),
    Number((otherKnee / 180).toFixed(5)),
    Number(clamp(relLat / 45, -1.5, 1.5).toFixed(5)),
    Number(clamp(relSag / 45, -1.5, 1.5).toFixed(5)),
    Number(clamp(relHike / 0.25, -1.5, 1.5).toFixed(5)),
    Number(clamp(relPelvis / 30, -1.5, 1.5).toFixed(5)),
    Number(clamp(((midPt.x - anchor.x) * xSign) / scale, -2, 2).toFixed(5)),
    Number(clamp((midPt.y - anchor.y) / scale, -2, 2).toFixed(5)),
    Number(clamp((midPt.z - anchor.z) / scale, -2, 2).toFixed(5)),
    Number(clamp(((distalPt.x - anchor.x) * xSign) / scale, -2, 2).toFixed(5)),
    Number(clamp((distalPt.y - anchor.y) / scale, -2, 2).toFixed(5)),
    Number(clamp((distalPt.z - anchor.z) / scale, -2, 2).toFixed(5)),
  ];

  const framing = checkFramingVisibility(exerciseId, side, world);
  const primaryAngleDeg = computePrimaryExcursionDeg(exerciseId, side, world);

  return {
    features16,
    primaryAngleDeg,
    relTrunkDeg,
    minVisibility: framing.minVis,
    framingOk: framing.ok,
    framingMessageVi: framing.messageVi,
  };
}

/** Linearly resamples a sequence of numeric vectors (T x D) to exact length `targetLen` (32) */
export function resampleMatrix(seq: number[][], targetLen = SEQUENCE_LENGTH): number[][] {
  if (seq.length === 0) {
    return Array.from({ length: targetLen }, () => new Array(NUM_FEATURES).fill(0));
  }
  if (seq.length === 1) {
    return Array.from({ length: targetLen }, () => [...seq[0]]);
  }
  const dim = seq[0].length;
  const out: number[][] = [];
  const lastIdx = seq.length - 1;

  for (let i = 0; i < targetLen; i++) {
    const pos = (i * lastIdx) / (targetLen - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(lastIdx, Math.ceil(pos));
    const alpha = pos - lo;
    const row = new Array<number>(dim);
    for (let d = 0; d < dim; d++) {
      row[d] = Number((seq[lo][d] * (1 - alpha) + seq[hi][d] * alpha).toFixed(5));
    }
    out.push(row);
  }
  return out;
}

/** Linearly resamples a 1D numeric curve to `targetLen` */
export function resampleArray1D(seq: number[], targetLen = SEQUENCE_LENGTH): number[] {
  if (seq.length === 0) return new Array(targetLen).fill(0);
  if (seq.length === 1) return new Array(targetLen).fill(seq[0]);
  const out: number[] = [];
  const lastIdx = seq.length - 1;
  for (let i = 0; i < targetLen; i++) {
    const pos = (i * lastIdx) / (targetLen - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(lastIdx, Math.ceil(pos));
    const alpha = pos - lo;
    out.push(Number((seq[lo] * (1 - alpha) + seq[hi] * alpha).toFixed(1)));
  }
  return out;
}

/** Resamples raw 33-landmark world sequences to compact 32 x 33 x 4 arrays */
export function resampleWorldSequence(
  seq: Landmark3D[][],
  targetLen = SEQUENCE_LENGTH
): number[][][] {
  if (seq.length === 0) return [];
  const lastIdx = seq.length - 1;
  const out: number[][][] = [];
  for (let i = 0; i < targetLen; i++) {
    const pos = (i * lastIdx) / (targetLen - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(lastIdx, Math.ceil(pos));
    const alpha = pos - lo;
    const frame33: number[][] = [];
    for (let j = 0; j < 33; j++) {
      const a = seq[lo][j];
      const b = seq[hi][j];
      frame33.push([
        Number((a.x * (1 - alpha) + b.x * alpha).toFixed(4)),
        Number((a.y * (1 - alpha) + b.y * alpha).toFixed(4)),
        Number((a.z * (1 - alpha) + b.z * alpha).toFixed(4)),
        Number(((a.visibility ?? 1) * (1 - alpha) + (b.visibility ?? 1) * alpha).toFixed(2)),
      ]);
    }
    out.push(frame33);
  }
  return out;
}

/** Returns 2D landmarks [p1, vertex, p2] for drawing the primary joint Goniometer arc */
export function getPrimaryGoniometer2D(
  exerciseId: ExerciseId,
  side: ActiveSide,
  lm2D: Landmark3D[]
): { p1: Landmark3D; vertex: Landmark3D; p2: Landmark3D } {
  const isR = side === 'right';
  const sh = isR ? LM.RIGHT_SHOULDER : LM.LEFT_SHOULDER;
  const el = isR ? LM.RIGHT_ELBOW : LM.LEFT_ELBOW;
  const wr = isR ? LM.RIGHT_WRIST : LM.LEFT_WRIST;
  const hip = isR ? LM.RIGHT_HIP : LM.LEFT_HIP;
  const kn = isR ? LM.RIGHT_KNEE : LM.LEFT_KNEE;
  const an = isR ? LM.RIGHT_ANKLE : LM.LEFT_ANKLE;

  switch (exerciseId) {
    case 'UE-01':
    case 'UE-02':
      return { p1: lm2D[hip], vertex: lm2D[sh], p2: lm2D[el] };
    case 'UE-03':
      return { p1: lm2D[sh], vertex: lm2D[el], p2: lm2D[wr] };
    case 'LE-01':
    case 'LE-02':
      return { p1: lm2D[hip], vertex: lm2D[kn], p2: lm2D[an] };
    case 'LE-03': {
      const h = lm2D[hip];
      return {
        p1: { x: h.x, y: Math.min(0.98, h.y + 0.24), z: h.z },
        vertex: h,
        p2: lm2D[kn],
      };
    }
  }
}
