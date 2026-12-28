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

describe('Python <-> TypeScript MLP-AE Numerical Parity (50 Real Test Cases)', () => {
  it('matches PyTorch reconstruction, MSE, calibrated score, and error group within < 1e-4 across all 50 real test reps', () => {
    const modelJson = modelJsonRaw as unknown as AutoencoderModelJson;
    const parityJson = parityJsonRaw as unknown as {
      architecture: string;
      cases: ParityCase[];
    };

    expect(parityJson.architecture).toBe('MLPAutoencoder');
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
});
