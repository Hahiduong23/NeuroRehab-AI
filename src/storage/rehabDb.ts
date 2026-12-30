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

/** Loads the active daily roadmap (latest created roadmap or auto-creates a fresh day on calendar rollover) */
export async function loadOrCreateActiveRoadmap(
  profile: PatientProfile,
  states: Record<ExerciseId, ExerciseProgressState>
): Promise<DailyRoadmapRecord> {
  const todayKey = getLocalDateKey();
  const all = await rehabDb.dailyPlans.orderBy('dayNumber').toArray();
  const latest = all[all.length - 1];

  // If latest roadmap is for today OR was manually stepped ahead as the active day, keep it active
  if (latest && latest.dateKey >= todayKey) {
    return latest;
  }

  const nextDayNum = latest ? latest.dayNumber + 1 : 1;
  const fresh = createDailyRoadmap({
    dateKey: todayKey,
    dayNumber: nextDayNum,
    profile,
    states,
  });
  await rehabDb.dailyPlans.put(fresh);
  return fresh;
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

/** Generates and activates the next training day roadmap (carrying over remedial retries + supplementary) */
export async function advanceToNextTrainingDay(
  profile: PatientProfile,
  states: Record<ExerciseId, ExerciseProgressState>
): Promise<DailyRoadmapRecord> {
  const all = await rehabDb.dailyPlans.orderBy('dayNumber').toArray();
  const latest = all[all.length - 1];
  const nextDayNum = latest ? latest.dayNumber + 1 : 1;

  // Step dateKey by +1 calendar day beyond the latest active roadmap so ordering stays monotonic
  const baseDate = latest ? new Date(`${latest.dateKey}T12:00:00`) : new Date();
  if (latest) {
    baseDate.setDate(baseDate.getDate() + 1);
  }
  const nextDateKey = getLocalDateKey(baseDate);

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
