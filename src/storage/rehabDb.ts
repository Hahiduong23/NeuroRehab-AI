/**
 * 100% Real-Data Clinical Persistence Layer (IndexedDB via Dexie.js).
 * Completely isolated from the Phase 1 dataset collector database (NeuroRehabDataset_v2).
 * NEVER pre-seeds fake sessions — every record comes from real webcam repetitions.
 */

import Dexie, { type Table } from 'dexie';
import {
  createDailyRoadmap,
  createDefaultExerciseStates,
  createDefaultProfile,
  getLocalDateKey,
  markExerciseCompletedInRoadmap,
} from '../core/rehabEngine';
import type { ExerciseId } from '../types/dataset';
import type {
  DailyRoadmapRecord,
  ExerciseProgressState,
  PatientProfile,
  RehabSessionRecord,
} from '../types/rehab';

class RehabClinicalDB extends Dexie {
  profile!: Table<PatientProfile, string>;
  exerciseStates!: Table<ExerciseProgressState, ExerciseId>;
  sessions!: Table<RehabSessionRecord, number>;
  dailyPlans!: Table<DailyRoadmapRecord, string>;

  constructor() {
    super('NeuroRehabClinical_v3');
    this.version(1).stores({
      profile: 'id',
      exerciseStates: 'exerciseId',
      sessions: '++id, &sessionUuid, dateKey, exerciseId, completedAtISO, isWeeklyAssessment',
    });
    this.version(2).stores({
      profile: 'id',
      exerciseStates: 'exerciseId',
      sessions: '++id, &sessionUuid, dateKey, exerciseId, completedAtISO, isWeeklyAssessment',
      dailyPlans: 'dateKey, dayNumber, createdAtISO',
    });
  }
}

export const rehabDb = new RehabClinicalDB();

export async function loadPatientProfile(): Promise<PatientProfile> {
  const existing = await rehabDb.profile.get('default');
  if (existing) return existing;
  const fresh = createDefaultProfile();
  await rehabDb.profile.put(fresh);
  return fresh;
}

export async function savePatientProfile(profile: PatientProfile): Promise<void> {
  await rehabDb.profile.put({
    ...profile,
    id: 'default',
    updatedAtISO: new Date().toISOString(),
  });
}

export async function loadExerciseStates(): Promise<Record<ExerciseId, ExerciseProgressState>> {
  const defaults = createDefaultExerciseStates();
  const rows = await rehabDb.exerciseStates.toArray();
  for (const r of rows) {
    defaults[r.exerciseId] = r;
  }
  return defaults;
}

export async function saveExerciseState(state: ExerciseProgressState): Promise<void> {
  await rehabDb.exerciseStates.put(state);
}

export async function saveAllExerciseStates(
  states: Record<ExerciseId, ExerciseProgressState>
): Promise<void> {
  await rehabDb.exerciseStates.bulkPut(Object.values(states));
}

export async function addRehabSession(session: RehabSessionRecord): Promise<number> {
  const id = await rehabDb.sessions.add(session);
  return Number(id);
}

export async function loadAllRehabSessions(): Promise<RehabSessionRecord[]> {
  return rehabDb.sessions.orderBy('completedAtISO').toArray();
}

export async function deleteRehabSession(id: number): Promise<void> {
  await rehabDb.sessions.delete(id);
}

/**
 * Loads today's active roadmap (auto-healing any empty future simulated days so the user
 * never gets stuck on "Ngày 75", while preserving 100% of real sessions & progress).
 */
export async function loadOrCreateActiveRoadmap(
  profile: PatientProfile,
  states: Record<ExerciseId, ExerciseProgressState>,
  sessions: RehabSessionRecord[] = []
): Promise<DailyRoadmapRecord> {
  const todayKey = getLocalDateKey();
  const all = await rehabDb.dailyPlans.orderBy('dayNumber').toArray();

  // Auto-clean bloated future simulated days (> todayKey) that have zero completed work
  // or excessive jump (> 2 days into the future) so users can never stay trapped at Day 75
  const bloatedFuture = all.filter(
    (p) => p.dateKey > todayKey && (p.completedExerciseIds.length === 0 || p.dayNumber > 3)
  );
  if (bloatedFuture.length > 0) {
    await rehabDb.dailyPlans.bulkDelete(bloatedFuture.map((p) => p.dateKey));
  }

  const remaining = await rehabDb.dailyPlans.orderBy('dayNumber').toArray();
  const latest = remaining[remaining.length - 1];

  // Collect exercises that genuinely have a real session recorded today
  const todayDoneFromSessions = Array.from(
    new Set(
      sessions
        .filter((s) => s.dateKey === todayKey && !s.isWeeklyAssessment)
        .map((s) => s.exerciseId)
    )
  );

  // If latest roadmap is today (or a single valid simulated next-day preview with work), sync checkmarks
  if (latest && latest.dateKey === todayKey) {
    const mergedDone = Array.from(
      new Set([...latest.completedExerciseIds, ...todayDoneFromSessions])
    );
    if (mergedDone.length !== latest.completedExerciseIds.length) {
      const synced = { ...latest, completedExerciseIds: mergedDone };
      await rehabDb.dailyPlans.put(synced);
      return synced;
    }
    return latest;
  }

  if (latest && latest.dateKey > todayKey) {
    return latest;
  }

  // Compute authentic training day number from distinct real session days
  const pastDistinctDates = new Set(
    sessions.filter((s) => s.dateKey < todayKey).map((s) => s.dateKey)
  );
  const realDayNumber = pastDistinctDates.size + 1;

  const fresh = createDailyRoadmap({
    dateKey: todayKey,
    dayNumber: realDayNumber,
    profile,
    states,
  });
  fresh.completedExerciseIds = todayDoneFromSessions;
  await rehabDb.dailyPlans.put(fresh);
  return fresh;
}

/** Returns immediately to real calendar today (removes simulated future days, keeps 100% of real sessions) */
export async function resetRoadmapToRealToday(
  profile: PatientProfile,
  states: Record<ExerciseId, ExerciseProgressState>,
  sessions: RehabSessionRecord[]
): Promise<DailyRoadmapRecord> {
  const todayKey = getLocalDateKey();
  const all = await rehabDb.dailyPlans.toArray();
  const futureKeys = all.filter((p) => p.dateKey >= todayKey).map((p) => p.dateKey);
  if (futureKeys.length > 0) {
    await rehabDb.dailyPlans.bulkDelete(futureKeys);
  }
  return loadOrCreateActiveRoadmap(profile, states, sessions);
}

/** Marks an exercise completed with a green checkmark inside the active daily roadmap */
export async function markRoadmapExerciseDone(
  dateKey: string,
  exerciseId: ExerciseId
): Promise<DailyRoadmapRecord | null> {
  const existing = await rehabDb.dailyPlans.get(dateKey);
  if (!existing) return null;
  const updated = markExerciseCompletedInRoadmap(existing, exerciseId);
  await rehabDb.dailyPlans.put(updated);
  return updated;
}

/** Generates a fresh next-day adaptive roadmap (limited to +1 step beyond today for clean preview/demo) */
export async function advanceToNextTrainingDay(
  profile: PatientProfile,
  states: Record<ExerciseId, ExerciseProgressState>,
  sessions: RehabSessionRecord[] = []
): Promise<DailyRoadmapRecord> {
  const todayKey = getLocalDateKey();
  const pastDistinctDates = new Set(
    sessions.filter((s) => s.dateKey < todayKey).map((s) => s.dateKey)
  );
  const nextDayNum = pastDistinctDates.size + 2;

  // Always anchor preview to real tomorrow (today + 1 calendar day) so clicking never drifts to Day 75!
  const tomorrow = new Date(`${todayKey}T12:00:00`);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const nextDateKey = getLocalDateKey(tomorrow);

  // Clean any older future simulated rows
  const all = await rehabDb.dailyPlans.toArray();
  const staleFuture = all.filter((p) => p.dateKey > todayKey).map((p) => p.dateKey);
  if (staleFuture.length > 0) {
    await rehabDb.dailyPlans.bulkDelete(staleFuture);
  }

  const nextPlan = createDailyRoadmap({
    dateKey: nextDateKey,
    dayNumber: nextDayNum,
    profile,
    states,
  });
  await rehabDb.dailyPlans.put(nextPlan);
  return nextPlan;
}

export async function loadAllDailyRoadmaps(): Promise<DailyRoadmapRecord[]> {
  return rehabDb.dailyPlans.orderBy('dayNumber').toArray();
}

export async function resetAllRehabProgress(): Promise<void> {
  await rehabDb.sessions.clear();
  await rehabDb.exerciseStates.clear();
  await rehabDb.dailyPlans.clear();
  const freshStates = createDefaultExerciseStates();
  await rehabDb.exerciseStates.bulkPut(Object.values(freshStates));
}
