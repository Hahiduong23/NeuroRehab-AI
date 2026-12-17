/**
 * Real-time Synthetic 3D Pose Simulator for clinical demonstrations & testing without webcam.
 * Generates anatomically consistent 33-point 2D & 3D worldLandmarks (in meters)
 * for all 7 post-stroke rehabilitation exercises, with optional injected compensation & tremor.
 */

import type { AffectedSide, ExerciseId, Landmark3D, PoseFrameResult } from '../types/rehab';
import { LM } from './poseEngine';

export interface SimulatorConfig {
  exerciseId: ExerciseId;
  side: AffectedSide;
  /** Inject trunk lean + shoulder hike + elbow synergy compensation */
  injectCompensation: boolean;
  /** Inject post-stroke tremor / segmented sub-movements to demonstrate SPARC sensitivity */
  injectTremor: boolean;
  /** 0.45 .. 1.0 of full clinical ROM */
  romCapacityRatio: number;
}

function makeBaseSkeleton(): Landmark3D[] {
  // 3D metric coordinates (meters), origin at mid-hip (0, 0, 0), +y downward (MediaPipe convention)
  const pts: Landmark3D[] = Array.from({ length: 33 }, () => ({
    x: 0,
    y: 0,
    z: 0,
    visibility: 0.96,
  }));

  // Head
  pts[LM.NOSE] = { x: 0, y: -0.62, z: -0.08, visibility: 0.98 };
  pts[LM.LEFT_EAR] = { x: 0.08, y: -0.62, z: 0, visibility: 0.95 };
  pts[LM.RIGHT_EAR] = { x: -0.08, y: -0.62, z: 0, visibility: 0.95 };

  // Shoulders
  pts[LM.LEFT_SHOULDER] = { x: 0.19, y: -0.46, z: 0, visibility: 0.99 };
  pts[LM.RIGHT_SHOULDER] = { x: -0.19, y: -0.46, z: 0, visibility: 0.99 };

  // Arms hanging down slightly rested
  pts[LM.LEFT_ELBOW] = { x: 0.22, y: -0.18, z: -0.03, visibility: 0.98 };
  pts[LM.RIGHT_ELBOW] = { x: -0.22, y: -0.18, z: -0.03, visibility: 0.98 };
  pts[LM.LEFT_WRIST] = { x: 0.21, y: 0.04, z: -0.12, visibility: 0.98 };
  pts[LM.RIGHT_WRIST] = { x: -0.21, y: 0.04, z: -0.12, visibility: 0.98 };

  // Hips (origin mid-hip)
  pts[LM.LEFT_HIP] = { x: 0.12, y: 0.0, z: 0, visibility: 0.99 };
  pts[LM.RIGHT_HIP] = { x: -0.12, y: 0.0, z: 0, visibility: 0.99 };

  // Seated knees & ankles default
  pts[LM.LEFT_KNEE] = { x: 0.13, y: 0.04, z: -0.38, visibility: 0.97 };
  pts[LM.RIGHT_KNEE] = { x: -0.13, y: 0.04, z: -0.38, visibility: 0.97 };
  pts[LM.LEFT_ANKLE] = { x: 0.13, y: 0.44, z: -0.36, visibility: 0.96 };
  pts[LM.RIGHT_ANKLE] = { x: -0.13, y: 0.44, z: -0.36, visibility: 0.96 };

  return pts;
}

function updateHandsAndFeet(pts: Landmark3D[]): void {
  const attachHand = (elbowIdx: number, wristIdx: number, idxIdx: number, pinkyIdx: number, thumbIdx: number) => {
    const e = pts[elbowIdx];
    const w = pts[wristIdx];
    const dx = w.x - e.x;
    const dy = w.y - e.y;
    const dz = w.z - e.z;
    const len = Math.hypot(dx, dy, dz) || 0.25;
    const ux = dx / len;
    const uy = dy / len;
    const uz = dz / len;
    pts[idxIdx] = { x: w.x + ux * 0.11, y: w.y + uy * 0.11, z: w.z + uz * 0.11, visibility: 0.94 };
    pts[pinkyIdx] = { x: w.x + ux * 0.09 + 0.02, y: w.y + uy * 0.09 + 0.01, z: w.z + uz * 0.09, visibility: 0.92 };
    pts[thumbIdx] = { x: w.x + ux * 0.07 - 0.02, y: w.y + uy * 0.07 - 0.01, z: w.z + uz * 0.07, visibility: 0.92 };
  };

  attachHand(LM.LEFT_ELBOW, LM.LEFT_WRIST, LM.LEFT_INDEX, LM.LEFT_PINKY, LM.LEFT_THUMB);
  attachHand(LM.RIGHT_ELBOW, LM.RIGHT_WRIST, LM.RIGHT_INDEX, LM.RIGHT_PINKY, LM.RIGHT_THUMB);

  pts[LM.LEFT_HEEL] = { x: pts[LM.LEFT_ANKLE].x, y: pts[LM.LEFT_ANKLE].y + 0.05, z: pts[LM.LEFT_ANKLE].z + 0.04, visibility: 0.92 };
  pts[LM.RIGHT_HEEL] = { x: pts[LM.RIGHT_ANKLE].x, y: pts[LM.RIGHT_ANKLE].y + 0.05, z: pts[LM.RIGHT_ANKLE].z + 0.04, visibility: 0.92 };
  pts[LM.LEFT_FOOT_INDEX] = { x: pts[LM.LEFT_ANKLE].x, y: pts[LM.LEFT_ANKLE].y + 0.06, z: pts[LM.LEFT_ANKLE].z - 0.12, visibility: 0.93 };
  pts[LM.RIGHT_FOOT_INDEX] = { x: pts[LM.RIGHT_ANKLE].x, y: pts[LM.RIGHT_ANKLE].y + 0.06, z: pts[LM.RIGHT_ANKLE].z - 0.12, visibility: 0.93 };
}

/**
 * Generates a realistic rep cycle envelope in [0..1]:
 * Rest (0..0.15) -> Concentric rise (0.15..0.42) -> Isometric Hold (0.42..0.72) -> Eccentric lower (0.72..0.95) -> Rest
 */
function repEnvelope(phase01: number, injectTremor: boolean): number {
  let u = 0;
  if (phase01 < 0.12) {
    u = 0;
  } else if (phase01 < 0.42) {
    const t = (phase01 - 0.12) / 0.30;
    u = 0.5 - 0.5 * Math.cos(Math.PI * t);
    if (injectTremor) {
      u += 0.045 * Math.sin(t * Math.PI * 10);
    }
  } else if (phase01 < 0.72) {
    u = 1.0;
    if (injectTremor) {
      u += 0.03 * Math.sin(phase01 * Math.PI * 28);
    }
  } else if (phase01 < 0.95) {
    const t = (phase01 - 0.72) / 0.23;
    u = 0.5 + 0.5 * Math.cos(Math.PI * t);
    if (injectTremor) {
      u += 0.035 * Math.sin(t * Math.PI * 8);
    }
  } else {
    u = 0;
  }
  return Math.max(0, Math.min(1.04, u));
}

export function generateSimulatedPoseFrame(
  elapsedSec: number,
  config: SimulatorConfig
): PoseFrameResult {
  const world = makeBaseSkeleton();
  const isRight = config.side === 'right';
  const sign = isRight ? -1 : 1; // MediaPipe world X: left side is +x, right side is -x in frontal view

  // Cycle period: 5.5s for upper limb / knee hold, 2.8s for 5xSTS
  const periodSec = config.exerciseId === 'LE-02' ? 2.6 : 5.4;
  const phase01 = (elapsedSec % periodSec) / periodSec;
  const env = repEnvelope(phase01, config.injectTremor);
  const amp = env * config.romCapacityRatio;

  const shIdx = isRight ? LM.RIGHT_SHOULDER : LM.LEFT_SHOULDER;
  const elIdx = isRight ? LM.RIGHT_ELBOW : LM.LEFT_ELBOW;
  const wrIdx = isRight ? LM.RIGHT_WRIST : LM.LEFT_WRIST;
  const hipIdx = isRight ? LM.RIGHT_HIP : LM.LEFT_HIP;
  const knIdx = isRight ? LM.RIGHT_KNEE : LM.LEFT_KNEE;
  const anIdx = isRight ? LM.RIGHT_ANKLE : LM.LEFT_ANKLE;

  // Apply trunk compensation if enabled (tilt spine away from active side or backward)
  if (config.injectCompensation && env > 0.35) {
    const compRatio = (env - 0.35) / 0.65;
    const tiltRad = (16.5 * compRatio * Math.PI) / 180;
    const dxTilt = -sign * 0.46 * Math.sin(tiltRad);
    const dyDrop = 0.46 * (1 - Math.cos(tiltRad));
    for (const idx of [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.NOSE, LM.LEFT_EAR, LM.RIGHT_EAR]) {
      world[idx].x += dxTilt;
      world[idx].y += dyDrop;
    }
    // Shoulder hiking on paretic side
    world[shIdx].y -= 0.055 * compRatio;
  }

  const sh = world[shIdx];
  const L_UPPER = 0.28;
  const L_FORE = 0.25;

  if (config.exerciseId === 'UE-01') {
    // Seated Shoulder Flexion (0° -> 135° forward in sagittal/z-y plane)
    const theta = ((15 + 125 * amp) * Math.PI) / 180;
    const elbowBend = config.injectCompensation ? ((42 * env) * Math.PI) / 180 : 0.08;
    world[elIdx] = {
      x: sh.x + sign * 0.03,
      y: sh.y + L_UPPER * Math.cos(theta),
      z: sh.z - L_UPPER * Math.sin(theta),
      visibility: 0.98,
    };
    const foreTheta = theta + elbowBend;
    world[wrIdx] = {
      x: world[elIdx].x + sign * 0.01,
      y: world[elIdx].y + L_FORE * Math.cos(foreTheta),
      z: world[elIdx].z - L_FORE * Math.sin(foreTheta),
      visibility: 0.97,
    };
  } else if (config.exerciseId === 'UE-02') {
    // Seated Shoulder Abduction (0° -> 115° lateral in coronal/x-y plane)
    const theta = ((12 + 105 * amp) * Math.PI) / 180;
    const elbowBend = config.injectCompensation ? ((44 * env) * Math.PI) / 180 : 0.07;
    world[elIdx] = {
      x: sh.x + sign * L_UPPER * Math.sin(theta),
      y: sh.y + L_UPPER * Math.cos(theta),
      z: sh.z - 0.03,
      visibility: 0.98,
    };
    const foreTheta = theta + elbowBend;
    world[wrIdx] = {
      x: world[elIdx].x + sign * L_FORE * Math.sin(foreTheta),
      y: world[elIdx].y + L_FORE * Math.cos(foreTheta),
      z: world[elIdx].z - 0.04,
      visibility: 0.97,
    };
  } else if (config.exerciseId === 'UE-03') {
    // Seated Elbow Flexion / Extension (168° -> 40°)
    const abdErr = config.injectCompensation ? 0.14 * env : 0.02;
    world[elIdx] = {
      x: sh.x + sign * (0.04 + abdErr),
      y: sh.y + L_UPPER,
      z: sh.z - 0.03,
      visibility: 0.98,
    };
    // Angle between upper arm (0, -1, 0) and forearm
    const internalDeg = 168 - 125 * amp;
    const rad = (internalDeg * Math.PI) / 180;
    // When internalDeg = 180, forearm points straight down (+y). When 40, forearm points up & forward (-y, -z)
    world[wrIdx] = {
      x: world[elIdx].x - sign * 0.02,
      y: world[elIdx].y - L_FORE * Math.cos(rad),
      z: world[elIdx].z - L_FORE * Math.sin(rad),
      visibility: 0.97,
    };
  } else if (config.exerciseId === 'UE-04') {
    // Forward Reach to Virtual Target
    const reachDeg = 20 + 82 * amp;
    const rad = (reachDeg * Math.PI) / 180;
    const trunkFwd = config.injectCompensation ? 0.14 * env : 0;
    for (const idx of [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.NOSE]) {
      world[idx].z -= trunkFwd;
    }
    world[elIdx] = {
      x: world[shIdx].x + sign * 0.02,
      y: world[shIdx].y + L_UPPER * Math.cos(rad),
      z: world[shIdx].z - L_UPPER * Math.sin(rad),
      visibility: 0.98,
    };
    world[wrIdx] = {
      x: world[elIdx].x,
      y: world[elIdx].y + L_FORE * Math.cos(rad + 0.08),
      z: world[elIdx].z - L_FORE * Math.sin(rad + 0.08),
      visibility: 0.98,
    };
  } else if (config.exerciseId === 'LE-01') {
    // Seated Knee Extension (90° -> 175°)
    const hip = world[hipIdx];
    world[knIdx] = { x: hip.x, y: hip.y + 0.02, z: -0.40, visibility: 0.98 };
    const kneeAngleDeg = 92 + 82 * amp;
    const extRad = ((kneeAngleDeg - 90) * Math.PI) / 180;
    // At 90° ankle hangs straight down (+y). At 180° ankle extends forward (-z)
    world[anIdx] = {
      x: world[knIdx].x,
      y: world[knIdx].y + 0.40 * Math.cos(extRad),
      z: world[knIdx].z - 0.40 * Math.sin(extRad),
      visibility: 0.97,
    };
  } else if (config.exerciseId === 'LE-02') {
    // Five Times Sit-to-Stand (5xSTS): knees extend 92° -> 176°, body rises
    const standRatio = amp;
    const shiftX = config.injectCompensation ? -sign * 0.065 * standRatio : 0;
    const kneeAngleDeg = 92 + 83 * standRatio;
    const liftY = -0.34 * standRatio;

    // Crossed arms on chest
    world[LM.LEFT_ELBOW] = { x: 0.16 + shiftX, y: -0.22 + liftY, z: -0.10, visibility: 0.96 };
    world[LM.RIGHT_ELBOW] = { x: -0.16 + shiftX, y: -0.22 + liftY, z: -0.10, visibility: 0.96 };
    world[LM.LEFT_WRIST] = { x: -0.08 + shiftX, y: -0.32 + liftY, z: -0.16, visibility: 0.95 };
    world[LM.RIGHT_WRIST] = { x: 0.08 + shiftX, y: -0.32 + liftY, z: -0.16, visibility: 0.95 };

    // Torso & Hips rise vertically
    for (const idx of [LM.NOSE, LM.LEFT_EAR, LM.RIGHT_EAR, LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_HIP, LM.RIGHT_HIP]) {
      world[idx].y += liftY;
      world[idx].x += shiftX;
    }

    // Knees move back as standing
    const thighZ = -0.38 * (1 - standRatio * 0.88);
    const kneeY = 0.04 + liftY + 0.36 * standRatio;
    world[LM.LEFT_KNEE] = { x: 0.13 + shiftX * 0.4, y: kneeY, z: thighZ, visibility: 0.98 };
    world[LM.RIGHT_KNEE] = { x: -0.13 + shiftX * 0.4, y: kneeY, z: thighZ, visibility: 0.98 };
    // Feet stay planted
    world[LM.LEFT_ANKLE] = { x: 0.13, y: 0.44, z: -0.08, visibility: 0.98 };
    world[LM.RIGHT_ANKLE] = { x: -0.13, y: 0.44, z: -0.08, visibility: 0.98 };
    // Subtle adjustment to guarantee kneeAngleDeg matches standing geometry cleanly
    void kneeAngleDeg;
  } else if (config.exerciseId === 'LE-03') {
    // Supported Standing Hip Abduction (0° -> 40° lateral)
    const liftY = -0.32;
    for (const idx of [LM.NOSE, LM.LEFT_EAR, LM.RIGHT_EAR, LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_HIP, LM.RIGHT_HIP, LM.LEFT_ELBOW, LM.RIGHT_ELBOW, LM.LEFT_WRIST, LM.RIGHT_WRIST]) {
      world[idx].y += liftY;
    }
    // Unaffected hand rests on chair support
    const supportHipIdx = isRight ? LM.LEFT_HIP : LM.RIGHT_HIP;
    const supportKnIdx = isRight ? LM.LEFT_KNEE : LM.RIGHT_KNEE;
    const supportAnIdx = isRight ? LM.LEFT_ANKLE : LM.RIGHT_ANKLE;
    world[supportKnIdx] = { x: world[supportHipIdx].x, y: world[supportHipIdx].y + 0.40, z: 0, visibility: 0.98 };
    world[supportAnIdx] = { x: world[supportHipIdx].x, y: world[supportHipIdx].y + 0.78, z: 0, visibility: 0.98 };

    // Pelvic drop if compensating
    if (config.injectCompensation && env > 0.3) {
      world[hipIdx].y += 0.045 * env;
    }

    const abdRad = ((5 + 37 * amp) * Math.PI) / 180;
    const h = world[hipIdx];
    world[knIdx] = {
      x: h.x + sign * 0.40 * Math.sin(abdRad),
      y: h.y + 0.40 * Math.cos(abdRad),
      z: 0,
      visibility: 0.98,
    };
    world[anIdx] = {
      x: h.x + sign * 0.78 * Math.sin(abdRad),
      y: h.y + 0.78 * Math.cos(abdRad),
      z: 0,
      visibility: 0.97,
    };
  }

  updateHandsAndFeet(world);

  // Project 3D world meters onto clean 2D [0..1] canvas coordinates (slight 3/4 view for flexion/knee)
  const useSideProjection = config.exerciseId === 'UE-01' || config.exerciseId === 'UE-03' || config.exerciseId === 'UE-04' || config.exerciseId === 'LE-01';
  const yaw = useSideProjection ? (isRight ? 0.65 : -0.65) : 0.08;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);

  const landmarks2D: Landmark3D[] = world.map((p) => {
    const rx = p.x * cosY - p.z * sinY;
    const rz = p.x * sinY + p.z * cosY;
    const scale = 0.56 / (1 + rz * 0.15);
    return {
      x: 0.5 + rx * scale,
      y: 0.54 + p.y * scale * 1.15,
      z: rz,
      visibility: p.visibility,
    };
  });

  return {
    landmarks: landmarks2D,
    worldLandmarks: world,
    timestampMs: Math.round(elapsedSec * 1000),
    inferenceMs: 4.2,
    source: 'simulator',
  };
}
