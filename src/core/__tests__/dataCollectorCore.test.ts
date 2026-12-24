import { describe, expect, it } from 'vitest';
import { LM } from '../../ai/poseEngine';
import { NUM_FEATURES, SEQUENCE_LENGTH, type Landmark3D } from '../../types/dataset';
import {
  buildNeutralCalibration,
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
