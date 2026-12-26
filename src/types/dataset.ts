/**
 * Unified Schema v2.0 for NeuroRehab AI Data Collection & Conditional Temporal Autoencoder.
 * Shared identically between Web Data Collector, Python ML Training Pipeline, and Web Inference.
 */

export type ExerciseId = 'UE-01' | 'UE-02' | 'UE-03' | 'LE-01' | 'LE-02' | 'LE-03';

export type ExerciseCategory = 'upper' | 'lower';

export type ActiveSide = 'left' | 'right';

export type DatasetSplit = 'train' | 'test';

export type SampleLabel = 'correct' | 'wrong';

/** 4 Target Amplitude Tiers matching the 4 progressive rehabilitation levels */
export type AmplitudeLevel = 1 | 2 | 3 | 4;

/** Specific error categories recorded in TEST-wrong mode for ROC-AUC & Joint Localization evaluation */
export type WrongErrorType = 'none' | 'trunk_lean' | 'joint_comp' | 'uncontrolled';

export interface Landmark3D {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface PoseFrameResult {
  /** Normalized 2D image coordinates [0..1] for Canvas rendering */
  landmarks: Landmark3D[];
  /** Real-world 3D metric coordinates (meters, origin at mid-hip) for invariant kinematics */
  worldLandmarks: Landmark3D[];
  timestampMs: number;
  inferenceMs: number;
  source: 'webcam' | 'video';
  /** Video frame width / height aspect ratio (e.g. 16/9) for isotropic 2D pixel goniometry */
  aspectRatio?: number;
}

/**
 * 5-Second Neutral Resting Posture Calibration (Auto-Zeroing & Body-Frame Yaw Alignment).
 * Eliminates laptop screen tilt angle, chair recline angle, camera yaw skew, and baseline offset.
 */
export interface NeutralCalibration {
  /** Resting torso lateral angle in patient body-frame coronal plane (degrees) */
  trunkLateral0Deg: number;
  /** Resting torso sagittal angle in patient body-frame pitch plane (degrees) */
  trunkSagittal0Deg: number;
  /** Resting spine-decoupled shoulder elevation difference / torsoLen */
  shoulderDeltaY0: number;
  /** Resting 3D hip-width pelvis tilt angle (degrees) */
  pelvisTilt0Deg: number;
  /** Patient torso length in meters (midHip -> midShoulder) for scale normalization */
  torsoLengthMeters: number;
  /** Resting primary joint angle at idle posture (degrees) */
  restPrimaryAngleDeg: number;
  /** Locked horizontal patient facing yaw angle in world XZ plane (radians) for camera-yaw invariance */
  bodyYawRad?: number;
  /** Locked 2D forearm-to-torso length ratio at rest for yaw-invariant UE-03 elbow flexion */
  forearmToTorsoRatio2D?: number;
  capturedAtISO: string;
}

/**
 * Fixed 16-dimensional normalized feature vector per frame:
 * [0] activeShoulderAngle / 180
 * [1] activeElbowAngle (damped-Z 0.35x) / 180
 * [2] activeHipAngle / 180
 * [3] activeKneeAngle / 180
 * [4] otherElbowAngle (damped-Z 0.35x) / 180
 * [5] otherKneeAngle / 180
 * [6] relative body-frame trunk lateral tilt (side-canonicalized, / 45)
 * [7] relative body-frame trunk sagittal tilt (/ 45)
 * [8] relative spine-decoupled shoulder elevation hike (/ 0.32)
 * [9] relative 3D hip-width pelvis drop (/ 30)
 * [10..12] body-frame side-canonicalized mid-joint (elbow or knee) relative to proximal joint / torsoLen
 * [13..15] body-frame side-canonicalized distal-joint (wrist or ankle) relative to proximal joint / torsoLen
 */
export const FEATURE_NAMES_16 = [
  'active_shoulder_ang',
  'active_elbow_ang',
  'active_hip_ang',
  'active_knee_ang',
  'other_elbow_ang',
  'other_knee_ang',
  'rel_trunk_lateral',
  'rel_trunk_sagittal',
  'rel_shoulder_hike',
  'rel_pelvis_drop',
  'mid_rel_x',
  'mid_rel_y',
  'mid_rel_z',
  'distal_rel_x',
  'distal_rel_y',
  'distal_rel_z',
] as const;

export const SEQUENCE_LENGTH = 32;
export const NUM_FEATURES = 16;

export interface RepSummaryMeta {
  durationSec: number;
  peakAngleDeg: number;
  minAngleDeg: number;
  excursionDeg: number;
  peakAngularSpeedDegPerSec: number;
  holdDurationSec: number;
  maxRelTrunkDeg: number;
  minVisibility: number;
  rawFrameCount: number;
}

export interface RecordedRepSample {
  id?: number;
  sampleUuid: string;
  schemaVersion: '2.0' | '2.1';
  subjectId: string;
  sessionTag: string;
  exerciseId: ExerciseId;
  exerciseIndex: number; // 0..5 for 6-bit one-hot conditioning
  side: ActiveSide;
  split: DatasetSplit;
  label: SampleLabel;
  amplitudeLevel: AmplitudeLevel;
  errorType: WrongErrorType;
  recordedAtISO: string;
  fpsEstimate: number;
  neutralCalibration: NeutralCalibration;
  /** Resampled 32 x 16 normalized feature matrix — direct input/target for Conditional Autoencoder */
  features32x16: number[][];
  /** Resampled 32-point primary joint excursion curve (degrees) for visual review */
  angleCurve32: number[];
  /** Resampled 32 x 33 x 4 [x, y, z, vis] world landmarks kept for future offline recomputation */
  rawWorldSequence: number[][][];
  summary: RepSummaryMeta;
}

export interface ExerciseLevelGuide {
  level: AmplitudeLevel;
  labelVi: string;
  targetAngleDeg: number;
  hintVi: string;
}

export interface ExerciseSpec {
  id: ExerciseId;
  index: number;
  code: string;
  nameVi: string;
  nameEn: string;
  category: ExerciseCategory;
  guideImage: string;
  cameraPlacementVi: string;
  startPostureVi: string;
  correctCueVi: string;
  wrongGuides: Record<
    Exclude<WrongErrorType, 'none'>,
    { titleVi: string; cueVi: string; image: string }
  >;
  safetyWarningVi?: string;
  primaryJointLabelVi: string;
  /** Typical resting excursion angle (degrees) */
  typicalRestDeg: number;
  /** Excursion increase above resting baseline to trigger rep start */
  startDeltaDeg: number;
  /** Excursion above resting baseline below which rep finishes */
  returnDeltaDeg: number;
  /** Minimum excursion required for a valid cut rep */
  minValidExcursionDeg: number;
  /** 4 amplitude tiers matching Levels 1..4 */
  levels: ExerciseLevelGuide[];
}
