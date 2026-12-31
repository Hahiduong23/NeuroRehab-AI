import { describe, expect, it } from 'vitest';
import modelJsonRaw from '../../../public/models/rehab_autoencoder.json';
import parityJsonRaw from './parity_cases.json';
import {
  ConditionalAutoencoderEngine,
  type AutoencoderModelJson,
  type ErrorGroup,
} from '../autoencoderEngine';
import type { ExerciseId } from '../../types/dataset';

const EX_BY_INDEX: ExerciseId[] = ['UE-01', 'UE-02', 'UE-03', 'LE-01', 'LE-02', 'LE-03'];

interface ParityCase {
  caseIndex: number;
  exerciseIndex: number;
  input32x19: number[][];
  expectedMse: number;
  expectedNormRatio: number;
  expectedScorePct: number;
  expectedPredGroup: ErrorGroup;
  expectedFirstFrame: number[];
}

describe('Python <-> TypeScript Autoencoder Numerical Parity & Occlusion Invariance', () => {
  it('matches PyTorch reconstruction, MSE, calibrated score, and error group within < 1e-4 across all 50 real test reps', () => {
    const modelJson = modelJsonRaw as unknown as AutoencoderModelJson;
    const parityJson = parityJsonRaw as unknown as {
      architecture: string;
      cases: ParityCase[];
    };

    expect(parityJson.architecture).toBe(modelJson.architecture);
    expect(parityJson.cases.length).toBeGreaterThanOrEqual(50);

    const engine = new ConditionalAutoencoderEngine(modelJson);
    let maxMseDiff = 0;
    let maxFrameDiff = 0;
    let maxScoreDiff = 0;

    for (const c of parityJson.cases) {
      const exId = EX_BY_INDEX[c.exerciseIndex];
      const out = engine.evaluateMatrix32x19(c.input32x19, exId, 'right');

      const mseDiff = Math.abs(out.mse - c.expectedMse);
      const scoreDiff = Math.abs(out.techScorePct - c.expectedScorePct);
      maxMseDiff = Math.max(maxMseDiff, mseDiff);
      maxScoreDiff = Math.max(maxScoreDiff, scoreDiff);

      expect(mseDiff).toBeLessThan(1e-4);
      expect(scoreDiff).toBeLessThan(0.15); // techScorePct rounded to 1 decimal place
      expect(out.dominantErrorGroup).toBe(c.expectedPredGroup);

      for (let f = 0; f < 19; f++) {
        const fDiff = Math.abs(out.reconstructed32x19[0][f] - c.expectedFirstFrame[f]);
        maxFrameDiff = Math.max(maxFrameDiff, fDiff);
        expect(fDiff).toBeLessThan(1e-4);
      }
    }

    expect(maxMseDiff).toBeLessThan(1e-5);
    expect(maxFrameDiff).toBeLessThan(1e-4);
    expect(maxScoreDiff).toBeLessThan(0.1);
  });

  it('is 100% invariant to occluded hip/pelvis tilt & chair-height offset in LE-01 and monocular Z/leg noise in UE-02', () => {
    const modelJson = modelJsonRaw as unknown as AutoencoderModelJson;
    const parityJson = parityJsonRaw as unknown as { cases: ParityCase[] };
    const engine = new ConditionalAutoencoderEngine(modelJson);

    // LE-01 (index 3): scramble occluded other_knee (5), occluded hip-tilt (9), resting arms (0,1,4,8),
    // yaw-sensitive XZ (10,12,13,15), AND add a static +0.25 chair/camera height offset to mid_rel_y (11) & distal_rel_y (14)
    const le01Case = parityJson.cases.find((c) => c.exerciseIndex === 3)!;
    const le01Clean = engine.evaluateMatrix32x19(le01Case.input32x19, 'LE-01', 'right');
    const le01Occluded = le01Case.input32x19.map((row) => {
      const copy = [...row];
      copy[0] = 0.99;
      copy[1] = 0.1;
      copy[4] = 0.2;
      copy[5] = 0.95; // severe self-occlusion jump on resting leg
      copy[8] = 0.9;
      copy[9] = -1.2; // occluded hip/pelvis tilt at full knee extension
      copy[10] = -1.5;
      copy[11] += 0.25; // static chair-height / camera-pitch vertical shift
      copy[12] = 1.5;
      copy[13] = 1.8;
      copy[14] += 0.25; // static chair-height / camera-pitch vertical shift
      copy[15] = -1.8;
      return copy;
    });
    const le01Res = engine.evaluateMatrix32x19(le01Occluded, 'LE-01', 'right');
    expect(le01Res.mse).toBeCloseTo(le01Clean.mse, 10);
    expect(le01Res.techScorePct).toBe(le01Clean.techScorePct);

    // UE-02 (index 1): scramble out-of-frame legs (2,3,5,9), other_elbow (4),
    // monocular Z sagittal drift (7), over-sensitive X arc (10,13), and monocular Z (12,15)
    const ue02Case = parityJson.cases.find((c) => c.exerciseIndex === 1)!;
    const ue02Clean = engine.evaluateMatrix32x19(ue02Case.input32x19, 'UE-02', 'right');
    const ue02Noisy = ue02Case.input32x19.map((row) => {
      const copy = [...row];
      copy[2] = 0.9;
      copy[3] = 0.95;
      copy[4] = 0.2;
      copy[5] = 0.92;
      copy[7] = -0.8; // monocular Z sagittal drift when shoulder elevates at high abduction
      copy[9] = 1.2;
      copy[10] = -0.4;
      copy[12] = 1.1;
      copy[13] = -0.6;
      copy[15] = -1.4;
      return copy;
    });
    const ue02Res = engine.evaluateMatrix32x19(ue02Noisy, 'UE-02', 'right');
    expect(ue02Res.mse).toBe(ue02Clean.mse);
    expect(ue02Res.techScorePct).toBe(ue02Clean.techScorePct);
  });
});
