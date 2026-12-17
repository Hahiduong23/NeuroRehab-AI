/**
 * Core clinical & kinematic data models for NeuroRehab AI.
 */

export type AffectedSide = 'left' | 'right';

export type ExerciseCategory = 'upper' | 'lower';

export type ExerciseId =
  | 'UE-01' // Seated Shoulder Flexion (0 -> 90/180)
  | 'UE-02' // Seated Shoulder Abduction (0 -> 90)
  | 'UE-03' // Seated Elbow Flexion & Extension (0 <-> 145)
  | 'UE-04' // Seated Forward Reach / Finger-to-Nose (FMA-UE Part D)
  | 'LE-01' // Seated Knee Extension (90 -> 175)
  | 'LE-02' // Five Times Sit-to-Stand (5xSTS)
  | 'LE-03'; // Supported Standing Hip Abduction / Marching

export type FmaGrade = 0 | 1 | 2;

export type RepPhase = 'REST' | 'CONCENTRIC' | 'HOLD' | 'ECCENTRIC';

export interface Landmark3D {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface PoseFrameResult {
  /** Normalized 2D image coordinates [0..1] for Canvas rendering */
  landmarks: Landmark3D[];
  /** Real-world 3D metric coordinates (meters, origin at mid-hip) for clinical angles */
  worldLandmarks: Landmark3D[];
  timestampMs: number;
  inferenceMs: number;
  source: 'webcam' | 'video' | 'simulator';
}

export interface CompensationEvent {
  type: 'trunk_lean' | 'shoulder_hike' | 'elbow_synergy' | 'pelvic_drop' | 'asymmetric_shift';
  labelVi: string;
  value: number;
  threshold: number;
  unit: string;
  severity: 'ok' | 'warning' | 'danger';
}

export interface CompensationSnapshot {
  trunkTiltDeg: number;
  shoulderHikeRatio: number; // % of torso height
  elbowFlexionDiffDeg: number;
  pelvicDropDeg: number;
  lateralWeightShiftPct: number;
  isCompensating: boolean;
  compensationScore: number; // 0..100 (100 = pure movement)
  activeWarnings: CompensationEvent[];
}

export interface RepMetric {
  repNumber: number;
  rawPeakAngle: number;
  uncompensatedPeakAngle: number; // True AROM captured before trunk/shoulder exceeded threshold
  holdStabilityStdDeg: number; // Lower = steadier isometric hold
  holdDurationSec: number;
  durationSec: number;
  maxTrunkTiltDeg: number;
  maxShoulderHikePct: number;
  compensationScore: number; // 0..100
  sparcSmoothness: number; // Negative value, ~ -1.4 to -1.8 is healthy smooth, < -3.0 is jerky
  velocityPeaks: number; // Ideal concentric = 1
  smoothnessScore: number; // Normalized 0..100
  reachedTarget: boolean;
  status: 'good' | 'compensated' | 'shallow';
  feedbackVi: string;
}

export interface ExerciseDefinition {
  id: ExerciseId;
  code: string;
  nameVi: string;
  nameEn: string;
  category: ExerciseCategory;
  clinicalRef: string;
  postureVi: string;
  cameraSetupVi: string;
  targetReps: number;
  holdSeconds: number;
  /** AAOS / FMA clinical normal physiological angle */
  aaosNormalDeg: number;
  /** Minimum clinical start resting angle */
  restAngleDeg: number;
  /** Direction: 'increasing' (e.g. Shoulder flexion 15 -> 160) or 'decreasing' (e.g. Elbow flexion 170 -> 40) */
  direction: 'increasing' | 'decreasing';
  /** Angle metric description */
  primaryJointLabelVi: string;
  /** Safety tips */
  safetyNotesVi: string[];
  /** Default compensation thresholds */
  thresholds: {
    maxTrunkTiltDeg: number;
    maxShoulderHikePct: number;
    maxElbowSynergyDeg: number;
    maxPelvicDropDeg: number;
    maxWeightShiftPct: number;
  };
  /** Optional clinical timing cutoff (e.g., 5xSTS = 12.0s) */
  clinicalCutoffSec?: number;
  mcidImprovementSec?: number;
  mcidImprovementDeg?: number;
}

export interface LiveAnalysisState {
  exerciseId: ExerciseId;
  side: AffectedSide;
  phase: RepPhase;
  currentAngleDeg: number;
  /** Effective ROM excursion from resting angle (always positive degrees moved) */
  currentExcursionDeg: number;
  targetAngleDeg: number;
  progressPct: number; // 0..100
  holdRemainingSec: number;
  completedReps: number;
  cleanReps: number;
  elapsedSessionSec: number;
  compensation: CompensationSnapshot;
  feedbackVi: string;
  feedbackLevel: 'neutral' | 'good' | 'warning';
  repHistory: RepMetric[];
  /** Framing check */
  framingOk: boolean;
  framingMessageVi: string;
  /** Virtual target position in normalized 2D image coords (for UE-04) */
  virtualTarget?: { x: number; y: number; radius: number; hit: boolean };
  /** 2D vertex point for drawing Goniometer arc */
  goniometer?: {
    vertex: Landmark3D;
    p1: Landmark3D;
    p2: Landmark3D;
    angleDeg: number;
    label: string;
  };
}

export interface FivePillarBreakdown {
  /** Pillar 1 (30%): Active ROM & Limb Symmetry Index */
  lsiScore: number; // 0..100
  /** Pillar 2 (25%): Compensation-Free Purity */
  compensationScore: number; // 0..100
  /** Pillar 3 (20%): Movement Smoothness (SPARC + Velocity Peaks) */
  smoothnessScore: number; // 0..100
  /** Pillar 4 (15%): Functional Speed (5xSTS / Cadence) & Hold Stability */
  speedHoldScore: number; // 0..100
  /** Pillar 5 (10%): Endurance & Fatigue Resistance */
  enduranceScore: number; // 0..100
  /** Weighted Composite Clinical Recovery Score (0..100) */
  crsScore: number;
  /** Equivalent Fugl-Meyer Motor Grade (0, 1, or 2) */
  fmaGrade: FmaGrade;
}

export interface SessionRecord {
  id?: number;
  patientId: string;
  dateISO: string; // YYYY-MM-DDTHH:mm:ss
  weekNumber: number;
  exerciseId: ExerciseId;
  side: AffectedSide;
  totalReps: number;
  cleanReps: number;
  /** Median of top-3 reps raw peak angle */
  rawPeakAngleDeg: number;
  /** Median of top-3 reps uncompensated peak angle (True AROM) */
  trueUncompensatedAromDeg: number;
  /** Unaffected side benchmark at time of session */
  unaffectedBenchmarkDeg: number;
  /** Adaptive target used during this session */
  adaptiveTargetDeg: number;
  /** Limb Symmetry Index % */
  lsiPct: number;
  avgTrunkTiltDeg: number;
  avgShoulderHikePct: number;
  avgSparc: number;
  avgVelocityPeaks: number;
  avgHoldStabilityStdDeg: number;
  /** Total time for 5 reps (critical for LE-02 5xSTS) */
  fiveRepDurationSec: number;
  /** Ratio of last-3 reps AROM / first-3 reps AROM (%) */
  fatigueRatioPct: number;
  pillars: FivePillarBreakdown;
  repMetrics: RepMetric[];
  isSimulated?: boolean;
}

export interface BaselineCalibration {
  exerciseId: ExerciseId;
  unaffectedSideDeg: number;
  affectedSideDeg: number;
  adaptiveTargetDeg: number;
  calibratedAtISO: string;
}

export interface PatientProfile {
  id: string;
  fullName: string;
  age: number;
  gender: 'Nam' | 'Nữ';
  affectedSide: AffectedSide;
  strokeOnsetDate: string;
  clinicalNote: string;
  baselines: Record<ExerciseId, BaselineCalibration>;
  createdAtISO: string;
}

export interface LongitudinalInsight {
  status: 'mcid_achieved' | 'recovering' | 'false_progress' | 'plateau' | 'baseline';
  badgeVi: string;
  summaryVi: string;
  recommendationVi: string;
  aromGainDeg: number;
  crsGain: number;
  ewmaCrs: number;
  stsTimeDeltaSec?: number;
  nextRecommendedTargetDeg: number;
}
