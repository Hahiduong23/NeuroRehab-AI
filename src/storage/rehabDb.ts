/**
 * 100% Real-Data Clinical Persistence Layer (IndexedDB via Dexie.js).
 * Completely isolated from the Phase 1 dataset collector database (NeuroRehabDataset_v2).
 * Supports multiple Ca tập (Training Shifts: Ca 1, Ca 2, ...) inside each real calendar date.
 */

import Dexie, { type Table } from 'dexie';
import {
  buildFixedShiftPlan,
  CORE_SHIFT_EXERCISES,
  createDefaultExerciseStates,
  createDefaultProfile,
  createTrainingShift,
  getLocalDateKey,
  markExerciseCompletedInShift,
} from '../core/rehabEngine';
import type { ExerciseId } from '../types/dataset';
import type {
  DailyRoadmapRecord,
  ExerciseProgressState,
  PatientProfile,
  RehabSessionRecord,
  TrainingShiftRecord,
} from '../types/rehab';

class RehabClinicalDB extends Dexie {
  profile!: Table<PatientProfile, string>;
  exerciseStates!: Table<ExerciseProgressState, ExerciseId>;
  sessions!: Table<RehabSessionRecord, number>;
  dailyPlans!: Table<DailyRoadmapRecord, string>;
  trainingShifts!: Table<TrainingShiftRecord, string>;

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
    this.version(3).stores({
      profile: 'id',
      exerciseStates: 'exerciseId',
      sessions: '++id, &sessionUuid, dateKey, shiftId, exerciseId, completedAtISO, isWeeklyAssessment',
      dailyPlans: 'dateKey, dayNumber, createdAtISO',
      trainingShifts: 'shiftId, dateKey, caNumber, createdAtISO',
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

export async function loadAllTrainingShifts(): Promise<TrainingShiftRecord[]> {
  return rehabDb.trainingShifts.orderBy('createdAtISO').toArray();
}

/**
 * Loads all Ca tập (Training Shifts) for TODAY's real calendar date, creating Ca 1 if none exist
 * and automatically syncing any real sessions recorded today into their matching Ca!
 */
export async function loadOrCreateTodayShifts(
  profile: PatientProfile,
  states: Record<ExerciseId, ExerciseProgressState>,
  sessions: RehabSessionRecord[]
): Promise<TrainingShiftRecord[]> {
  const todayKey = getLocalDateKey();
  const existingToday = (
    await rehabDb.trainingShifts.where('dateKey').equals(todayKey).toArray()
  ).sort((a, b) => a.caNumber - b.caNumber);

  // Sync checkmarks for Ca 1 from legacy/today sessions that don't yet have an explicit shiftId
  const legacyTodayDone = Array.from(
    new Set(
      sessions
        .filter(
          (s) =>
            getLocalDateKey(new Date(s.completedAtISO)) === todayKey &&
            !s.isWeeklyAssessment &&
            (!s.caNumber || s.caNumber === 1)
        )
        .map((s) => s.exerciseId)
    )
  );

  if (existingToday.length === 0) {
    // Migrate today's previous dailyPlan completion status while guaranteeing all 6 core exercises
    const legacyPlan = await rehabDb.dailyPlans.get(todayKey);
    const ca1 = createTrainingShift({
      dateKey: todayKey,
      caNumber: 1,
      profile,
      states,
      fixedExerciseIds: CORE_SHIFT_EXERCISES,
    });
    ca1.completedExerciseIds = Array.from(
      new Set([...(legacyPlan?.completedExerciseIds ?? []), ...legacyTodayDone])
    );
    await rehabDb.trainingShifts.put(ca1);
    return [ca1];
  }

  // Upgrade any existing legacy 5-exercise shifts today to include all 6 core exercises (preserves order & checkmarks!)
  for (let i = 0; i < existingToday.length; i++) {
    const sh = existingToday[i];
    const hasAllSix = CORE_SHIFT_EXERCISES.every((id) =>
      sh.items.some((it) => it.exerciseId === id)
    );
    let nextShift = sh;
    let changed = false;

    if (!hasAllSix) {
      const existingIds = sh.items.map((it) => it.exerciseId);
      const missingIds = CORE_SHIFT_EXERCISES.filter((id) => !existingIds.includes(id));
      const missingItems = buildFixedShiftPlan(profile, states, missingIds);
      nextShift = {
        ...nextShift,
        focusLabelVi: `Ca ${nextShift.caNumber} • Trọn bộ 6 bài cố định`,
        items: [...nextShift.items, ...missingItems],
      };
      changed = true;
    }

    if (nextShift.caNumber === 1) {
      const merged = Array.from(new Set([...nextShift.completedExerciseIds, ...legacyTodayDone]));
      if (merged.length !== nextShift.completedExerciseIds.length) {
        nextShift = { ...nextShift, completedExerciseIds: merged };
        changed = true;
      }
    }

    if (changed) {
      await rehabDb.trainingShifts.put(nextShift);
      existingToday[i] = nextShift;
    }
  }

  return existingToday;
}

/** Creates a brand-new Ca (Ca 2, Ca 3, ...) keeping all 6 exercises in stable order (updating levels & carry-over reps in place) */
export async function createNextShiftForToday(
  profile: PatientProfile,
  states: Record<ExerciseId, ExerciseProgressState>
): Promise<TrainingShiftRecord> {
  const todayKey = getLocalDateKey();
  const existingToday = (
    await rehabDb.trainingShifts.where('dateKey').equals(todayKey).toArray()
  ).sort((a, b) => a.caNumber - b.caNumber);

  const prevShift = existingToday[existingToday.length - 1];
  const nextCa = prevShift ? prevShift.caNumber + 1 : 1;
  const prevIds = prevShift?.items.map((it) => it.exerciseId) ?? [];
  const fixedExerciseIds =
    prevIds.length >= CORE_SHIFT_EXERCISES.length
      ? prevIds
      : [...prevIds, ...CORE_SHIFT_EXERCISES.filter((id) => !prevIds.includes(id))];

  const fresh = createTrainingShift({
    dateKey: todayKey,
    caNumber: nextCa,
    profile,
    states,
    fixedExerciseIds,
  });
  await rehabDb.trainingShifts.put(fresh);
  return fresh;
}

/** Marks an exercise completed inside a specific Ca tập */
export async function markShiftExerciseDone(
  shiftId: string,
  exerciseId: ExerciseId
): Promise<TrainingShiftRecord | null> {
  const existing = await rehabDb.trainingShifts.get(shiftId);
  if (!existing) return null;
  const updated = markExerciseCompletedInShift(existing, exerciseId);
  await rehabDb.trainingShifts.put(updated);
  return updated;
}

export async function resetAllRehabProgress(): Promise<void> {
  await rehabDb.sessions.clear();
  await rehabDb.exerciseStates.clear();
  await rehabDb.dailyPlans.clear();
  await rehabDb.trainingShifts.clear();
  const freshStates = createDefaultExerciseStates();
  await rehabDb.exerciseStates.bulkPut(Object.values(freshStates));
}
