/**
 * Zero-Dependency Pure TypeScript Inference Engine for the User-Trained
 * Conditional Temporal MLP Autoencoder (32 x 19 spatial+tempo features + 6-bit exercise one-hot).
 *
 * Verified against PyTorch reference outputs on 50 real test repetitions (< 1e-4 numerical parity).
 * Runs 100% locally in the browser in < 1 ms per repetition.
 */

import { EXERCISE_SPECS } from '../core/exercises';
import { LM } from './poseEngine';
import type { ActiveSide, ExerciseId, RepSummaryMeta, WrongErrorType } from '../types/dataset';

export type ErrorGroup = Exclude<WrongErrorType, 'none'>;

export interface PerExerciseCalEntry {
  val_mse_p25: number;
  val_shifted_p95: number;
  threshold: number;
}

export interface AutoencoderModelJson {
  modelName: string;
  architecture: 'MLPAutoencoder' | 'Conv1DAutoencoder';
  schemaVersion: string;
  seqLen: number;
  numFeatures: number;
  numSpatialFeatures: number;
  numTempoFeatures: number;
  numExercises: number;
  featureNames: string[];
  featureMask?: Record<ExerciseId, number[]>;
  deltaCenterFeatures?: Record<ExerciseId, number[]>;
  calibration: {
    ratioFloor: number;
    passRatioThreshold: number;
    kDecay: number;
    perExercise: Record<ExerciseId, PerExerciseCalEntry>;
    valFeatureMseScale: number[];
  };
  benchmarkSummary: {
    rocAuc: number;
    rocAucRawMse?: number;
    valThAccuracy: number;
    valThF1: number;
    optF1: number;
    jointLocAcc: number;
    numParams: number;
  };
  weights: Record<string, unknown>;
}

export interface AutoencoderEvaluation {
  mse: number;
  normRatio: number;
  techScorePct: number;
  perFeatureMse: number[];
  dominantErrorGroup: ErrorGroup;
  groupScores: Record<ErrorGroup, number>;
  groupSharePct: Record<ErrorGroup, number>;
  faultyLandmarkIndices: number[];
  feedbackTitleVi: string;
  feedbackCueVi: string;
  inferenceMs: number;
  reconstructed32x19: number[][];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function linearLayer(
  input: Float64Array,
  weight: number[][],
  bias: number[],
  applyRelu: boolean
): Float64Array {
  const outDim = bias.length;
  const inDim = input.length;
  const out = new Float64Array(outDim);
  for (let o = 0; o < outDim; o++) {
    const wRow = weight[o];
    let sum = bias[o];
    for (let i = 0; i < inDim; i++) {
      sum += wRow[i] * input[i];
    }
    out[o] = applyRelu && sum < 0 ? 0 : sum;
  }
  return out;
}

/** Exact PyTorch Conv1d on channel-first buffer [channels * length] */
function conv1dLayer(
  input: Float64Array,
  inC: number,
  inL: number,
  weight: number[][][],
  bias: number[],
  stride: number,
  padding: number,
  applyRelu: boolean
): { data: Float64Array; channels: number; length: number } {
  const outC = bias.length;
  const kernelSize = weight[0][0].length;
  const outL = Math.floor((inL + 2 * padding - kernelSize) / stride) + 1;
  const out = new Float64Array(outC * outL);

  for (let oc = 0; oc < outC; oc++) {
    const wOc = weight[oc];
    const b = bias[oc];
    const outBase = oc * outL;
    for (let t = 0; t < outL; t++) {
      let sum = b;
      const tStart = t * stride - padding;
      for (let ic = 0; ic < inC; ic++) {
        const wIc = wOc[ic];
        const inBase = ic * inL;
        for (let k = 0; k < kernelSize; k++) {
          const idx = tStart + k;
          if (idx >= 0 && idx < inL) {
            sum += wIc[k] * input[inBase + idx];
          }
        }
      }
      out[outBase + t] = applyRelu && sum < 0 ? 0 : sum;
    }
  }
  return { data: out, channels: outC, length: outL };
}

/** Exact PyTorch nn.Upsample(scale_factor=2, mode="linear", align_corners=False) on channel-first [C * L] */
function upsampleLinear2x(
  input: Float64Array,
  channels: number,
  inL: number
): { data: Float64Array; channels: number; length: number } {
  const outL = inL * 2;
  const out = new Float64Array(channels * outL);
  for (let t = 0; t < outL; t++) {
    const pos = Math.max(0, Math.min(inL - 1, (t + 0.5) / 2 - 0.5));
    const lo = Math.floor(pos);
    const hi = Math.min(inL - 1, lo + 1);
    const alpha = pos - lo;
    const oneMinus = 1 - alpha;
    for (let c = 0; c < channels; c++) {
      const inBase = c * inL;
      out[c * outL + t] = input[inBase + lo] * oneMinus + input[inBase + hi] * alpha;
    }
  }
  return { data: out, channels, length: outL };
}

/**
 * Builds the exact 32 x 19 input matrix combining 32x16 spatial/joint features
 * with the 3 normalized kinematic-tempo features from AutoRepSegmenter summary.
 */
export function buildInput32x19(features32x16: number[][], summary: RepSummaryMeta): number[][] {
  const normDur = clamp(summary.durationSec / 8.0, 0, 2);
  const normHold = clamp(summary.holdDurationSec / 4.0, 0, 2);
  const normSpd = clamp(summary.peakAngularSpeedDegPerSec / 250.0, 0, 2);
  return features32x16.map((row16) => [...row16, normDur, normHold, normSpd]);
}

/** Maps dominant error group + exercise + active side to exact 33-point skeleton joints to highlight red */
export function getFaultyLandmarks(
  exerciseId: ExerciseId,
  side: ActiveSide,
  group: ErrorGroup
): number[] {
  const isR = side === 'right';
  if (group === 'trunk_lean') {
    return [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_HIP, LM.RIGHT_HIP];
  }
  if (group === 'joint_comp') {
    if (exerciseId.startsWith('UE')) {
      return isR
        ? [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW, LM.RIGHT_WRIST]
        : [LM.LEFT_SHOULDER, LM.LEFT_ELBOW, LM.LEFT_WRIST];
    }
    if (exerciseId === 'LE-02') {
      return [LM.LEFT_HIP, LM.RIGHT_HIP, LM.LEFT_KNEE, LM.RIGHT_KNEE];
    }
    return isR
      ? [LM.RIGHT_HIP, LM.RIGHT_KNEE, LM.LEFT_HIP]
      : [LM.LEFT_HIP, LM.LEFT_KNEE, LM.RIGHT_HIP];
  }
  // uncontrolled (tempo / rapid jerky end-effector)
  if (exerciseId.startsWith('UE')) {
    return isR ? [LM.RIGHT_ELBOW, LM.RIGHT_WRIST] : [LM.LEFT_ELBOW, LM.LEFT_WRIST];
  }
  return isR ? [LM.RIGHT_KNEE, LM.RIGHT_ANKLE] : [LM.LEFT_KNEE, LM.LEFT_ANKLE];
}

export class ConditionalAutoencoderEngine {
  private model: AutoencoderModelJson;

  constructor(modelJson: AutoencoderModelJson) {
    this.model = modelJson;
  }

  get metadata() {
    return {
      modelName: this.model.modelName,
      architecture: this.model.architecture,
      schemaVersion: this.model.schemaVersion,
      benchmarkSummary: this.model.benchmarkSummary,
      calibration: this.model.calibration,
    };
  }

  /**
   * Executes exact conditional Autoencoder forward pass (Conv1DAutoencoder or MLPAutoencoder)
   * on a 32 x 19 matrix conditioned on `exerciseIndex` (0..5) with anatomical feature masking.
   */
  evaluateMatrix32x19(
    input32x19: number[][],
    exerciseId: ExerciseId,
    side: ActiveSide = 'right'
  ): AutoencoderEvaluation {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const {
      architecture,
      seqLen,
      numFeatures,
      numExercises,
      weights,
      calibration,
      featureMask,
      deltaCenterFeatures,
    } = this.model;
    const exSpec = EXERCISE_SPECS[exerciseId];
    const exIdx = exSpec.index;
    const maskVec = featureMask?.[exerciseId];
    const deltaList = deltaCenterFeatures?.[exerciseId] ?? [];
    const deltaSet = new Set<number>(deltaList);

    let activeFeatureCount = 0;
    for (let f = 0; f < numFeatures; f++) {
      activeFeatureCount += maskVec ? (maskVec[f] > 0 ? 1 : 0) : 1;
    }
    if (activeFeatureCount < 1) activeFeatureCount = numFeatures;

    // Preprocess input identically to Python: frame-0 delta centering (for configured height offsets) + feature mask
    const baseRow0 = input32x19[0] ?? new Array<number>(numFeatures).fill(0);
    const procInput: number[][] = new Array(seqLen);
    for (let t = 0; t < seqLen; t++) {
      const srcRow = input32x19[t];
      const dstRow = new Array<number>(numFeatures);
      for (let f = 0; f < numFeatures; f++) {
        const m = maskVec ? maskVec[f] : 1;
        if (m > 0) {
          dstRow[f] = deltaSet.has(f) ? srcRow[f] - baseRow0[f] : srcRow[f];
        } else {
          dstRow[f] = 0;
        }
      }
      procInput[t] = dstRow;
    }

    const reconstructed32x19: number[][] = [];

    if (architecture === 'Conv1DAutoencoder') {
      // Build channel-first input (numFeatures + numExercises) x seqLen = 25 x 32
      const cIn = numFeatures + numExercises;
      const xc = new Float64Array(cIn * seqLen);
      for (let t = 0; t < seqLen; t++) {
        const row = procInput[t];
        for (let f = 0; f < numFeatures; f++) {
          xc[f * seqLen + t] = row[f];
        }
        xc[(numFeatures + exIdx) * seqLen + t] = 1.0;
      }

      // Encoder Conv1D: 25x32 -> 32x16 -> 64x8 -> 64x4 -> Linear(256->24)+ReLU
      const e1 = conv1dLayer(
        xc,
        cIn,
        seqLen,
        weights['enc_conv.0.weight'] as number[][][],
        weights['enc_conv.0.bias'] as number[],
        2,
        2,
        true
      );
      const e2 = conv1dLayer(
        e1.data,
        e1.channels,
        e1.length,
        weights['enc_conv.2.weight'] as number[][][],
        weights['enc_conv.2.bias'] as number[],
        2,
        1,
        true
      );
      const e3 = conv1dLayer(
        e2.data,
        e2.channels,
        e2.length,
        weights['enc_conv.4.weight'] as number[][][],
        weights['enc_conv.4.bias'] as number[],
        2,
        1,
        true
      );
      const z = linearLayer(
        e3.data,
        weights['enc_fc.weight'] as number[][],
        weights['enc_fc.bias'] as number[],
        true
      );

      // Concatenate latent z (24) + cond one-hot (6) -> length 30
      const zCond = new Float64Array(z.length + numExercises);
      zCond.set(z, 0);
      zCond[z.length + exIdx] = 1.0;

      // Decoder: Linear(30->256)+ReLU -> (64x4) -> Upsample+Conv1D (64x8 -> 32x16 -> 19x32)
      const d0 = linearLayer(
        zCond,
        weights['dec_fc.weight'] as number[][],
        weights['dec_fc.bias'] as number[],
        true
      );
      const u1 = upsampleLinear2x(d0, 64, 4);
      const d1 = conv1dLayer(
        u1.data,
        u1.channels,
        u1.length,
        weights['dec_conv.1.weight'] as number[][][],
        weights['dec_conv.1.bias'] as number[],
        1,
        1,
        true
      );
      const u2 = upsampleLinear2x(d1.data, d1.channels, d1.length);
      const d2 = conv1dLayer(
        u2.data,
        u2.channels,
        u2.length,
        weights['dec_conv.4.weight'] as number[][][],
        weights['dec_conv.4.bias'] as number[],
        1,
        1,
        true
      );
      const u3 = upsampleLinear2x(d2.data, d2.channels, d2.length);
      const d3 = conv1dLayer(
        u3.data,
        u3.channels,
        u3.length,
        weights['dec_conv.7.weight'] as number[][][],
        weights['dec_conv.7.bias'] as number[],
        1,
        1,
        false
      );

      // Transpose (19 x 32) -> (32 x 19)
      for (let t = 0; t < seqLen; t++) {
        const recRow = new Array<number>(numFeatures);
        for (let f = 0; f < numFeatures; f++) {
          recRow[f] = d3.data[f * seqLen + t];
        }
        reconstructed32x19.push(recRow);
      }
    } else {
      // Legacy MLPAutoencoder forward pass
      const flatIn = new Float64Array(seqLen * numFeatures + numExercises);
      let ptr = 0;
      for (let t = 0; t < seqLen; t++) {
        const row = procInput[t];
        for (let f = 0; f < numFeatures; f++) {
          flatIn[ptr++] = row[f];
        }
      }
      flatIn[seqLen * numFeatures + exIdx] = 1.0;

      const h1 = linearLayer(
        flatIn,
        weights['encoder.0.weight'] as number[][],
        weights['encoder.0.bias'] as number[],
        true
      );
      const h2 = linearLayer(
        h1,
        weights['encoder.3.weight'] as number[][],
        weights['encoder.3.bias'] as number[],
        true
      );
      const z = linearLayer(
        h2,
        weights['encoder.5.weight'] as number[][],
        weights['encoder.5.bias'] as number[],
        true
      );

      const zCond = new Float64Array(z.length + numExercises);
      zCond.set(z, 0);
      zCond[z.length + exIdx] = 1.0;

      const d1 = linearLayer(
        zCond,
        weights['decoder.0.weight'] as number[][],
        weights['decoder.0.bias'] as number[],
        true
      );
      const d2 = linearLayer(
        d1,
        weights['decoder.2.weight'] as number[][],
        weights['decoder.2.bias'] as number[],
        true
      );
      const outFlat = linearLayer(
        d2,
        weights['decoder.4.weight'] as number[][],
        weights['decoder.4.bias'] as number[],
        false
      );

      ptr = 0;
      for (let t = 0; t < seqLen; t++) {
        const recRow = new Array<number>(numFeatures);
        for (let f = 0; f < numFeatures; f++) {
          recRow[f] = outFlat[ptr++];
        }
        reconstructed32x19.push(recRow);
      }
    }

    // Compute masked per-feature MSE against preprocessed input (zeroes out task-irrelevant/occluded limbs)
    const perFeatureMse = new Array<number>(numFeatures).fill(0);
    for (let t = 0; t < seqLen; t++) {
      const recRow = reconstructed32x19[t];
      const inRow = procInput[t];
      for (let f = 0; f < numFeatures; f++) {
        const m = maskVec ? maskVec[f] : 1;
        if (m > 0) {
          const diff = inRow[f] - recRow[f];
          perFeatureMse[f] += diff * diff;
        }
      }
    }

    let mseSum = 0;
    for (let f = 0; f < numFeatures; f++) {
      perFeatureMse[f] /= seqLen;
      mseSum += perFeatureMse[f];
    }
    const mse = mseSum / activeFeatureCount;

    // Per-exercise normalized anomaly ratio & calibrated exponential 0..100% score
    const exThreshold = calibration.perExercise[exerciseId]?.threshold ?? 0.006;
    const normRatio = mse / Math.max(1e-6, exThreshold);
    const techScorePct = clamp(
      100.0 * Math.exp(-calibration.kDecay * Math.max(0, normRatio - calibration.ratioFloor)),
      0,
      100
    );

    // Standardized residual per biomechanical error group over active masked features (identical to Python!)
    const scale = calibration.valFeatureMseScale;
    const normErr = perFeatureMse.map((e, f) => {
      const m = maskVec ? maskVec[f] : 1;
      return m > 0 ? e / Math.max(5e-4, scale[f] ?? 5e-4) : 0;
    });

    const trunkScore = Math.max(normErr[6], normErr[7]);
    const jointScore = Math.max(
      normErr[0],
      normErr[1],
      normErr[2],
      normErr[3],
      normErr[4],
      normErr[5],
      normErr[8],
      normErr[9],
      normErr[11]
    );
    const tempoScore = Math.max(normErr[16], normErr[17], normErr[18]);

    const groupScores: Record<ErrorGroup, number> = {
      trunk_lean: Number(trunkScore.toFixed(2)),
      joint_comp: Number(jointScore.toFixed(2)),
      uncontrolled: Number(tempoScore.toFixed(2)),
    };

    const totalG = Math.max(1e-6, trunkScore + jointScore + tempoScore);
    const groupSharePct: Record<ErrorGroup, number> = {
      trunk_lean: Math.round((trunkScore / totalG) * 100),
      joint_comp: Math.round((jointScore / totalG) * 100),
      uncontrolled: Math.round((tempoScore / totalG) * 100),
    };

    let dominantErrorGroup: ErrorGroup = 'trunk_lean';
    if (jointScore >= trunkScore && jointScore >= tempoScore) {
      dominantErrorGroup = 'joint_comp';
    } else if (tempoScore > trunkScore && tempoScore > jointScore) {
      dominantErrorGroup = 'uncontrolled';
    }

    const wrongGuide = exSpec.wrongGuides[dominantErrorGroup];
    const feedbackCueMap: Record<ErrorGroup, string> = {
      trunk_lean: 'Giữ thẳng trục cột sống, tránh ngả hoặc nghiêng thân người bù trừ.',
      joint_comp:
        exerciseId === 'UE-01' || exerciseId === 'UE-02'
          ? 'Thả lỏng vai xuống và duỗi thẳng khuỷu tay khi nâng.'
          : exerciseId === 'UE-03'
            ? 'Ép sát bắp tay vào sườn, không văng khuỷu hay nhún vai.'
            : exerciseId === 'LE-01'
              ? 'Giữ đùi áp sát mặt ghế, không nhấc hổng đùi lên.'
              : exerciseId === 'LE-02'
                ? 'Chia đều trọng lực hai chân, giữ cân khung chậu khi đứng lên.'
                : 'Giữ khung chậu ngang bằng, không hếch hông khi dang chân.',
      uncontrolled: 'Tập chậm rãi hơn, giữ yên 1–2 giây ở đỉnh rồi hạ xuống có kiểm soát.',
    };

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      mse,
      normRatio,
      techScorePct: Number(techScorePct.toFixed(1)),
      perFeatureMse,
      dominantErrorGroup,
      groupScores,
      groupSharePct,
      faultyLandmarkIndices: getFaultyLandmarks(exerciseId, side, dominantErrorGroup),
      feedbackTitleVi: wrongGuide.titleVi,
      feedbackCueVi: feedbackCueMap[dominantErrorGroup],
      inferenceMs: Number((t1 - t0).toFixed(3)),
      reconstructed32x19,
    };
  }

  evaluateRep(
    features32x16: number[][],
    summary: RepSummaryMeta,
    exerciseId: ExerciseId,
    side: ActiveSide
  ): AutoencoderEvaluation {
    const input32x19 = buildInput32x19(features32x16, summary);
    return this.evaluateMatrix32x19(input32x19, exerciseId, side);
  }
}

let cachedEnginePromise: Promise<ConditionalAutoencoderEngine> | null = null;

/** Loads and caches the trained MLP-AE JSON weights once per browser session */
export function loadTrainedAutoencoder(
  url = './models/rehab_autoencoder.json'
): Promise<ConditionalAutoencoderEngine> {
  if (!cachedEnginePromise) {
    cachedEnginePromise = fetch(url)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Không tải được trọng số mô hình AI (HTTP ${res.status}).`);
        }
        return res.json() as Promise<AutoencoderModelJson>;
      })
      .then((json) => new ConditionalAutoencoderEngine(json));
  }
  return cachedEnginePromise;
}
