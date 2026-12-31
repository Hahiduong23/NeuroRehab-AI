import { describe, expect, it } from 'vitest';
import {
  applySessionToProgress,
  buildTodayPlan,
  computeLevelTargetDeg,
  createDailyRoadmap,
  createDefaultExerciseStates,
  createDefaultProfile,
  createTrainingShift,
  evaluateRepForLevel,
  markExerciseCompletedInRoadmap,
  markExerciseCompletedInShift,
  MAX_EXERCISES_PER_SESSION,
} from '../rehabEngine';
import type { AutoencoderEvaluation } from '../../ai/autoencoderEngine';
import type { RepSummaryMeta } from '../../types/dataset';

function makeRepSummary(peakDeg: number): RepSummaryMeta {
  return {
    durationSec: 4.5,
    peakAngleDeg: peakDeg,
    minAngleDeg: 18,
    excursionDeg: peakDeg - 18,
    peakAngularSpeedDegPerSec: 70,
    holdDurationSec: 1.8,
    maxRelTrunkDeg: 5,
    minVisibility: 0.95,
    rawFrameCount: 180,
  };
}

function makeAeEval(scorePct: number, group: 'trunk_lean' | 'joint_comp' | 'uncontrolled' = 'trunk_lean'): AutoencoderEvaluation {
  return {
    mse: scorePct >= 70 ? 0.002 : 0.025,
    normRatio: scorePct >= 70 ? 0.5 : 2.5,
    techScorePct: scorePct,
    perFeatureMse: new Array(19).fill(0.002),
    dominantErrorGroup: group,
    groupScores: { trunk_lean: 10, joint_comp: 2, uncontrolled: 1 },
    groupSharePct: { trunk_lean: 77, joint_comp: 15, uncontrolled: 8 },
    faultyLandmarkIndices: [11, 12, 23, 24],
    feedbackTitleVi: 'Lỗi: Ngả lưng bù trừ',
    feedbackCueVi: 'Giữ thẳng trục cột sống.',
    inferenceMs: 0.2,
    reconstructed32x19: [],
  };
}

describe('Adaptive 4-Level Rehab Progression & Remedial Plan Engine', () => {
  it('promotes patient from Level 1 to Level 2 after 2 consecutive qualifying sessions', () => {
    const states = createDefaultExerciseStates();
    const s0 = states['UE-01'];
    const targetL1 = computeLevelTargetDeg('UE-01', 1, 150);

    const goodReps = Array.from({ length: 5 }, (_, i) =>
      evaluateRepForLevel({
        repIndex: i + 1,
        exerciseId: 'UE-01',
        level: 1,
        healthyBaselineDeg: 150,
        summary: makeRepSummary(targetL1 + 8),
        ae: makeAeEval(82),
      })
    );
    expect(goodReps.every((r) => r.passed)).toBe(true);

    // Session 1: stays Level 1 with consecutivePassSessions = 1
    const r1 = applySessionToProgress({
      prevState: s0,
      reps: goodReps,
      painScore: 2,
      fatigueScore: 3,
      isWeeklyAssessment: false,
    });
    expect(r1.nextState.currentLevel).toBe(1);
    expect(r1.nextState.consecutivePassSessions).toBe(1);
    expect(r1.levelTransition).toBe('same');

    // Session 2: promotes cleanly to Level 2!
    const r2 = applySessionToProgress({
      prevState: r1.nextState,
      reps: goodReps,
      painScore: 1,
      fatigueScore: 2,
      isWeeklyAssessment: false,
    });
    expect(r2.nextState.currentLevel).toBe(2);
    expect(r2.levelTransition).toBe('up');
    expect(r2.nextState.consecutivePassSessions).toBe(0);
  });

  it('assigns non-accumulating remedial carry-over reps + supplementary exercise when passRate < 60%', () => {
    const profile = createDefaultProfile();
    const states = createDefaultExerciseStates();

    // 2 passed, 3 failed due to compensation (40% pass rate)
    const reps = [
      evaluateRepForLevel({ repIndex: 1, exerciseId: 'UE-01', level: 1, healthyBaselineDeg: 150, summary: makeRepSummary(85), ae: makeAeEval(80) }),
      evaluateRepForLevel({ repIndex: 2, exerciseId: 'UE-01', level: 1, healthyBaselineDeg: 150, summary: makeRepSummary(85), ae: makeAeEval(82) }),
      evaluateRepForLevel({ repIndex: 3, exerciseId: 'UE-01', level: 1, healthyBaselineDeg: 150, summary: makeRepSummary(85), ae: makeAeEval(45, 'joint_comp') }),
      evaluateRepForLevel({ repIndex: 4, exerciseId: 'UE-01', level: 1, healthyBaselineDeg: 150, summary: makeRepSummary(85), ae: makeAeEval(42, 'joint_comp') }),
      evaluateRepForLevel({ repIndex: 5, exerciseId: 'UE-01', level: 1, healthyBaselineDeg: 150, summary: makeRepSummary(85), ae: makeAeEval(48, 'trunk_lean') }),
    ];

    const res = applySessionToProgress({
      prevState: states['UE-01'],
      reps,
      painScore: 2,
      fatigueScore: 3,
      isWeeklyAssessment: false,
    });
    expect(res.nextState.pendingCarryOverReps).toBe(3);
    expect(res.nextState.pendingSupplementaryId).toBe('UE-03');

    states['UE-01'] = res.nextState;
    const plan = buildTodayPlan(profile, states);
    expect(plan.length).toBeLessThanOrEqual(MAX_EXERCISES_PER_SESSION);
    expect(plan[0].exerciseId).toBe('UE-01');
    expect(plan[0].reason).toBe('remedial');
    expect(plan[0].totalTargetReps).toBe(8); // 5 base + 3 carry-over
    expect(plan[1].exerciseId).toBe('UE-03');
    expect(plan[1].reason).toBe('supplementary');
  });

  it('protects patient by stepping down on severe pain >= 7/10 without assigning extra reps', () => {
    const states = createDefaultExerciseStates();
    states['LE-02'].currentLevel = 3;
    const reps = [
      evaluateRepForLevel({ repIndex: 1, exerciseId: 'LE-02', level: 3, healthyBaselineDeg: 166, summary: makeRepSummary(150), ae: makeAeEval(85) }),
    ];
    const res = applySessionToProgress({
      prevState: states['LE-02'],
      reps,
      painScore: 8,
      fatigueScore: 7,
      isWeeklyAssessment: false,
    });
    expect(res.nextState.currentLevel).toBe(2);
    expect(res.levelTransition).toBe('down');
    expect(res.nextState.pendingCarryOverReps).toBe(0);
  });

  it('locks a 6-exercise daily roadmap, ticks completed exercises, and carries remedial retries to Day 2', () => {
    const profile = createDefaultProfile();
    const states = createDefaultExerciseStates();

    const day1 = createDailyRoadmap({
      dateKey: '2026-12-30',
      dayNumber: 1,
      profile,
      states,
    });
    expect(day1.items.length).toBe(MAX_EXERCISES_PER_SESSION);
    expect(day1.completedExerciseIds).toEqual([]);
    expect(day1.focusLabelVi).toContain('Ngày 1');

    const day1After = markExerciseCompletedInRoadmap(day1, 'UE-01');
    expect(day1After.completedExerciseIds).toEqual(['UE-01']);

    // Simulate failed UE-01 session -> Day 2 must pin UE-01 remedial + UE-03 supplementary
    const failedReps = Array.from({ length: 5 }, (_, i) =>
      evaluateRepForLevel({
        repIndex: i + 1,
        exerciseId: 'UE-01',
        level: 1,
        healthyBaselineDeg: 150,
        summary: makeRepSummary(80),
        ae: makeAeEval(i < 1 ? 82 : 40, 'joint_comp'),
      })
    );
    const prog = applySessionToProgress({
      prevState: states['UE-01'],
      reps: failedReps,
      painScore: 1,
      fatigueScore: 2,
      isWeeklyAssessment: false,
    });
    states['UE-01'] = prog.nextState;

    const day2 = createDailyRoadmap({
      dateKey: '2026-12-31',
      dayNumber: 2,
      profile,
      states,
    });
    expect(day2.dayNumber).toBe(2);
    expect(day2.items[0].exerciseId).toBe('UE-01');
    expect(day2.items[0].reason).toBe('remedial');
    expect(day2.items[0].carryOverReps).toBe(4);
    expect(day2.items[1].exerciseId).toBe('UE-03');
    expect(day2.items[1].reason).toBe('supplementary');
  });

  it('creates Ca 1 and Ca 2 shifts keeping all 6 exercises (UE-01..LE-03) even after completing one well', () => {
    const profile = createDefaultProfile();
    const states = createDefaultExerciseStates();

    const ca1 = createTrainingShift({
      dateKey: '2026-12-30',
      caNumber: 1,
      profile,
      states,
    });
    expect(ca1.shiftId).toBe('2026-12-30#ca-1');
    expect(ca1.caNumber).toBe(1);
    expect(ca1.items.length).toBe(MAX_EXERCISES_PER_SESSION);
    expect(ca1.items.map((i) => i.exerciseId)).toEqual(['UE-01', 'UE-02', 'UE-03', 'LE-01', 'LE-02', 'LE-03']);
    const ca1Ids = ca1.items.map((i) => i.exerciseId);

    const ca1Done = markExerciseCompletedInShift(ca1, ca1Ids[0]);
    expect(ca1Done.completedExerciseIds).toEqual([ca1Ids[0]]);

    // Mark UE-01 practiced very well -> Ca 2 must keep the EXACT same 5 exercises (never swap out UE-01)
    states[ca1Ids[0]].lastPracticedISO = new Date().toISOString();
    states[ca1Ids[0]].consecutivePassSessions = 1;

    const ca2 = createTrainingShift({
      dateKey: '2026-12-30',
      caNumber: 2,
      profile,
      states,
      fixedExerciseIds: ca1Ids,
    });
    expect(ca2.shiftId).toBe('2026-12-30#ca-2');
    expect(ca2.caNumber).toBe(2);
    expect(ca2.dateKey).toBe('2026-12-30');
    expect(ca2.items.map((i) => i.exerciseId)).toEqual(ca1Ids);
  });
});
