/**
 * 100% Real-Data Clinical Persistence Layer (IndexedDB via Dexie.js).
 * Completely isolated from the Phase 1 dataset collector database (NeuroRehabDataset_v2).
 * NEVER pre-seeds fake sessions — every record comes from real webcam repetitions.
 */

import Dexie, { type Table } from 'dexie';
import {
  createDefaultExerciseStates,
  createDefaultProfile,
} from '../core/rehabEngine';
import type { ExerciseId } from '../types/dataset';
import type {
  ExerciseProgressState,
  PatientProfile,
  RehabSessionRecord,
} from '../types/rehab';

class RehabClinicalDB extends Dexie {
  profile!: Table<PatientProfile, string>;
  exerciseStates!: Table<ExerciseProgressState, ExerciseId>;
  sessions!: Table<RehabSessionRecord, number>;

  constructor() {
    super('NeuroRehabClinical_v3');
    this.version(1).stores({
      profile: 'id',
      exerciseStates: 'exerciseId',
      sessions: '++id, &sessionUuid, dateKey, exerciseId, completedAtISO, isWeeklyAssessment',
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

export async function resetAllRehabProgress(): Promise<void> {
  await rehabDb.sessions.clear();
  await rehabDb.exerciseStates.clear();
  const freshStates = createDefaultExerciseStates();
  await rehabDb.exerciseStates.bulkPut(Object.values(freshStates));
}
