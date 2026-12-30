/**
 * Clinical Rehabilitation Domain Types (Phase 3 — 100% Real Data Only).
 * Covers Patient Profile, Healthy-Side ROM Baselines, 4 Progressive Levels,
 * Rep-by-Rep Autoencoder Evaluation Logs, Remedial Retry & Supplementary Plans,
 * Weekly Fixed Assessments (including 5xSTS timer), and Longitudinal Sessions.
 */

import type { ErrorGroup } from '../ai/autoencoderEngine';
import type { ActiveSide, AmplitudeLevel, ExerciseId } from './dataset';

export type RehabLevel = AmplitudeLevel; // 1 | 2 | 3 | 4

export interface RehabLevelConfig {
  level: RehabLevel;
  nameVi: string;
  shortVi: string;
  /** Fraction of personal excursion above rest required at this level */
  excursionFraction: number;
  /** Display clinical percentage of healthy ROM */
  displayRomPct: number;
  /** Minimum Autoencoder TechScore (0..100%) required for a rep to PASS */
  minTechScorePct: number;
  /** Minimum session pass rate (0..1) to count toward leveling up */
  levelUpPassRate: number;
  /** Number of consecutive qualifying sessions required to level up */
  consecutiveSessionsToLevelUp: number;
}

export interface PatientProfile {
  id: 'default';
  patientName: string;
  patientCode: string;
  affectedSide: ActiveSide;
  /** Personal 100% healthy-side peak angle per exercise (measured by webcam or AAOS x 0.90 default) */
  healthyBaselineDeg: Record<ExerciseId, number>;
  /** Whether each exercise baseline was measured live on the user's healthy side vs clinical default */
  baselineSource: Record<ExerciseId, 'default' | 'webcam_healthy'>;
  updatedAtISO: string;
}

export interface ExerciseProgressState {
  exerciseId: ExerciseId;
  currentLevel: RehabLevel;
  consecutivePassSessions: number;
  consecutiveLowSessions: number;
  /** Remedial retry extra reps carried over for tomorrow (0 or 3..5, replaced per session — never infinite) */
  pendingCarryOverReps: number;
  /** Optional temporary -5° ROM ease when last failure was range shortfall despite good Autoencoder form */
  romEaseDeg: number;
  /** Auto-prescribed supplementary exercise ID for tomorrow based on dominant error */
  pendingSupplementaryId?: ExerciseId;
  lastPrescriptionNoteVi?: string;
  lastPracticedISO?: string;
}

export type RepFailReason = 'passed' | 'rom_shortfall' | 'tech_error';

export interface EvaluatedRepRecord {
  repIndex: number;
  recordedAtISO: string;
  peakAngleDeg: number;
  targetAngleDeg: number;
  lsiPct: number;
  durationSec: number;
  holdDurationSec: number;
  peakSpeedDegPerSec: number;
  mse: number;
  normRatio: number;
  techScorePct: number;
  passed: boolean;
  failReason: RepFailReason;
  dominantErrorGroup: ErrorGroup;
  groupSharePct: Record<ErrorGroup, number>;
  feedbackTitleVi: string;
  feedbackCueVi: string;
  inferenceMs: number;
}

export interface RehabSessionRecord {
  id?: number;
  sessionUuid: string;
  completedAtISO: string;
  dateKey: string; // Local YYYY-MM-DD
  /** Training shift ID (`YYYY-MM-DD#ca-N`) this session belongs to */
  shiftId?: string;
  /** Sequential shift number within the calendar date (Ca 1, Ca 2, ...) */
  caNumber?: number;
  exerciseId: ExerciseId;
  side: ActiveSide;
  levelBefore: RehabLevel;
  levelAfter: RehabLevel;
  levelTransition: 'up' | 'same' | 'down';
  isWeeklyAssessment: boolean;
  targetReps: number;
  totalReps: number;
  passedReps: number;
  failedReps: number;
  passRate: number; // 0..1
  avgPeakAngleDeg: number;
  maxPeakAngleDeg: number;
  avgLsiPct: number;
  avgMse: number;
  avgTechScorePct: number;
  dominantErrorGroup: ErrorGroup | 'none';
  errorCounts: Record<ErrorGroup, number>;
  /** Populated on LE-02 when >= 5 reps are recorded (5-Times Sit-to-Stand stopwatch seconds) */
  fiveTimesStsSec?: number;
  painScore: number; // 0..10
  fatigueScore: number; // 0..10
  prescriptionSummaryVi: string;
  reps: EvaluatedRepRecord[];
}

export type PlanItemReason = 'remedial' | 'supplementary' | 'scheduled';

export interface DailyPlanItem {
  exerciseId: ExerciseId;
  reason: PlanItemReason;
  level: RehabLevel;
  baseReps: number;
  carryOverReps: number;
  totalTargetReps: number;
  targetAngleDeg: number;
  minTechScorePct: number;
  reasonBadgeVi: string;
  reasonDetailVi: string;
}

export interface DailyRoadmapRecord {
  /** Calendar key YYYY-MM-DD */
  dateKey: string;
  /** Sequential rehab training day */
  dayNumber: number;
  /** Focus theme */
  focusLabelVi: string;
  /** Frozen 5-exercise target roadmap */
  items: DailyPlanItem[];
  /** Exercises completed */
  completedExerciseIds: ExerciseId[];
  createdAtISO: string;
}

export interface TrainingShiftRecord {
  /** Primary key: `${dateKey}#ca-${caNumber}` */
  shiftId: string;
  /** Real local calendar date YYYY-MM-DD */
  dateKey: string;
  /** Sequential Ca number within this real calendar date (Ca 1, Ca 2, ...) */
  caNumber: number;
  /** Focus theme for this Ca */
  focusLabelVi: string;
  /** Frozen 5-exercise adaptive prescription proposed for this Ca */
  items: DailyPlanItem[];
  /** Exercises completed inside this Ca */
  completedExerciseIds: ExerciseId[];
  createdAtISO: string;
}
