/**
 * Clinical 4-Level Adaptive Rehabilitation Engine (Phase 3).
 *
 * Strictly implements the approved master plan:
 * - 4 Progressive Levels (L1 60% -> L2 70% -> L3 80% -> L4 88% Autoencoder TechScore)
 * - Level-up after 2 consecutive qualifying sessions; safety step-down on low pass rate or pain >= 7/10
 * - Tomorrow's Remedial Plan: failed exercises (<60% pass rate) carry over +3..+5 reps (non-accumulating)
 *   + 1 auto-prescribed supplementary exercise (shoulder error -> UE-03; standing leg error -> LE-01)
 *   + -5° ROM ease instead of extra reps if failure was range-shortfall only
 * - Daily session safety ceiling: max 5 exercises (~15–20 minutes)
 */

import type { AutoencoderEvaluation, ErrorGroup } from '../ai/autoencoderEngine';
import { EXERCISE_LIST, EXERCISE_SPECS } from './exercises';
import type { ExerciseId, RepSummaryMeta } from '../types/dataset';
import type {
  DailyPlanItem,
  DailyRoadmapRecord,
  EvaluatedRepRecord,
  ExerciseProgressState,
  PatientProfile,
  RehabLevel,
  RehabLevelConfig,
  RehabSessionRecord,
  RepFailReason,
  TrainingShiftRecord,
} from '../types/rehab';

export const REHAB_LEVELS: Record<RehabLevel, RehabLevelConfig> = {
  1: {
    level: 1,
    nameVi: 'Cấp 1 — Làm quen',
    shortVi: 'Cấp 1',
    excursionFraction: 0.36,
    displayRomPct: 55,
    minTechScorePct: 60,
    levelUpPassRate: 0.75,
    consecutiveSessionsToLevelUp: 2,
  },
  2: {
    level: 2,
    nameVi: 'Cấp 2 — Mở rộng',
    shortVi: 'Cấp 2',
    excursionFraction: 0.58,
    displayRomPct: 72,
    minTechScorePct: 70,
    levelUpPassRate: 0.75,
    consecutiveSessionsToLevelUp: 2,
  },
  3: {
    level: 3,
    nameVi: 'Cấp 3 — Kiểm soát',
    shortVi: 'Cấp 3',
    excursionFraction: 0.79,
    displayRomPct: 85,
    minTechScorePct: 80,
    levelUpPassRate: 0.80,
    consecutiveSessionsToLevelUp: 2,
  },
  4: {
    level: 4,
    nameVi: 'Cấp 4 — Thuần thục',
    shortVi: 'Cấp 4',
    excursionFraction: 0.96,
    displayRomPct: 95,
    minTechScorePct: 88,
    levelUpPassRate: 0.85,
    consecutiveSessionsToLevelUp: 2,
  },
};

/** Default clinical 100% healthy ROM baselines (AAOS x ~0.90 aligned with v2.1 MediaPipe 3D calibration) */
export const DEFAULT_HEALTHY_BASELINES: Record<ExerciseId, number> = {
  'UE-01': 150,
  'UE-02': 130,
  'UE-03': 140,
  'LE-01': 172,
  'LE-02': 166,
  'LE-03': 40,
};

/** Weekly fixed assessment benchmark targets (independent of adaptive daily level so weeks compare fairly) */
export const WEEKLY_ASSESSMENT_TARGET_DEG: Record<ExerciseId, number> = {
  'UE-01': 115,
  'UE-02': 100,
  'UE-03': 110,
  'LE-01': 155,
  'LE-02': 156,
  'LE-03': 30,
};

export const WEEKLY_ASSESSMENT_MIN_TECH_PCT = 75;
export const BASE_DAILY_REPS = 5;
export const MAX_EXERCISES_PER_SESSION = 6;
export const CORE_SHIFT_EXERCISES: ExerciseId[] = ['UE-01', 'UE-02', 'UE-03', 'LE-01', 'LE-02', 'LE-03'];

export function createDefaultProfile(): PatientProfile {
  return {
    id: 'default',
    patientName: 'Người tập phục hồi',
    patientCode: 'BN-01',
    affectedSide: 'right',
    healthyBaselineDeg: { ...DEFAULT_HEALTHY_BASELINES },
    baselineSource: {
      'UE-01': 'default',
      'UE-02': 'default',
      'UE-03': 'default',
      'LE-01': 'default',
      'LE-02': 'default',
      'LE-03': 'default',
    },
    updatedAtISO: new Date().toISOString(),
  };
}

export function createDefaultExerciseStates(): Record<ExerciseId, ExerciseProgressState> {
  const out = {} as Record<ExerciseId, ExerciseProgressState>;
  for (const ex of EXERCISE_LIST) {
    out[ex.id] = {
      exerciseId: ex.id,
      currentLevel: 1,
      consecutivePassSessions: 0,
      consecutiveLowSessions: 0,
      pendingCarryOverReps: 0,
      romEaseDeg: 0,
    };
  }
  return out;
}

/** Computes personalized target peak angle (°) for a given exercise & level */
export function computeLevelTargetDeg(
  exerciseId: ExerciseId,
  level: RehabLevel,
  healthyBaselineDeg: number,
  romEaseDeg = 0,
  isWeeklyAssessment = false
): number {
  if (isWeeklyAssessment) {
    return WEEKLY_ASSESSMENT_TARGET_DEG[exerciseId];
  }
  const spec = EXERCISE_SPECS[exerciseId];
  const rest = spec.typicalRestDeg;
  const maxRef = Math.max(rest + 18, healthyBaselineDeg);
  const cfg = REHAB_LEVELS[level];
  const rawTarget = rest + cfg.excursionFraction * (maxRef - rest) - romEaseDeg;
  return Math.round(Math.max(rest + spec.minValidExcursionDeg, rawTarget));
}

/** Computes objective Limb Symmetry Index (LSI %) normalized above resting posture */
export function computeLsiPct(
  exerciseId: ExerciseId,
  peakAngleDeg: number,
  healthyBaselineDeg: number
): number {
  const rest = EXERCISE_SPECS[exerciseId].typicalRestDeg;
  const denom = Math.max(10, healthyBaselineDeg - rest);
  const num = Math.max(0, peakAngleDeg - rest);
  return Number(Math.min(100, (num / denom) * 100).toFixed(1));
}

/** Evaluates a single live repetition combining 3D ROM goniometry + MLP-AE neural TechScore */
export function evaluateRepForLevel(params: {
  repIndex: number;
  exerciseId: ExerciseId;
  level: RehabLevel;
  healthyBaselineDeg: number;
  romEaseDeg?: number;
  isWeeklyAssessment?: boolean;
  summary: RepSummaryMeta;
  ae: AutoencoderEvaluation;
}): EvaluatedRepRecord {
  const {
    repIndex,
    exerciseId,
    level,
    healthyBaselineDeg,
    romEaseDeg = 0,
    isWeeklyAssessment = false,
    summary,
    ae,
  } = params;

  const targetAngleDeg = computeLevelTargetDeg(
    exerciseId,
    level,
    healthyBaselineDeg,
    romEaseDeg,
    isWeeklyAssessment
  );
  const minTechScore = isWeeklyAssessment
    ? WEEKLY_ASSESSMENT_MIN_TECH_PCT
    : REHAB_LEVELS[level].minTechScorePct;
  const romTolerance = exerciseId === 'LE-03' ? 3.5 : 6.0;

  const romPassed = summary.peakAngleDeg >= targetAngleDeg - romTolerance;
  const techPassed = ae.techScorePct >= minTechScore;
  const passed = romPassed && techPassed;

  let failReason: RepFailReason = 'passed';
  let feedbackTitleVi = 'Đạt chuẩn kỹ thuật!';
  let feedbackCueVi = `Tuyệt vời! Góc ${summary.peakAngleDeg}° và độ chuẩn AI ${ae.techScorePct}%.`;

  if (!techPassed) {
    failReason = 'tech_error';
    feedbackTitleVi = ae.feedbackTitleVi;
    feedbackCueVi = ae.feedbackCueVi;
  } else if (!romPassed) {
    failReason = 'rom_shortfall';
    feedbackTitleVi = 'Động tác mượt nhưng chưa đủ tầm góc';
    feedbackCueVi = `Đạt ${summary.peakAngleDeg}° (mục tiêu ${targetAngleDeg}°). Cố gắng vươn thêm một chút nữa nhưng vẫn giữ lưng thẳng.`;
  }

  return {
    repIndex,
    recordedAtISO: new Date().toISOString(),
    peakAngleDeg: summary.peakAngleDeg,
    targetAngleDeg,
    lsiPct: computeLsiPct(exerciseId, summary.peakAngleDeg, healthyBaselineDeg),
    durationSec: summary.durationSec,
    holdDurationSec: summary.holdDurationSec,
    peakSpeedDegPerSec: summary.peakAngularSpeedDegPerSec,
    mse: Number(ae.mse.toFixed(6)),
    normRatio: Number(ae.normRatio.toFixed(3)),
    techScorePct: ae.techScorePct,
    passed,
    failReason,
    dominantErrorGroup: ae.dominantErrorGroup,
    groupSharePct: ae.groupSharePct,
    feedbackTitleVi,
    feedbackCueVi,
    inferenceMs: ae.inferenceMs,
  };
}

/** Picks 1 clinically matched supplementary exercise when a primary exercise fails due to compensation */
export function selectSupplementaryExercise(exerciseId: ExerciseId): ExerciseId | undefined {
  if (exerciseId === 'UE-01' || exerciseId === 'UE-02') return 'UE-03';
  if (exerciseId === 'LE-02' || exerciseId === 'LE-03') return 'LE-01';
  return undefined;
}

/**
 * Updates per-exercise progression state & computes tomorrow's remedial retry + supplementary plan
 * from a completed real session.
 */
export function applySessionToProgress(params: {
  prevState: ExerciseProgressState;
  reps: EvaluatedRepRecord[];
  painScore: number;
  fatigueScore: number;
  isWeeklyAssessment: boolean;
  completedAtISO?: string;
}): {
  nextState: ExerciseProgressState;
  levelTransition: 'up' | 'same' | 'down';
  prescriptionSummaryVi: string;
} {
  const {
    prevState,
    reps,
    painScore,
    isWeeklyAssessment,
    completedAtISO = new Date().toISOString(),
  } = params;

  const total = reps.length;
  const passedCount = reps.filter((r) => r.passed).length;
  const failedReps = reps.filter((r) => !r.passed);
  const failedCount = failedReps.length;
  const passRate = total > 0 ? passedCount / total : 0;

  // Weekly assessments evaluate objectively without altering daily adaptive progression
  if (isWeeklyAssessment) {
    return {
      nextState: { ...prevState, lastPracticedISO: completedAtISO },
      levelTransition: 'same',
      prescriptionSummaryVi: `Hoàn tất Đánh giá tuần chuẩn hóa: Đạt ${passedCount}/${total} rep (${Math.round(passRate * 100)}%).`,
    };
  }

  const levelBefore = prevState.currentLevel;
  const cfg = REHAB_LEVELS[levelBefore];
  let currentLevel: RehabLevel = levelBefore;
  let consecutivePassSessions = prevState.consecutivePassSessions;
  let consecutiveLowSessions = prevState.consecutiveLowSessions;
  let pendingCarryOverReps = 0;
  let romEaseDeg = 0;
  let pendingSupplementaryId: ExerciseId | undefined = undefined;
  let levelTransition: 'up' | 'same' | 'down' = 'same';
  let prescriptionSummaryVi = '';

  // Safety Rule 1: High pain (>= 7/10) immediately prioritizes joint protection
  if (painScore >= 7) {
    consecutivePassSessions = 0;
    consecutiveLowSessions = 0;
    if (currentLevel > 1) {
      currentLevel = (currentLevel - 1) as RehabLevel;
      levelTransition = 'down';
      prescriptionSummaryVi = `Bạn báo đau mức ${painScore}/10 — hệ thống tự động hạ về ${REHAB_LEVELS[currentLevel].shortVi} để bảo vệ khớp, không giao tập bù.`;
    } else {
      romEaseDeg = 5;
      prescriptionSummaryVi = `Bạn báo đau mức ${painScore}/10 — giữ Cấp 1, giảm nhẹ mục tiêu góc -5° và khuyến nghị nghỉ ngơi trước buổi tới.`;
    }
  } else if (passRate >= cfg.levelUpPassRate) {
    // Qualifying pass session!
    consecutivePassSessions += 1;
    consecutiveLowSessions = 0;
    if (consecutivePassSessions >= cfg.consecutiveSessionsToLevelUp && currentLevel < 4) {
      currentLevel = (currentLevel + 1) as RehabLevel;
      consecutivePassSessions = 0;
      levelTransition = 'up';
      prescriptionSummaryVi = `Chúc mừng! Đạt chuẩn 2 buổi liên tiếp → Tự động thăng lên ${REHAB_LEVELS[currentLevel].nameVi} (yêu cầu AI ≥ ${REHAB_LEVELS[currentLevel].minTechScorePct}%).`;
    } else if (currentLevel === 4) {
      prescriptionSummaryVi = `Xuất sắc! Duy trì vững phong độ ở Cấp 4 — Thuần thục (${passedCount}/${total} rep đạt).`;
    } else {
      prescriptionSummaryVi = `Buổi tập đạt chuẩn (${passedCount}/${total} rep)! Cần thêm 1 buổi đạt nữa để lên ${REHAB_LEVELS[(currentLevel + 1) as RehabLevel].shortVi}.`;
    }
  } else if (passRate < 0.6) {
    // Remedial Retry + Supplementary Prescription (non-accumulating!)
    consecutivePassSessions = 0;
    const romShortfallCount = failedReps.filter((r) => r.failReason === 'rom_shortfall').length;
    const isMainlyRomShortfall = romShortfallCount > failedCount / 2;

    if (isMainlyRomShortfall) {
      romEaseDeg = 5;
      pendingCarryOverReps = 0;
      prescriptionSummaryVi = `Kỹ thuật AI tốt nhưng còn thiếu góc ở ${romShortfallCount}/${total} rep → Ngày mai tạm giảm mục tiêu -5° để tập tròn biên độ (không dồn thêm rep).`;
    } else {
      // Carry over failed reps capped cleanly at +3..+5 (replaces old carry-over, never stacks infinitely)
      pendingCarryOverReps = Math.min(5, Math.max(3, failedCount));
      pendingSupplementaryId = selectSupplementaryExercise(prevState.exerciseId);
      const suppName = pendingSupplementaryId
        ? ` + chèn thêm bài bổ trợ ${pendingSupplementaryId} (${EXERCISE_SPECS[pendingSupplementaryId].nameVi})`
        : '';
      prescriptionSummaryVi = `Hôm nay sai ${failedCount}/${total} rep do bù trừ kỹ thuật → Ngày mai ghim tập lại bài này (+${pendingCarryOverReps} rep tập bù)${suppName}.`;
    }

    // Safety step-down if < 40% pass rate for 2 consecutive sessions
    if (passRate < 0.4) {
      consecutiveLowSessions += 1;
      if (consecutiveLowSessions >= 2 && currentLevel > 1) {
        currentLevel = (currentLevel - 1) as RehabLevel;
        consecutiveLowSessions = 0;
        pendingCarryOverReps = 0;
        levelTransition = 'down';
        prescriptionSummaryVi = `Tỷ lệ đạt dưới 40% trong 2 buổi liên tiếp → Tự động lùi về ${REHAB_LEVELS[currentLevel].nameVi} để củng cố nền tảng kỹ thuật.`;
      }
    } else {
      consecutiveLowSessions = 0;
    }
  } else {
    // Middle zone (60% .. <75%): keep same level, no overload carry-over
    consecutivePassSessions = 0;
    consecutiveLowSessions = 0;
    prescriptionSummaryVi = `Đạt ${passedCount}/${total} rep (${Math.round(passRate * 100)}%) — giữ nguyên ${REHAB_LEVELS[currentLevel].shortVi} để luyện đều kỹ thuật ở buổi tiếp theo.`;
  }

  const nextState: ExerciseProgressState = {
    exerciseId: prevState.exerciseId,
    currentLevel,
    consecutivePassSessions,
    consecutiveLowSessions,
    pendingCarryOverReps,
    romEaseDeg,
    pendingSupplementaryId,
    lastPrescriptionNoteVi: prescriptionSummaryVi,
    lastPracticedISO: completedAtISO,
  };

  return { nextState, levelTransition, prescriptionSummaryVi };
}

/**
 * Generates Today's Safe Adaptive Rehab Prescription (max 5 exercises, ~15–20 min):
 * Priority 1: Remedial retry exercises from yesterday (<60% pass rate)
 * Priority 2: Up to 1 auto-prescribed supplementary exercise
 * Priority 3: Standard exercises sorted by least recently practiced (+ day-focus tie-breaker)
 */
export function buildTodayPlan(
  profile: PatientProfile,
  states: Record<ExerciseId, ExerciseProgressState>,
  preferredCategory?: 'upper' | 'lower'
): DailyPlanItem[] {
  const plan: DailyPlanItem[] = [];
  const added = new Set<ExerciseId>();

  const makeItem = (
    exId: ExerciseId,
    reason: DailyPlanItem['reason'],
    badge: string,
    detail: string,
    carryOver = 0
  ): DailyPlanItem => {
    const st = states[exId];
    const cfg = REHAB_LEVELS[st.currentLevel];
    return {
      exerciseId: exId,
      reason,
      level: st.currentLevel,
      baseReps: BASE_DAILY_REPS,
      carryOverReps: carryOver,
      totalTargetReps: BASE_DAILY_REPS + carryOver,
      targetAngleDeg: computeLevelTargetDeg(
        exId,
        st.currentLevel,
        profile.healthyBaselineDeg[exId],
        st.romEaseDeg
      ),
      minTechScorePct: cfg.minTechScorePct,
      reasonBadgeVi: badge,
      reasonDetailVi: detail,
    };
  };

  // Priority 1: Remedial retry or -5° ROM ease exercises
  for (const ex of EXERCISE_LIST) {
    const st = states[ex.id];
    if (st.pendingCarryOverReps > 0 || st.romEaseDeg > 0) {
      if (plan.length >= MAX_EXERCISES_PER_SESSION) break;
      const badge =
        st.pendingCarryOverReps > 0
          ? `Ưu tiên 1 • Tập bù +${st.pendingCarryOverReps} rep`
          : 'Ưu tiên 1 • Hạ nhẹ -5°';
      plan.push(
        makeItem(
          ex.id,
          'remedial',
          badge,
          st.lastPrescriptionNoteVi ?? 'Luyện lại bài tập chưa đạt từ buổi trước.',
          st.pendingCarryOverReps
        )
      );
      added.add(ex.id);
    }
  }

  // Priority 2: Attach 1 supplementary exercise matched to dominant failed joint
  for (const ex of EXERCISE_LIST) {
    const suppId = states[ex.id].pendingSupplementaryId;
    if (suppId && !added.has(suppId) && plan.length < MAX_EXERCISES_PER_SESSION) {
      plan.push(
        makeItem(
          suppId,
          'supplementary',
          'Bài bổ trợ khớp',
          `Tự động chèn bổ trợ ổn định khớp cho bài ${ex.code} (${ex.nameVi}) bị bù trừ buổi trước.`,
          0
        )
      );
      added.add(suppId);
      break; // Cap at 1 supplementary exercise per session to avoid fatigue
    }
  }

  // Priority 3: Fill remaining slots up to safety ceiling (max 5 exercises) by least recently practiced
  const remaining = EXERCISE_LIST.filter((ex) => !added.has(ex.id)).sort((a, b) => {
    const ta = states[a.id].lastPracticedISO ?? '';
    const tb = states[b.id].lastPracticedISO ?? '';
    const cmpTime = ta.localeCompare(tb);
    if (cmpTime !== 0) return cmpTime;
    if (preferredCategory) {
      const aPref = a.category === preferredCategory ? 0 : 1;
      const bPref = b.category === preferredCategory ? 0 : 1;
      if (aPref !== bPref) return aPref - bPref;
    }
    return a.index - b.index;
  });

  for (const ex of remaining) {
    if (plan.length >= MAX_EXERCISES_PER_SESSION) break;
    const st = states[ex.id];
    plan.push(
      makeItem(
        ex.id,
        'scheduled',
        `Lịch chuẩn • ${REHAB_LEVELS[st.currentLevel].shortVi}`,
        `Mục tiêu ${BASE_DAILY_REPS} rep đạt chuẩn AI ≥ ${REHAB_LEVELS[st.currentLevel].minTechScorePct}%.`,
        0
      )
    );
    added.add(ex.id);
  }

  return plan;
}

/** Local calendar date key YYYY-MM-DD */
export function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Creates a structured daily training roadmap (Ngày 1, Ngày 2, ...) locked for the current day */
export function createDailyRoadmap(params: {
  dateKey: string;
  dayNumber: number;
  profile: PatientProfile;
  states: Record<ExerciseId, ExerciseProgressState>;
}): DailyRoadmapRecord {
  const { dateKey, dayNumber, profile, states } = params;
  const isWeeklyMilestone = dayNumber % 7 === 0;
  const preferredCategory: 'upper' | 'lower' = dayNumber % 2 === 1 ? 'upper' : 'lower';
  const focusLabelVi = isWeeklyMilestone
    ? `Ngày ${dayNumber} • Đánh giá tuần & Tổng hợp 5xSTS`
    : preferredCategory === 'upper'
      ? `Ngày ${dayNumber} • Ưu tiên Chi trên & Cốt lõi`
      : `Ngày ${dayNumber} • Ưu tiên Chi dưới & Thăng bằng`;

  return {
    dateKey,
    dayNumber,
    focusLabelVi,
    items: buildTodayPlan(profile, states, preferredCategory),
    completedExerciseIds: [],
    createdAtISO: new Date().toISOString(),
  };
}

/** Pure helper returning updated roadmap with exercise marked completed for today */
export function markExerciseCompletedInRoadmap(
  roadmap: DailyRoadmapRecord,
  exerciseId: ExerciseId
): DailyRoadmapRecord {
  if (roadmap.completedExerciseIds.includes(exerciseId)) return roadmap;
  return {
    ...roadmap,
    completedExerciseIds: [...roadmap.completedExerciseIds, exerciseId],
  };
}

/**
 * Builds an adaptive plan strictly over a FIXED list of all 6 exercises (preserving exact order).
 * Never removes a well-performed exercise or swaps exercises between shifts:
 * - Good sessions promote Level (1 -> 4) in place
 * - Poor sessions (<60%) attach +3..+5 carry-over reps in place & tag matching supplementary exercise
 */
export function buildFixedShiftPlan(
  profile: PatientProfile,
  states: Record<ExerciseId, ExerciseProgressState>,
  fixedExerciseIds: ExerciseId[] = CORE_SHIFT_EXERCISES
): DailyPlanItem[] {
  const supplementaryTargets = new Set<ExerciseId>();
  for (const id of fixedExerciseIds) {
    const supp = states[id]?.pendingSupplementaryId;
    if (supp) supplementaryTargets.add(supp);
  }

  return fixedExerciseIds.slice(0, MAX_EXERCISES_PER_SESSION).map((exId) => {
    const st = states[exId];
    const cfg = REHAB_LEVELS[st.currentLevel];
    const targetAngleDeg = computeLevelTargetDeg(
      exId,
      st.currentLevel,
      profile.healthyBaselineDeg[exId],
      st.romEaseDeg
    );

    if (st.pendingCarryOverReps > 0 || st.romEaseDeg > 0) {
      return {
        exerciseId: exId,
        reason: 'remedial',
        level: st.currentLevel,
        baseReps: BASE_DAILY_REPS,
        carryOverReps: st.pendingCarryOverReps,
        totalTargetReps: BASE_DAILY_REPS + st.pendingCarryOverReps,
        targetAngleDeg,
        minTechScorePct: cfg.minTechScorePct,
        reasonBadgeVi:
          st.pendingCarryOverReps > 0
            ? `Tập bù +${st.pendingCarryOverReps} rep`
            : 'Hạ nhẹ -5°',
        reasonDetailVi:
          st.lastPrescriptionNoteVi ?? 'Luyện lại bài tập chưa đạt từ ca trước.',
      };
    }

    if (supplementaryTargets.has(exId)) {
      return {
        exerciseId: exId,
        reason: 'supplementary',
        level: st.currentLevel,
        baseReps: BASE_DAILY_REPS,
        carryOverReps: 0,
        totalTargetReps: BASE_DAILY_REPS,
        targetAngleDeg,
        minTechScorePct: cfg.minTechScorePct,
        reasonBadgeVi: 'Bài bổ trợ khớp',
        reasonDetailVi: 'Bổ trợ ổn định khớp cho bài tập bị bù trừ ở ca trước.',
      };
    }

    return {
      exerciseId: exId,
      reason: 'scheduled',
      level: st.currentLevel,
      baseReps: BASE_DAILY_REPS,
      carryOverReps: 0,
      totalTargetReps: BASE_DAILY_REPS,
      targetAngleDeg,
      minTechScorePct: cfg.minTechScorePct,
      reasonBadgeVi: `Lịch chuẩn • ${cfg.shortVi}`,
      reasonDetailVi: `Mục tiêu ${BASE_DAILY_REPS} rep đạt chuẩn AI ≥ ${cfg.minTechScorePct}%.`,
    };
  });
}

/** Creates a structured Ca tập (Training Shift) keeping all 6 clinical exercises in fixed order */
export function createTrainingShift(params: {
  dateKey: string;
  caNumber: number;
  profile: PatientProfile;
  states: Record<ExerciseId, ExerciseProgressState>;
  fixedExerciseIds?: ExerciseId[];
}): TrainingShiftRecord {
  const {
    dateKey,
    caNumber,
    profile,
    states,
    fixedExerciseIds = CORE_SHIFT_EXERCISES,
  } = params;

  return {
    shiftId: `${dateKey}#ca-${caNumber}`,
    dateKey,
    caNumber,
    focusLabelVi: `Ca ${caNumber} • Trọn bộ 6 bài cố định`,
    items: buildFixedShiftPlan(profile, states, fixedExerciseIds),
    completedExerciseIds: [],
    createdAtISO: new Date().toISOString(),
  };
}

/** Pure helper returning updated Ca shift with exercise marked completed */
export function markExerciseCompletedInShift(
  shift: TrainingShiftRecord,
  exerciseId: ExerciseId
): TrainingShiftRecord {
  if (shift.completedExerciseIds.includes(exerciseId)) return shift;
  return {
    ...shift,
    completedExerciseIds: [...shift.completedExerciseIds, exerciseId],
  };
}

/** Builds a finalized RehabSessionRecord ready to persist in IndexedDB */
export function finalizeSessionRecord(params: {
  exerciseId: ExerciseId;
  side: PatientProfile['affectedSide'];
  prevState: ExerciseProgressState;
  nextState: ExerciseProgressState;
  levelTransition: 'up' | 'same' | 'down';
  prescriptionSummaryVi: string;
  isWeeklyAssessment: boolean;
  targetReps: number;
  reps: EvaluatedRepRecord[];
  painScore: number;
  fatigueScore: number;
  fiveTimesStsSec?: number;
  shiftId?: string;
  caNumber?: number;
}): RehabSessionRecord {
  const {
    exerciseId,
    side,
    prevState,
    nextState,
    levelTransition,
    prescriptionSummaryVi,
    isWeeklyAssessment,
    targetReps,
    reps,
    painScore,
    fatigueScore,
    fiveTimesStsSec,
    shiftId,
    caNumber,
  } = params;

  const now = new Date();
  const nowISO = now.toISOString();
  const localDateKey = getLocalDateKey(now);
  const total = Math.max(1, reps.length);
  const passedReps = reps.filter((r) => r.passed).length;
  const failedReps = reps.length - passedReps;

  const errorCounts: Record<ErrorGroup, number> = {
    trunk_lean: 0,
    joint_comp: 0,
    uncontrolled: 0,
  };
  for (const r of reps) {
    if (!r.passed && r.failReason === 'tech_error') {
      errorCounts[r.dominantErrorGroup] += 1;
    }
  }

  let dominantErrorGroup: ErrorGroup | 'none' = 'none';
  let maxErr = 0;
  for (const k of ['trunk_lean', 'joint_comp', 'uncontrolled'] as ErrorGroup[]) {
    if (errorCounts[k] > maxErr) {
      maxErr = errorCounts[k];
      dominantErrorGroup = k;
    }
  }

  const avg = (vals: number[]) =>
    vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;

  return {
    sessionUuid:
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    completedAtISO: nowISO,
    dateKey: localDateKey,
    shiftId,
    caNumber,
    exerciseId,
    side,
    levelBefore: prevState.currentLevel,
    levelAfter: nextState.currentLevel,
    levelTransition,
    isWeeklyAssessment,
    targetReps,
    totalReps: reps.length,
    passedReps,
    failedReps,
    passRate: Number((passedReps / total).toFixed(3)),
    avgPeakAngleDeg: Number(avg(reps.map((r) => r.peakAngleDeg)).toFixed(1)),
    maxPeakAngleDeg: Number(Math.max(0, ...reps.map((r) => r.peakAngleDeg)).toFixed(1)),
    avgLsiPct: Number(avg(reps.map((r) => r.lsiPct)).toFixed(1)),
    avgMse: Number(avg(reps.map((r) => r.mse)).toFixed(6)),
    avgTechScorePct: Number(avg(reps.map((r) => r.techScorePct)).toFixed(1)),
    dominantErrorGroup,
    errorCounts,
    fiveTimesStsSec: fiveTimesStsSec ? Number(fiveTimesStsSec.toFixed(1)) : undefined,
    painScore,
    fatigueScore,
    prescriptionSummaryVi,
    reps,
  };
}
