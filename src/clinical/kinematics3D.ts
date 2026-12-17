/**
 * 3D Clinical Kinematics & Biomechanical Compensation Calculations.
 * Operates on MediaPipe 3D metric worldLandmarks (in meters, origin at mid-hip).
 */

import { LM } from '../ai/poseEngine';
import type {
  AffectedSide,
  CompensationEvent,
  CompensationSnapshot,
  ExerciseDefinition,
  ExerciseId,
  Landmark3D,
} from '../types/rehab';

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

/**
 * Computes the 3D angle (0..180 degrees) at vertex B formed by vectors BA and BC.
 */
export function calculateAngle3D(a: Landmark3D, b: Landmark3D, c: Landmark3D): number {
  const ux = a.x - b.x;
  const uy = a.y - b.y;
  const uz = a.z - b.z;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  const vz = c.z - b.z;

  const magU = Math.hypot(ux, uy, uz);
  const magV = Math.hypot(vx, vy, vz);
  if (magU < 1e-6 || magV < 1e-6) return 0;

  const dot = ux * vx + uy * vy + uz * vz;
  const cos = Math.max(-1, Math.min(1, dot / (magU * magV)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Angle of 3D torso axis (midHip -> midShoulder) against upright vertical axis (0, -1, 0).
 * Captures both forward/backward lean (sagittal) and sideways trunk tilt (coronal).
 */
export function calculateTrunkTiltDeg(world: Landmark3D[]): number {
  const midHip = midpoint3D(world[LM.LEFT_HIP], world[LM.RIGHT_HIP]);
  const midShoulder = midpoint3D(world[LM.LEFT_SHOULDER], world[LM.RIGHT_SHOULDER]);

  const tx = midShoulder.x - midHip.x;
  const ty = midShoulder.y - midHip.y; // negative = upward in MediaPipe coordinates
  const tz = midShoulder.z - midHip.z;
  const mag = Math.hypot(tx, ty, tz);
  if (mag < 1e-5) return 0;

  // Dot product with upward unit vector (0, -1, 0) is simply -ty
  const cos = Math.max(-1, Math.min(1, -ty / mag));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Shoulder Hiking (Scapular Elevation) on the active side compared to contralateral shoulder,
 * normalized as % of torso length so it is scale-invariant across patients.
 */
export function calculateShoulderHikePct(world: Landmark3D[], side: AffectedSide): number {
  const midHip = midpoint3D(world[LM.LEFT_HIP], world[LM.RIGHT_HIP]);
  const midShoulder = midpoint3D(world[LM.LEFT_SHOULDER], world[LM.RIGHT_SHOULDER]);
  const torsoLen = Math.max(0.25, distance3D(midHip, midShoulder));

  const activeSh = world[side === 'right' ? LM.RIGHT_SHOULDER : LM.LEFT_SHOULDER];
  const otherSh = world[side === 'right' ? LM.LEFT_SHOULDER : LM.RIGHT_SHOULDER];

  // In MediaPipe, smaller y = higher upward. Positive delta means active shoulder hiked upward.
  const elevationMeters = otherSh.y - activeSh.y;
  return Math.max(0, (elevationMeters / torsoLen) * 100);
}

/**
 * Pelvic Drop (Trendelenburg sign) in coronal plane (degrees from horizontal).
 */
export function calculatePelvicDropDeg(world: Landmark3D[]): number {
  const lh = world[LM.LEFT_HIP];
  const rh = world[LM.RIGHT_HIP];
  const dx = Math.abs(lh.x - rh.x);
  const dy = Math.abs(lh.y - rh.y);
  if (dx < 1e-4) return 0;
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

/**
 * Bilateral weight-bearing asymmetry (%) during Sit-to-Stand:
 * Lateral offset of mid-hip center relative to mid-ankle center, normalized by half-stance width.
 */
export function calculateLateralWeightShiftPct(world: Landmark3D[]): number {
  const midHipX = (world[LM.LEFT_HIP].x + world[LM.RIGHT_HIP].x) / 2;
  const leftAnkleX = world[LM.LEFT_ANKLE].x;
  const rightAnkleX = world[LM.RIGHT_ANKLE].x;
  const midAnkleX = (leftAnkleX + rightAnkleX) / 2;
  const halfStance = Math.max(0.10, Math.abs(leftAnkleX - rightAnkleX) / 2);
  return Math.min(100, (Math.abs(midHipX - midAnkleX) / halfStance) * 100);
}

/**
 * Evaluates all clinical compensation checks for the active exercise.
 */
export function evaluateCompensations(
  exercise: ExerciseDefinition,
  side: AffectedSide,
  world: Landmark3D[]
): CompensationSnapshot {
  const trunkTiltDeg = calculateTrunkTiltDeg(world);
  const shoulderHikeRatio = calculateShoulderHikePct(world, side);
  const pelvicDropDeg = calculatePelvicDropDeg(world);
  const lateralWeightShiftPct = calculateLateralWeightShiftPct(world);

  const shIdx = side === 'right' ? LM.RIGHT_SHOULDER : LM.LEFT_SHOULDER;
  const elIdx = side === 'right' ? LM.RIGHT_ELBOW : LM.LEFT_ELBOW;
  const wrIdx = side === 'right' ? LM.RIGHT_WRIST : LM.LEFT_WRIST;
  const elbowAngle = calculateAngle3D(world[shIdx], world[elIdx], world[wrIdx]);
  const elbowFlexionDiffDeg = Math.max(0, 180 - elbowAngle);

  const warnings: CompensationEvent[] = [];
  let penalty = 0;

  // 1. Trunk lean / tilt check
  if (trunkTiltDeg > exercise.thresholds.maxTrunkTiltDeg) {
    const excess = trunkTiltDeg - exercise.thresholds.maxTrunkTiltDeg;
    penalty += Math.min(45, excess * 3.2);
    warnings.push({
      type: 'trunk_lean',
      labelVi: `Nghiêng/ngả thân mình (${trunkTiltDeg.toFixed(0)}° > ${exercise.thresholds.maxTrunkTiltDeg}°)` ,
      value: trunkTiltDeg,
      threshold: exercise.thresholds.maxTrunkTiltDeg,
      unit: '°',
      severity: excess > 7 ? 'danger' : 'warning',
    });
  }

  // 2. Shoulder hiking check (Upper-limb exercises)
  if (exercise.category === 'upper' && shoulderHikeRatio > exercise.thresholds.maxShoulderHikePct) {
    const excess = shoulderHikeRatio - exercise.thresholds.maxShoulderHikePct;
    penalty += Math.min(30, excess * 3.5);
    warnings.push({
      type: 'shoulder_hike',
      labelVi: `Nhún đai vai bù trừ (+${shoulderHikeRatio.toFixed(1)}%)`,
      value: shoulderHikeRatio,
      threshold: exercise.thresholds.maxShoulderHikePct,
      unit: '%',
      severity: excess > 5 ? 'danger' : 'warning',
    });
  }

  // 3. Elbow flexor synergy coupling (UE-01, UE-02, UE-04 require straight elbow)
  if (
    exercise.thresholds.maxElbowSynergyDeg < 150 &&
    elbowFlexionDiffDeg > exercise.thresholds.maxElbowSynergyDeg
  ) {
    const excess = elbowFlexionDiffDeg - exercise.thresholds.maxElbowSynergyDeg;
    penalty += Math.min(25, excess * 1.4);
    warnings.push({
      type: 'elbow_synergy',
      labelVi: `Co gấp khuỷu đồng vận (${elbowFlexionDiffDeg.toFixed(0)}°)`,
      value: elbowFlexionDiffDeg,
      threshold: exercise.thresholds.maxElbowSynergyDeg,
      unit: '°',
      severity: excess > 18 ? 'danger' : 'warning',
    });
  }

  // 4. Pelvic drop / Trendelenburg sign (LE-03)
  if (exercise.id === 'LE-03' && pelvicDropDeg > exercise.thresholds.maxPelvicDropDeg) {
    const excess = pelvicDropDeg - exercise.thresholds.maxPelvicDropDeg;
    penalty += Math.min(35, excess * 4.0);
    warnings.push({
      type: 'pelvic_drop',
      labelVi: `Sụp khung chậu (${pelvicDropDeg.toFixed(1)}°)`,
      value: pelvicDropDeg,
      threshold: exercise.thresholds.maxPelvicDropDeg,
      unit: '°',
      severity: excess > 5 ? 'danger' : 'warning',
    });
  }

  // 5. Bilateral weight shift asymmetry (LE-02 5xSTS)
  if (exercise.id === 'LE-02' && lateralWeightShiftPct > exercise.thresholds.maxWeightShiftPct) {
    const excess = lateralWeightShiftPct - exercise.thresholds.maxWeightShiftPct;
    penalty += Math.min(40, excess * 1.8);
    warnings.push({
      type: 'asymmetric_shift',
      labelVi: `Dồn tải lệch chân lành (${lateralWeightShiftPct.toFixed(0)}%)`,
      value: lateralWeightShiftPct,
      threshold: exercise.thresholds.maxWeightShiftPct,
      unit: '%',
      severity: excess > 12 ? 'danger' : 'warning',
    });
  }

  const compensationScore = Math.max(0, Math.min(100, Math.round(100 - penalty)));
  return {
    trunkTiltDeg: Number(trunkTiltDeg.toFixed(1)),
    shoulderHikeRatio: Number(shoulderHikeRatio.toFixed(1)),
    elbowFlexionDiffDeg: Number(elbowFlexionDiffDeg.toFixed(1)),
    pelvicDropDeg: Number(pelvicDropDeg.toFixed(1)),
    lateralWeightShiftPct: Number(lateralWeightShiftPct.toFixed(1)),
    isCompensating: warnings.length > 0,
    compensationScore,
    activeWarnings: warnings,
  };
}

export interface PrimaryJointMeasurement {
  rawAngleDeg: number;
  excursionDeg: number;
  endpoint3D: Landmark3D;
  framingOk: boolean;
  framingMessageVi: string;
  goniometer: {
    vertex: Landmark3D;
    p1: Landmark3D;
    p2: Landmark3D;
    angleDeg: number;
    label: string;
  };
  virtualTarget?: { x: number; y: number; radius: number; hit: boolean };
}

/**
 * Extracts primary joint angle, effective ROM excursion, endpoint trajectory point,
 * and 2D goniometer geometry for each of the 7 clinical exercises.
 */
export function measureExerciseJoint(
  exerciseId: ExerciseId,
  side: AffectedSide,
  world: Landmark3D[],
  lm2D: Landmark3D[]
): PrimaryJointMeasurement {
  const isR = side === 'right';
  const sh = isR ? LM.RIGHT_SHOULDER : LM.LEFT_SHOULDER;
  const el = isR ? LM.RIGHT_ELBOW : LM.LEFT_ELBOW;
  const wr = isR ? LM.RIGHT_WRIST : LM.LEFT_WRIST;
  const hip = isR ? LM.RIGHT_HIP : LM.LEFT_HIP;
  const kn = isR ? LM.RIGHT_KNEE : LM.LEFT_KNEE;
  const an = isR ? LM.RIGHT_ANKLE : LM.LEFT_ANKLE;

  const checkVisible = (indices: number[]): { ok: boolean; msg: string } => {
    const missing = indices.filter((i) => (world[i]?.visibility ?? 0) < 0.45);
    if (missing.length > 0) {
      return {
        ok: false,
        msg: 'Chưa thấy đủ các khớp cần đo — hãy lùi xa camera thêm 30–50 cm hoặc tăng ánh sáng.',
      };
    }
    return { ok: true, msg: 'Khung hình đạt chuẩn đo 3D' };
  };

  if (exerciseId === 'UE-01' || exerciseId === 'UE-02') {
    const vis = checkVisible([hip, sh, el, wr]);
    const angle = calculateAngle3D(world[hip], world[sh], world[el]);
    return {
      rawAngleDeg: angle,
      excursionDeg: angle,
      endpoint3D: world[wr],
      framingOk: vis.ok,
      framingMessageVi: vis.msg,
      goniometer: {
        vertex: lm2D[sh],
        p1: lm2D[hip],
        p2: lm2D[el],
        angleDeg: angle,
        label: exerciseId === 'UE-01' ? 'Gập vai' : 'Dang vai',
      },
    };
  }

  if (exerciseId === 'UE-03') {
    const vis = checkVisible([sh, el, wr]);
    const internalAngle = calculateAngle3D(world[sh], world[el], world[wr]);
    // Excursion from straight arm (175° -> 0° flexion; 35° -> 140° flexion)
    const flexionExcursion = Math.max(0, 175 - internalAngle);
    return {
      rawAngleDeg: internalAngle,
      excursionDeg: flexionExcursion,
      endpoint3D: world[wr],
      framingOk: vis.ok,
      framingMessageVi: vis.msg,
      goniometer: {
        vertex: lm2D[el],
        p1: lm2D[sh],
        p2: lm2D[wr],
        angleDeg: flexionExcursion,
        label: 'Gập khuỷu',
      },
    };
  }

  if (exerciseId === 'UE-04') {
    const vis = checkVisible([hip, sh, el, wr]);
    const reachAngle = calculateAngle3D(world[hip], world[sh], world[wr]);
    // Place virtual circular target in front of the active shoulder in 2D image coordinates
    const sh2D = lm2D[sh];
    const wr2D = lm2D[wr];
    const dirX = isR ? -0.22 : 0.22;
    const targetX = Math.max(0.12, Math.min(0.88, sh2D.x + dirX));
    const targetY = Math.max(0.18, Math.min(0.75, sh2D.y - 0.02));
    const dist2D = Math.hypot(wr2D.x - targetX, wr2D.y - targetY);
    return {
      rawAngleDeg: reachAngle,
      excursionDeg: reachAngle,
      endpoint3D: world[wr],
      framingOk: vis.ok,
      framingMessageVi: vis.msg,
      goniometer: {
        vertex: lm2D[sh],
        p1: lm2D[hip],
        p2: lm2D[wr],
        angleDeg: reachAngle,
        label: 'Vươn tay',
      },
      virtualTarget: {
        x: targetX,
        y: targetY,
        radius: 0.058,
        hit: dist2D <= 0.085 || reachAngle >= 85,
      },
    };
  }

  if (exerciseId === 'LE-01') {
    const vis = checkVisible([hip, kn, an]);
    const kneeAngle = calculateAngle3D(world[hip], world[kn], world[an]);
    return {
      rawAngleDeg: kneeAngle,
      excursionDeg: kneeAngle,
      endpoint3D: world[an],
      framingOk: vis.ok,
      framingMessageVi: vis.msg,
      goniometer: {
        vertex: lm2D[kn],
        p1: lm2D[hip],
        p2: lm2D[an],
        angleDeg: kneeAngle,
        label: 'Duỗi gối',
      },
    };
  }

  if (exerciseId === 'LE-02') {
    // 5xSTS: bilateral knee extension average
    const vis = checkVisible([LM.LEFT_HIP, LM.RIGHT_HIP, LM.LEFT_KNEE, LM.RIGHT_KNEE, LM.LEFT_ANKLE, LM.RIGHT_ANKLE]);
    const leftKnee = calculateAngle3D(world[LM.LEFT_HIP], world[LM.LEFT_KNEE], world[LM.LEFT_ANKLE]);
    const rightKnee = calculateAngle3D(world[LM.RIGHT_HIP], world[LM.RIGHT_KNEE], world[LM.RIGHT_ANKLE]);
    const avgKnee = (leftKnee + rightKnee) / 2;
    return {
      rawAngleDeg: avgKnee,
      excursionDeg: avgKnee,
      endpoint3D: midpoint3D(world[LM.LEFT_HIP], world[LM.RIGHT_HIP]),
      framingOk: vis.ok,
      framingMessageVi: vis.msg,
      goniometer: {
        vertex: lm2D[kn],
        p1: lm2D[hip],
        p2: lm2D[an],
        angleDeg: avgKnee,
        label: 'Đứng thẳng',
      },
    };
  }

  // LE-03: Supported Standing Hip Abduction
  const vis = checkVisible([LM.LEFT_HIP, LM.RIGHT_HIP, kn, an]);
  const hipPt = world[hip];
  // Vertical downward reference from hip
  const verticalDown: Landmark3D = { x: hipPt.x, y: hipPt.y + 0.5, z: hipPt.z };
  const hipAbdAngle = calculateAngle3D(verticalDown, hipPt, world[kn]);
  const verticalDown2D: Landmark3D = { x: lm2D[hip].x, y: Math.min(0.98, lm2D[hip].y + 0.25), z: lm2D[hip].z };
  return {
    rawAngleDeg: hipAbdAngle,
    excursionDeg: hipAbdAngle,
    endpoint3D: world[an],
    framingOk: vis.ok,
    framingMessageVi: vis.msg,
    goniometer: {
      vertex: lm2D[hip],
      p1: verticalDown2D,
      p2: lm2D[kn],
      angleDeg: hipAbdAngle,
      label: 'Dang hông',
    },
  };
}
