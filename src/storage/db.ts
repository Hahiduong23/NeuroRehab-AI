/**
 * Local-first IndexedDB persistence using Dexie.js.
 * Stores patient profiles, bilateral baseline calibrations, and longitudinal session logs
 * 100% locally in the patient's browser (zero backend required for GitHub Pages).
 */

import Dexie, { type Table } from 'dexie';
import { CLINICAL_EXERCISES } from '../clinical/exercises';
import { scoreSession } from '../clinical/recoveryScorer';
import type {
  BaselineCalibration,
  ExerciseId,
  PatientProfile,
  RepMetric,
  SessionRecord,
} from '../types/rehab';

class NeuroRehabDatabase extends Dexie {
  patients!: Table<PatientProfile, string>;
  sessions!: Table<SessionRecord, number>;

  constructor() {
    super('NeuroRehabAI_DB');
    this.version(1).stores({
      patients: 'id, fullName',
      sessions: '++id, patientId, exerciseId, dateISO, weekNumber',
    });
  }
}

export const db = new NeuroRehabDatabase();

export const DEFAULT_PATIENT_ID = 'patient-default-01';

export function buildDefaultBaselines(): Record<ExerciseId, BaselineCalibration> {
  const now = new Date().toISOString();
  return {
    'UE-01': {
      exerciseId: 'UE-01',
      unaffectedSideDeg: 160,
      affectedSideDeg: 46,
      adaptiveTargetDeg: 52,
      calibratedAtISO: now,
    },
    'UE-02': {
      exerciseId: 'UE-02',
      unaffectedSideDeg: 150,
      affectedSideDeg: 42,
      adaptiveTargetDeg: 48,
      calibratedAtISO: now,
    },
    'UE-03': {
      exerciseId: 'UE-03',
      unaffectedSideDeg: 135,
      affectedSideDeg: 68,
      adaptiveTargetDeg: 75,
      calibratedAtISO: now,
    },
    'UE-04': {
      exerciseId: 'UE-04',
      unaffectedSideDeg: 105,
      affectedSideDeg: 52,
      adaptiveTargetDeg: 58,
      calibratedAtISO: now,
    },
    'LE-01': {
      exerciseId: 'LE-01',
      unaffectedSideDeg: 175,
      affectedSideDeg: 128,
      adaptiveTargetDeg: 134,
      calibratedAtISO: now,
    },
    'LE-02': {
      exerciseId: 'LE-02',
      unaffectedSideDeg: 174,
      affectedSideDeg: 162,
      adaptiveTargetDeg: 166,
      calibratedAtISO: now,
    },
    'LE-03': {
      exerciseId: 'LE-03',
      unaffectedSideDeg: 40,
      affectedSideDeg: 18,
      adaptiveTargetDeg: 23,
      calibratedAtISO: now,
    },
  };
}

export async function getOrCreatePatient(): Promise<PatientProfile> {
  const existing = await db.patients.get(DEFAULT_PATIENT_ID);
  if (existing) return existing;

  const profile: PatientProfile = {
    id: DEFAULT_PATIENT_ID,
    fullName: 'Nguyễn Văn Minh (Hồ sơ mẫu)',
    age: 62,
    gender: 'Nam',
    affectedSide: 'right',
    strokeOnsetDate: '2026-09-15',
    clinicalNote: 'Yếu nửa người phải sau nhồi máu não tuần hoàn trước, đang tập PHCN tại nhà.',
    baselines: buildDefaultBaselines(),
    createdAtISO: new Date().toISOString(),
  };

  await db.patients.put(profile);
  return profile;
}

export async function savePatientProfile(profile: PatientProfile): Promise<void> {
  await db.patients.put(profile);
}

export async function updateExerciseBaseline(
  patientId: string,
  calibration: BaselineCalibration
): Promise<PatientProfile> {
  const patient = await getOrCreatePatient();
  const updated: PatientProfile = {
    ...patient,
    id: patientId,
    baselines: {
      ...patient.baselines,
      [calibration.exerciseId]: calibration,
    },
  };
  await db.patients.put(updated);
  return updated;
}

export async function saveSessionRecord(record: SessionRecord): Promise<number> {
  const id = await db.sessions.add(record);
  return Number(id);
}

export async function getPatientSessions(patientId: string): Promise<SessionRecord[]> {
  return db.sessions.where('patientId').equals(patientId).sortBy('dateISO');
}

export async function clearAllPatientSessions(patientId: string): Promise<void> {
  await db.sessions.where('patientId').equals(patientId).delete();
}

/**
 * Seeds a clinically realistic 8-week (24 UE-01 sessions + 8 weekly 5xSTS LE-02 tests + 6 UE-02 sessions)
 * post-stroke recovery dataset for immediate longitudinal dashboard demonstration.
 * Includes Session 7 compensation dip ("False Progress") and Week 4 5xSTS MCID (-3.0s) milestone.
 */
export async function seedDemoEightWeekData(patientId: string): Promise<void> {
  await clearAllPatientSessions(patientId);

  const now = new Date();
  const startDate = new Date(now.getTime() - 56 * 24 * 60 * 60 * 1000); // 8 weeks ago

  const aromTrueSeries = [
    46, 48, 52, 55, 58, 63, 62, 68, 73, 78, 82, 86, 91, 95, 98, 104, 108, 113, 117, 121, 125, 129,
    133, 137,
  ];
  const trunkTiltSeries = [
    17.5, 16.4, 15.2, 14.0, 12.8, 11.4, 19.2, 10.2, 9.4, 8.6, 8.0, 7.4, 7.0, 6.6, 6.2, 5.8, 5.4,
    5.1, 4.8, 4.6, 4.4, 4.2, 4.0, 3.8,
  ];

  const recordsToInsert: SessionRecord[] = [];

  // 1. 24 sessions of UE-01 (Shoulder Flexion, 3x/week for 8 weeks)
  for (let i = 0; i < aromTrueSeries.length; i++) {
    const dayOffset = Math.round((i * 55) / 23);
    const dt = new Date(startDate.getTime() + dayOffset * 24 * 60 * 60 * 1000);
    const weekNumber = Math.min(8, Math.floor(i / 3) + 1);
    const isSession7Comp = i === 6;

    const trueAngle = aromTrueSeries[i];
    const rawAngle = isSession7Comp ? 81.5 : trueAngle + (trunkTiltSeries[i] > 10 ? 5.5 : 1.5);
    const tilt = trunkTiltSeries[i];
    const compScore = isSession7Comp
      ? 58
      : Math.max(55, Math.min(98, Math.round(100 - Math.max(0, tilt - 8) * 3.8)));
    const sparc = Number((-3.25 + (i / 23) * 1.65 - (isSession7Comp ? 0.35 : 0)).toFixed(2));
    const peaks = Math.max(1, Math.round(5.4 - (i / 23) * 4.1));
    const smoothScore = Math.max(35, Math.min(96, Math.round(45 + (i / 23) * 49)));
    const holdStd = Number(Math.max(0.8, 4.4 - (i / 23) * 3.3).toFixed(2));
    const target = Math.min(145, Math.round((trueAngle + 4) / 5) * 5);

    const repMetrics: RepMetric[] = Array.from({ length: 8 }, (_, rIdx) => {
      const fatigueDrop = rIdx >= 5 ? Math.max(0, (1 - i / 23) * 5.5) : 0;
      const repTrue = Number(Math.max(30, trueAngle - fatigueDrop + (rIdx % 2 === 0 ? 1 : -0.5)).toFixed(1));
      const repRaw = Number(Math.max(repTrue, rawAngle - fatigueDrop * 0.6).toFixed(1));
      return {
        repNumber: rIdx + 1,
        rawPeakAngle: repRaw,
        uncompensatedPeakAngle: repTrue,
        holdStabilityStdDeg: holdStd,
        holdDurationSec: 2.0,
        durationSec: 4.8,
        maxTrunkTiltDeg: tilt,
        maxShoulderHikePct: Number(Math.max(1.2, 9.5 - (i / 23) * 7.8).toFixed(1)),
        compensationScore: compScore,
        sparcSmoothness: sparc,
        velocityPeaks: peaks,
        smoothnessScore: smoothScore,
        reachedTarget: repTrue >= target - 5,
        status: compScore < 80 ? 'compensated' : repTrue >= target - 5 ? 'good' : 'shallow',
        feedbackVi: compScore < 80 ? 'Phát hiện nghiêng lưng bù trừ' : 'Đạt chuẩn không bù trừ',
      };
    });

    recordsToInsert.push(
      scoreSession({
        patientId,
        exerciseId: 'UE-01',
        side: 'right',
        weekNumber,
        unaffectedBenchmarkDeg: 160,
        adaptiveTargetDeg: target,
        repMetrics,
        fiveRepDurationSec: Number((28 - (i / 23) * 6).toFixed(1)),
        dateISO: dt.toISOString(),
        isSimulated: true,
      })
    );
  }

  // 2. 8 weekly assessments of LE-02 (5x Sit-to-Stand: 18.4s -> 11.1s, hitting MCID -3.0s at Week 4 & <12s at Week 7)
  const stsTimes = [18.4, 17.3, 15.8, 14.9, 13.7, 12.6, 11.7, 11.1];
  for (let w = 0; w < stsTimes.length; w++) {
    const dt = new Date(startDate.getTime() + (w * 7 + 2) * 24 * 60 * 60 * 1000);
    const dur = stsTimes[w];
    const compScore = Math.round(66 + (w / 7) * 28);
    const repMetrics: RepMetric[] = Array.from({ length: 5 }, (_, rIdx) => ({
      repNumber: rIdx + 1,
      rawPeakAngle: 168 + w * 0.8,
      uncompensatedPeakAngle: 164 + w * 1.4,
      holdStabilityStdDeg: Number((2.2 - w * 0.16).toFixed(2)),
      holdDurationSec: 0.5,
      durationSec: Number((dur / 5).toFixed(2)),
      maxTrunkTiltDeg: Number((21 - w * 0.9).toFixed(1)),
      maxShoulderHikePct: 2.0,
      compensationScore: compScore,
      sparcSmoothness: Number((-2.5 + w * 0.13).toFixed(2)),
      velocityPeaks: Math.max(1, Math.round(3 - w * 0.25)),
      smoothnessScore: Math.round(62 + (w / 7) * 32),
      reachedTarget: true,
      status: compScore >= 80 ? 'good' : 'compensated',
      feedbackVi: 'Hoàn thành nhịp đứng lên ngồi xuống',
    }));

    recordsToInsert.push(
      scoreSession({
        patientId,
        exerciseId: 'LE-02',
        side: 'right',
        weekNumber: w + 1,
        unaffectedBenchmarkDeg: 174,
        adaptiveTargetDeg: 166,
        repMetrics,
        fiveRepDurationSec: dur,
        dateISO: dt.toISOString(),
        isSimulated: true,
      })
    );
  }

  // 3. 6 sessions of UE-02 (Shoulder Abduction)
  const abdAngles = [42, 54, 65, 78, 92, 108];
  for (let i = 0; i < abdAngles.length; i++) {
    const dt = new Date(startDate.getTime() + (i * 10 + 3) * 24 * 60 * 60 * 1000);
    const ang = abdAngles[i];
    const compScore = Math.round(70 + i * 5);
    const repMetrics: RepMetric[] = Array.from({ length: 8 }, (_, rIdx) => ({
      repNumber: rIdx + 1,
      rawPeakAngle: ang + 2,
      uncompensatedPeakAngle: ang,
      holdStabilityStdDeg: Number((3.0 - i * 0.35).toFixed(2)),
      holdDurationSec: 2.0,
      durationSec: 4.5,
      maxTrunkTiltDeg: Number((12.5 - i * 1.4).toFixed(1)),
      maxShoulderHikePct: Number((8.5 - i * 1.1).toFixed(1)),
      compensationScore: compScore,
      sparcSmoothness: Number((-2.9 + i * 0.25).toFixed(2)),
      velocityPeaks: Math.max(1, 4 - Math.floor(i / 2)),
      smoothnessScore: Math.round(56 + i * 7),
      reachedTarget: true,
      status: compScore >= 80 ? 'good' : 'compensated',
      feedbackVi: 'Hoàn thành dang vai ngang',
    }));

    recordsToInsert.push(
      scoreSession({
        patientId,
        exerciseId: 'UE-02',
        side: 'right',
        weekNumber: Math.min(8, Math.floor((i * 10) / 7) + 1),
        unaffectedBenchmarkDeg: CLINICAL_EXERCISES['UE-02'].aaosNormalDeg,
        adaptiveTargetDeg: Math.min(120, ang + 4),
        repMetrics,
        fiveRepDurationSec: 24,
        dateISO: dt.toISOString(),
        isSimulated: true,
      })
    );
  }

  await db.sessions.bulkAdd(recordsToInsert);
}
