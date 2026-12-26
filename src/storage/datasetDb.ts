/**
 * Local IndexedDB Dataset Storage (Dexie.js) + JSON/CSV Export, Volunteer File Merge,
 * and Offline Feature Recomputation from stored raw 33-point world sequences.
 */

import Dexie, { type Table } from 'dexie';
import {
  extractFrameFeatures16,
  resampleMatrix,
  upgradeLegacyCalibration,
} from '../core/features16';
import {
  FEATURE_NAMES_16,
  SEQUENCE_LENGTH,
  type Landmark3D,
  type RecordedRepSample,
} from '../types/dataset';

class RehabDatasetDB extends Dexie {
  samples!: Table<RecordedRepSample, number>;

  constructor() {
    super('NeuroRehabDataset_v2');
    this.version(1).stores({
      samples: '++id, &sampleUuid, subjectId, exerciseId, split, label, amplitudeLevel, recordedAtISO',
    });
  }
}

export const datasetDb = new RehabDatasetDB();

export async function addRecordedSample(sample: RecordedRepSample): Promise<number> {
  const id = await datasetDb.samples.add(sample);
  return Number(id);
}

export async function getAllSamples(): Promise<RecordedRepSample[]> {
  return datasetDb.samples.orderBy('recordedAtISO').toArray();
}

export async function deleteSampleById(id: number): Promise<void> {
  await datasetDb.samples.delete(id);
}

export async function clearAllSamples(): Promise<void> {
  await datasetDb.samples.clear();
}

/**
 * Exports all (or filtered) samples as a clean JSON dataset file ready for Python Colab training.
 */
export function exportDatasetJson(samples: RecordedRepSample[], filenamePrefix = 'neurorehab_dataset'): void {
  const payload = {
    schemaVersion: '2.1',
    exportedAtISO: new Date().toISOString(),
    sequenceLength: SEQUENCE_LENGTH,
    featureNames: FEATURE_NAMES_16,
    totalSamples: samples.length,
    samples: samples.map(({ id: _dropId, ...rest }) => rest),
  };

  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenamePrefix}_${samples.length}reps_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Exports rep-level summary & feature statistics as UTF-8 CSV (opens cleanly in Excel / Pandas).
 */
export function exportDatasetCsv(samples: RecordedRepSample[], filenamePrefix = 'neurorehab_summary'): void {
  const headers = [
    'sample_uuid',
    'subject_id',
    'session_tag',
    'exercise_id',
    'exercise_index',
    'side',
    'split',
    'label',
    'amplitude_level',
    'error_type',
    'duration_sec',
    'peak_angle_deg',
    'excursion_deg',
    'hold_sec',
    'peak_speed_dps',
    'max_rel_trunk_deg',
    'min_visibility',
    'fps',
    ...FEATURE_NAMES_16.flatMap((f) => [`${f}_mean`, `${f}_max`, `${f}_std`]),
  ];

  const rows = samples.map((s) => {
    const featStats: string[] = [];
    for (let f = 0; f < FEATURE_NAMES_16.length; f++) {
      const col = s.features32x16.map((row) => row[f] ?? 0);
      const mean = col.reduce((a, b) => a + b, 0) / col.length;
      const max = Math.max(...col);
      const std = Math.sqrt(col.reduce((a, v) => a + (v - mean) ** 2, 0) / col.length);
      featStats.push(mean.toFixed(4), max.toFixed(4), std.toFixed(4));
    }

    return [
      s.sampleUuid,
      s.subjectId,
      s.sessionTag,
      s.exerciseId,
      s.exerciseIndex,
      s.side,
      s.split,
      s.label,
      s.amplitudeLevel,
      s.errorType,
      s.summary.durationSec,
      s.summary.peakAngleDeg,
      s.summary.excursionDeg,
      s.summary.holdDurationSec,
      s.summary.peakAngularSpeedDegPerSec,
      s.summary.maxRelTrunkDeg,
      s.summary.minVisibility,
      s.fpsEstimate,
      ...featStats,
    ].join(',');
  });

  const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenamePrefix}_${samples.length}reps_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Merges a volunteer's exported JSON dataset file into local IndexedDB, deduplicating by sampleUuid.
 */
export async function importAndMergeDatasetJson(
  file: File
): Promise<{ added: number; skippedDuplicates: number }> {
  const text = await file.text();
  const parsed = JSON.parse(text) as { samples?: RecordedRepSample[] };
  if (!Array.isArray(parsed.samples)) {
    throw new Error('File JSON không đúng định dạng bộ dữ liệu NeuroRehab v2.0.');
  }

  const existing = await datasetDb.samples.toArray();
  const existingUuids = new Set(existing.map((s) => s.sampleUuid));

  let added = 0;
  let skippedDuplicates = 0;

  const toAdd: RecordedRepSample[] = [];
  for (const raw of parsed.samples) {
    if (!raw.sampleUuid || !raw.exerciseId || !Array.isArray(raw.features32x16)) continue;
    if (existingUuids.has(raw.sampleUuid)) {
      skippedDuplicates++;
      continue;
    }
    const { id: _dropId, ...clean } = raw;
    toAdd.push(clean);
    existingUuids.add(raw.sampleUuid);
    added++;
  }

  if (toAdd.length > 0) {
    await datasetDb.samples.bulkAdd(toAdd);
  }

  return { added, skippedDuplicates };
}

/**
 * Recomputes features32x16 for all stored samples directly from rawWorldSequence
 * without requiring volunteers to re-record anything.
 */
export async function recomputeAllFeaturesFromRaw(): Promise<number> {
  const all = await datasetDb.samples.toArray();
  let updatedCount = 0;

  for (const s of all) {
    if (!s.id || !s.rawWorldSequence || s.rawWorldSequence.length === 0) continue;
    const worldSeq: Landmark3D[][] = s.rawWorldSequence.map((frame33) =>
      frame33.map((p) => ({
        x: p[0],
        y: p[1],
        z: p[2],
        visibility: p[3],
      }))
    );
    const neutral = upgradeLegacyCalibration(
      worldSeq,
      s.exerciseId,
      s.side,
      s.neutralCalibration
    );
    const extracted = worldSeq.map((world) =>
      extractFrameFeatures16(world, s.exerciseId, s.side, neutral)
    );
    const features32x16 = resampleMatrix(
      extracted.map((e) => e.features16),
      SEQUENCE_LENGTH
    );
    const maxRelTrunkDeg = Number(
      Math.max(...extracted.map((e) => e.relTrunkDeg)).toFixed(1)
    );
    await datasetDb.samples.update(s.id, {
      schemaVersion: '2.1',
      neutralCalibration: neutral,
      features32x16,
      summary: {
        ...s.summary,
        maxRelTrunkDeg,
      },
    });
    updatedCount++;
  }
  return updatedCount;
}
