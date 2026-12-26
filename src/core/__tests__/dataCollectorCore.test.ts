import { describe, expect, it } from 'vitest';
import { LM } from '../../ai/poseEngine';
import { NUM_FEATURES, SEQUENCE_LENGTH, type Landmark3D } from '../../types/dataset';
import {
  buildNeutralCalibration,
  computeElbowFlexionAxial2D,
  computePrimaryExcursionDeg,
  extractFrameFeatures16,
  resampleMatrix,
} from '../features16';
import { AutoRepSegmenter } from '../repSegmenter';

function makeStandingOrSeatedPose(armDeg: number, pitchTiltDeg = 0, side: 'left' | 'right' = 'right'): Landmark3D[] {
  const pts: Landmark3D[] = Array.from({ length: 33 }, () => ({
    x: 0,
    y: 0,
    z: 0,
    visibility: 0.96,
  }));

  const pitchRad = (pitchTiltDeg * Math.PI) / 180;
  const torsoLen = 0.46;
  const shY = -torsoLen * Math.cos(pitchRad);
  const shZ = torsoLen * Math.sin(pitchRad);

  pts[LM.LEFT_HIP] = { x: 0.12, y: 0, z: 0, visibility: 0.99 };
  pts[LM.RIGHT_HIP] = { x: -0.12, y: 0, z: 0, visibility: 0.99 };
  pts[LM.LEFT_SHOULDER] = { x: 0.19, y: shY, z: shZ, visibility: 0.99 };
  pts[LM.RIGHT_SHOULDER] = { x: -0.19, y: shY, z: shZ, visibility: 0.99 };
  pts[LM.LEFT_ELBOW] = { x: 0.21, y: shY + 0.28, z: shZ, visibility: 0.97 };
  pts[LM.RIGHT_ELBOW] = { x: -0.21, y: shY + 0.28, z: shZ, visibility: 0.97 };
  pts[LM.LEFT_WRIST] = { x: 0.21, y: shY + 0.52, z: shZ, visibility: 0.96 };
  pts[LM.RIGHT_WRIST] = { x: -0.21, y: shY + 0.52, z: shZ, visibility: 0.96 };
  pts[LM.LEFT_KNEE] = { x: 0.13, y: 0.04, z: -0.38, visibility: 0.95 };
  pts[LM.RIGHT_KNEE] = { x: -0.13, y: 0.04, z: -0.38, visibility: 0.95 };
  pts[LM.LEFT_ANKLE] = { x: 0.13, y: 0.44, z: -0.36, visibility: 0.95 };
  pts[LM.RIGHT_ANKLE] = { x: -0.13, y: 0.44, z: -0.36, visibility: 0.95 };

  // Raise active arm forward by armDeg relative to torso
  const shIdx = side === 'right' ? LM.RIGHT_SHOULDER : LM.LEFT_SHOULDER;
  const elIdx = side === 'right' ? LM.RIGHT_ELBOW : LM.LEFT_ELBOW;
  const wrIdx = side === 'right' ? LM.RIGHT_WRIST : LM.LEFT_WRIST;
  const sh = pts[shIdx];
  const rad = (armDeg * Math.PI) / 180;
  pts[elIdx] = {
    x: sh.x,
    y: sh.y + 0.28 * Math.cos(rad),
    z: sh.z - 0.28 * Math.sin(rad),
    visibility: 0.98,
  };
  pts[wrIdx] = {
    x: sh.x,
    y: sh.y + 0.52 * Math.cos(rad),
    z: sh.z - 0.52 * Math.sin(rad),
    visibility: 0.97,
  };

  return pts;
}

describe('Auto-Zero Neutral Calibration & 16-Feature Invariance', () => {
  it('zeros out a 15-degree tilted laptop webcam so relative trunk tilt is ~0° at rest', () => {
    const restingFrames = Array.from({ length: 20 }, () => makeStandingOrSeatedPose(12, 15, 'right'));
    const calRes = buildNeutralCalibration(restingFrames, 'UE-01', 'right');
    expect(calRes.ok).toBe(true);
    if (!calRes.ok) return;

    const ext = extractFrameFeatures16(restingFrames[0], 'UE-01', 'right', calRes.calibration);
    expect(ext.features16).toHaveLength(NUM_FEATURES);
    expect(ext.relTrunkDeg).toBeLessThan(0.5);
    expect(Math.abs(ext.features16[7])).toBeLessThan(0.02); // rel_trunk_sagittal ~ 0
  });

  it('rejects calibration if the user moves wildly during the 2-second idle capture', () => {
    const movingFrames = Array.from({ length: 15 }, (_, i) =>
      makeStandingOrSeatedPose(15 + i * 5, 0, 'right')
    );
    const calRes = buildNeutralCalibration(movingFrames, 'UE-01', 'right');
    expect(calRes.ok).toBe(false);
  });

  it('resamples arbitrary-length feature sequences cleanly to 32 x 16', () => {
    const seq = Array.from({ length: 17 }, (_, i) => new Array(NUM_FEATURES).fill(i / 16));
    const resampled = resampleMatrix(seq, SEQUENCE_LENGTH);
    expect(resampled).toHaveLength(SEQUENCE_LENGTH);
    expect(resampled[0]).toHaveLength(NUM_FEATURES);
    expect(resampled[0][0]).toBeCloseTo(0, 4);
    expect(resampled[SEQUENCE_LENGTH - 1][0]).toBeCloseTo(1, 4);
  });

  it('attenuates monocular Z-depth bias on UE-03 so full front-facing elbow curl reaches >130°', () => {
    const world = makeStandingOrSeatedPose(10, 0, 'right');
    // Simulate front-facing full curl where wrist is near collarbone in X-Y but MediaPipe hallucinates -0.32m Z depth
    const sh = world[LM.RIGHT_SHOULDER];
    const el = { x: sh.x - 0.02, y: sh.y + 0.30, z: sh.z + 0.05, visibility: 0.98 };
    const wr = { x: el.x + 0.11, y: el.y - 0.25, z: el.z - 0.32, visibility: 0.98 };
    world[LM.RIGHT_ELBOW] = el;
    world[LM.RIGHT_WRIST] = wr;

    const flexDeg = computePrimaryExcursionDeg('UE-03', 'right', world);
    expect(flexDeg).toBeGreaterThan(130);
    expect(flexDeg).toBeLessThan(155);
  });

  it('aligns trunk lean to patient body-frame so leaning forward at 45° chair yaw produces ~0° lateral lean', () => {
    const yawDeg = 45;
    const yawRad = (yawDeg * Math.PI) / 180;
    const rotY = (pt: Landmark3D): Landmark3D => ({
      x: pt.x * Math.cos(yawRad) - pt.z * Math.sin(yawRad),
      y: pt.y,
      z: pt.x * Math.sin(yawRad) + pt.z * Math.cos(yawRad),
      visibility: pt.visibility,
    });

    const restFront = makeStandingOrSeatedPose(10, 0, 'right');
    const restRotated = restFront.map(rotY);
    const calRes = buildNeutralCalibration(
      Array.from({ length: 60 }, () => restRotated),
      'LE-02',
      'right'
    );
    expect(calRes.ok).toBe(true);
    if (!calRes.ok) return;
    expect(((calRes.calibration.bodyYawRad ?? 0) * 180) / Math.PI).toBeCloseTo(45, 0);

    // Lean straight forward 20° in patient body frame (-20° pitch) then rotate into 45° camera view
    const leanedForwardRotated = makeStandingOrSeatedPose(10, -20, 'right').map(rotY);
    const ext = extractFrameFeatures16(leanedForwardRotated, 'LE-02', 'right', calRes.calibration);
    const relLatDeg = ext.features16[6] * 45;
    const relSagDeg = ext.features16[7] * 45;
    expect(Math.abs(relLatDeg)).toBeLessThan(1.0);
    expect(relSagDeg).toBeLessThan(-18);
    expect(relSagDeg).toBeGreaterThan(-22);
  });

  it('decouples shoulder hike from lateral torso lean so leaning 15° does not cause fake shrug', () => {
    const rest = makeStandingOrSeatedPose(10, 0, 'right');
    const calRes = buildNeutralCalibration(
      Array.from({ length: 30 }, () => rest),
      'LE-03',
      'right'
    );
    expect(calRes.ok).toBe(true);
    if (!calRes.ok) return;

    // Rigidly rotate upper torso 15° laterally around mid-hip (no shoulder shrugging)
    const tiltRad = (15 * Math.PI) / 180;
    const tilted = rest.map((p) => ({ ...p }));
    for (const idx of [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER]) {
      const p = rest[idx];
      tilted[idx] = {
        x: p.x * Math.cos(tiltRad) - p.y * Math.sin(tiltRad),
        y: p.x * Math.sin(tiltRad) + p.y * Math.cos(tiltRad),
        z: p.z,
        visibility: p.visibility,
      };
    }
    const extTilt = extractFrameFeatures16(tilted, 'LE-03', 'right', calRes.calibration);
    expect(Math.abs(extTilt.features16[6] * 45)).toBeGreaterThan(13);
    expect(Math.abs(extTilt.features16[8])).toBeLessThan(0.03);

    // Real shrug: lift active (right) shoulder upward by 0.10m while spine stays straight
    const shrugged = rest.map((p) => ({ ...p }));
    shrugged[LM.RIGHT_SHOULDER] = {
      ...rest[LM.RIGHT_SHOULDER],
      y: rest[LM.RIGHT_SHOULDER].y - 0.10,
    };
    const extShrug = extractFrameFeatures16(shrugged, 'LE-03', 'right', calRes.calibration);
    expect(extShrug.features16[8]).toBeGreaterThan(0.5);
  });

  it('uses 3D hip width so 80° sideways profile does not amplify pelvis tilt noise', () => {
    const yawRad = (80 * Math.PI) / 180;
    const rotY = (pt: Landmark3D): Landmark3D => ({
      x: pt.x * Math.cos(yawRad) - pt.z * Math.sin(yawRad),
      y: pt.y,
      z: pt.x * Math.sin(yawRad) + pt.z * Math.cos(yawRad),
      visibility: pt.visibility,
    });
    const restSide = makeStandingOrSeatedPose(10, 0, 'right').map(rotY);
    const calRes = buildNeutralCalibration(
      Array.from({ length: 30 }, () => restSide),
      'LE-01',
      'right'
    );
    expect(calRes.ok).toBe(true);
    if (!calRes.ok) return;

    const noisyHip = restSide.map((p) => ({ ...p }));
    noisyHip[LM.LEFT_HIP] = { ...restSide[LM.LEFT_HIP], y: restSide[LM.LEFT_HIP].y + 0.01 };
    const ext = extractFrameFeatures16(noisyHip, 'LE-01', 'right', calRes.calibration);
    expect(Math.abs(ext.features16[9] * 30)).toBeLessThan(3.0);
  });

  it('ignores initial 0.5s settling motion and brief spikes during 5-second Auto-Zero capture', () => {
    // 150 frames (5s @ 30fps): first 12 frames settling at 35°, middle 138 frames steady at 14° with 2 glitch frames
    const steadyPose = makeStandingOrSeatedPose(14, 0, 'right');
    const expectedSteadyDeg = computePrimaryExcursionDeg('UE-01', 'right', steadyPose);
    const frames = Array.from({ length: 150 }, (_, i) => {
      if (i < 12) return makeStandingOrSeatedPose(35, 0, 'right');
      if (i === 70 || i === 110) return makeStandingOrSeatedPose(45, 0, 'right');
      return steadyPose;
    });
    const calRes = buildNeutralCalibration(frames, 'UE-01', 'right');
    expect(calRes.ok).toBe(true);
    if (!calRes.ok) return;
    expect(calRes.calibration.restPrimaryAngleDeg).toBeCloseTo(expectedSteadyDeg, 0);
  });

  it('measures full anatomical UE-03 elbow curl (140°–150°) via yaw-invariant 2D axial projection on real screenshot geometry', () => {
    // Exact normalized 16:9 pixel positions from user's real full-curl front-facing screenshot:
    const lm2D: Landmark3D[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 }));
    lm2D[LM.LEFT_SHOULDER] = { x: 0.48, y: 0.27, z: 0, visibility: 0.99 };
    lm2D[LM.RIGHT_SHOULDER] = { x: 0.68, y: 0.29, z: 0, visibility: 0.99 };
    lm2D[LM.LEFT_HIP] = { x: 0.45, y: 0.78, z: 0, visibility: 0.99 };
    lm2D[LM.RIGHT_HIP] = { x: 0.62, y: 0.80, z: 0, visibility: 0.99 };
    lm2D[LM.RIGHT_ELBOW] = { x: 0.665, y: 0.68, z: 0, visibility: 0.99 };
    lm2D[LM.RIGHT_WRIST] = { x: 0.56, y: 0.35, z: 0, visibility: 0.99 };

    const flexFull = computeElbowFlexionAxial2D(lm2D, 'right', 16 / 9, 0.54);
    expect(flexFull).toBeGreaterThan(142);
    expect(flexFull).toBeLessThan(152);

    // Check 90° horizontal curl pointing directly toward camera (wrist overlaps elbow in 2D):
    const lm90 = lm2D.map((p) => ({ ...p }));
    lm90[LM.RIGHT_WRIST] = { x: 0.65, y: 0.68, z: 0, visibility: 0.99 };
    const flex90 = computeElbowFlexionAxial2D(lm90, 'right', 16 / 9, 0.54);
    expect(flex90).toBeGreaterThan(85);
    expect(flex90).toBeLessThan(95);
  });
});

describe('AutoRepSegmenter (Pure Cycle Boundary Cutting)', () => {
  it('segments a complete shoulder flexion rep into a quality-checked 32x16 candidate', () => {
    const restFrames = Array.from({ length: 15 }, () => makeStandingOrSeatedPose(15, 10, 'right'));
    const cal = buildNeutralCalibration(restFrames, 'UE-01', 'right');
    expect(cal.ok).toBe(true);
    if (!cal.ok) return;

    const seg = new AutoRepSegmenter('UE-01', 'right', cal.calibration);
    let captured = null;

    // Simulate 0.5s rest -> 1.5s raise to 105° -> 1.0s hold -> 1.5s lower -> 0.5s rest at 30 FPS
    for (let i = 0; i < 150; i++) {
      const tMs = i * 33.33;
      const tSec = tMs / 1000;
      let angle = 15;
      if (tSec >= 0.5 && tSec < 2.0) {
        angle = 15 + 90 * ((tSec - 0.5) / 1.5);
      } else if (tSec >= 2.0 && tSec < 3.0) {
        angle = 105;
      } else if (tSec >= 3.0 && tSec < 4.5) {
        angle = 105 - 90 * ((tSec - 3.0) / 1.5);
      }
      const world = makeStandingOrSeatedPose(angle, 10, 'right');
      const out = seg.pushFrame({
        landmarks: world,
        worldLandmarks: world,
        timestampMs: tMs,
        inferenceMs: 5,
        source: 'webcam',
      });
      if (out.completedRep) captured = out.completedRep;
    }

    expect(captured).not.toBeNull();
    if (!captured) return;
    expect(captured.passedQuality).toBe(true);
    expect(captured.features32x16).toHaveLength(32);
    expect(captured.features32x16[0]).toHaveLength(16);
    expect(captured.angleCurve32).toHaveLength(32);
    expect(captured.rawWorldSequence).toHaveLength(32);
    // Torso reclined 10° + arm 105° from vertical -> true 3D Hip-Shoulder-Elbow angle = ~95°
    expect(captured.summary.peakAngleDeg).toBeGreaterThan(92);
    expect(captured.summary.peakAngleDeg).toBeLessThan(98);
    expect(captured.summary.maxRelTrunkDeg).toBeLessThan(1.0);
  });
});
