/**
 * Quota Progress Matrix & Dataset Management View:
 * - Shows 6 Exercises x 4 Target Levels (TRAIN Đúng) + TEST (Đúng / Sai)
 * - Click any cell to jump directly to recording that slot
 * - Export JSON (for Python Colab) & CSV, Import/Merge volunteer JSON files,
 *   Recompute features from raw 33-point world coordinates, and Delete noisy samples.
 */

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ERROR_TYPE_LABELS,
  EXERCISE_LIST,
  TEST_REPS_PER_CLASS,
  TRAIN_REPS_PER_LEVEL,
} from '../core/exercises';
import {
  clearAllSamples,
  deleteSampleById,
  exportDatasetCsv,
  exportDatasetJson,
  importAndMergeDatasetJson,
  recomputeAllFeaturesFromRaw,
} from '../storage/datasetDb';
import type {
  AmplitudeLevel,
  DatasetSplit,
  ExerciseId,
  RecordedRepSample,
  SampleLabel,
} from '../types/dataset';

interface QuotaMatrixViewProps {
  samples: RecordedRepSample[];
  activeSubjectId: string;
  onSamplesChanged: () => Promise<void>;
  onJumpToRecord: (
    exerciseId: ExerciseId,
    split: DatasetSplit,
    label: SampleLabel,
    level: AmplitudeLevel
  ) => void;
}

export const QuotaMatrixView: React.FC<QuotaMatrixViewProps> = ({
  samples,
  activeSubjectId,
  onSamplesChanged,
  onJumpToRecord,
}) => {
  const [filterSubject, setFilterSubject] = useState<string>('ALL');
  const [notice, setNotice] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);

  const uniqueSubjects = useMemo(() => {
    const set = new Set(samples.map((s) => s.subjectId));
    if (activeSubjectId) set.add(activeSubjectId);
    return Array.from(set).sort();
  }, [samples, activeSubjectId]);

  const filtered = useMemo(
    () =>
      filterSubject === 'ALL'
        ? samples
        : samples.filter((s) => s.subjectId === filterSubject),
    [samples, filterSubject]
  );

  const trainSamples = useMemo(() => filtered.filter((s) => s.split === 'train'), [filtered]);
  const testCorrectSamples = useMemo(
    () => filtered.filter((s) => s.split === 'test' && s.label === 'correct'),
    [filtered]
  );
  const testWrongSamples = useMemo(
    () => filtered.filter((s) => s.split === 'test' && s.label === 'wrong'),
    [filtered]
  );

  const targetTrainQuota =
    filterSubject === 'ALL'
      ? Math.max(1, uniqueSubjects.length) * EXERCISE_LIST.length * 4 * TRAIN_REPS_PER_LEVEL
      : EXERCISE_LIST.length * 4 * TRAIN_REPS_PER_LEVEL;

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setBusy(true);
    let totalAdded = 0;
    let totalDup = 0;
    try {
      for (const f of Array.from(files)) {
        const res = await importAndMergeDatasetJson(f);
        totalAdded += res.added;
        totalDup += res.skippedDuplicates;
      }
      await onSamplesChanged();
      setNotice(`Đã gộp thành công +${totalAdded} mẫu mới (bỏ qua ${totalDup} mẫu trùng lặp).`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Lỗi đọc file JSON.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleRecompute = async () => {
    setBusy(true);
    const n = await recomputeAllFeaturesFromRaw();
    await onSamplesChanged();
    setNotice(`Đã tính lại ma trận đặc trưng 32×16 từ dữ liệu khung xương thô cho ${n} mẫu.`);
    setBusy(false);
  };

  const handleDeleteOne = async (id: number) => {
    await deleteSampleById(id);
    await onSamplesChanged();
  };

  const handleClearAll = async () => {
    if (!window.confirm('Xóa toàn bộ dữ liệu mẫu đã thu trong trình duyệt này? (Hãy xuất file JSON sao lưu trước!)')) {
      return;
    }
    await clearAllSamples();
    await onSamplesChanged();
    setNotice('Đã xóa toàn bộ mẫu lưu trong trình duyệt.');
  };

  return (
    <div className="space-y-5">
      {/* Top Stats & Export Toolbar */}
      <div className="obs-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="subject-filter" className="text-xs font-bold uppercase text-[#8B93A4]">
              Tình nguyện viên:
            </label>
            <select
              id="subject-filter"
              value={filterSubject}
              onChange={(e) => setFilterSubject(e.target.value)}
              className="obs-input rounded-xl px-3 py-2 text-xs sm:text-sm font-bold"
            >
              <option value="ALL">Tất cả tình nguyện viên ({uniqueSubjects.length} người)</option>
              {uniqueSubjects.map((sub) => (
                <option key={sub} value={sub}>
                  Mã {sub} ({samples.filter((s) => s.subjectId === sub).length} mẫu)
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={() =>
                exportDatasetJson(
                  filtered,
                  filterSubject === 'ALL' ? 'neurorehab_full_dataset' : `neurorehab_${filterSubject}`
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold obs-btn-primary disabled:opacity-35 cursor-pointer"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Xuất JSON ({filtered.length} mẫu)
            </button>

            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={() => exportDatasetCsv(filtered)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border border-[#22523D] bg-[#122B20] text-[#6EE7B7] hover:bg-[#183A2B] disabled:opacity-35 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              Xuất CSV
            </button>

            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#3B3066] bg-[#1F1B33] text-[#C4B5FD] text-xs font-bold hover:bg-[#2A2445] cursor-pointer">
              <Upload className="w-4 h-4" aria-hidden="true" />
              Gộp JSON
              <input
                type="file"
                accept="application/json"
                multiple
                onChange={handleImport}
                className="hidden"
              />
            </label>

            <button
              type="button"
              disabled={busy || samples.length === 0}
              onClick={() => void handleRecompute()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#2A303E] bg-[#161920] text-[#C7CDD9] text-xs font-bold hover:text-white cursor-pointer"
              title="Tính lại ma trận 32×16 từ 33 điểm thô"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Tính lại đặc trưng
            </button>

            {samples.length > 0 && (
              <button
                type="button"
                onClick={() => void handleClearAll()}
                aria-label="Xóa toàn bộ mẫu dữ liệu"
                className="p-2 rounded-xl border border-[#6E273B] bg-[#2E131B] text-[#FDA4AF] hover:bg-[#3F1925] cursor-pointer"
                title="Xóa hết dữ liệu trình duyệt"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-[#141D2E] border border-[#283B5E] px-3.5 py-2.5 text-xs text-[#C8DCFF]">
          <strong>Lưu ý khi xuất dữ liệu huấn luyện AI:</strong> Hãy luôn bấm{' '}
          <strong className="text-white">Xuất JSON</strong> (lưu đủ chuỗi thời gian{' '}
          <code className="text-[#8BB8FF]">32 × 16</code> cho Autoencoder). File{' '}
          <strong>CSV</strong> chỉ là bảng thống kê tóm tắt để xem Excel.
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="p-4 rounded-xl bg-[#10221A] border border-[#1E4433]">
            <div className="text-[11px] font-bold text-[#6EE7B7] uppercase">Tập Train (Đúng)</div>
            <div className="text-2xl font-bold tabular-nums text-white mt-1">
              {trainSamples.length}{' '}
              <span className="text-xs font-semibold text-[#6EE7B7]/75">/ {targetTrainQuota}</span>
            </div>
          </div>
          <div className="p-4 rounded-xl bg-[#141D2E] border border-[#283B5E]">
            <div className="text-[11px] font-bold text-[#8BB8FF] uppercase">Test — Đúng</div>
            <div className="text-2xl font-bold tabular-nums text-white mt-1">
              {testCorrectSamples.length}{' '}
              <span className="text-xs font-semibold text-[#8BB8FF]/75">/ {EXERCISE_LIST.length * TEST_REPS_PER_CLASS}</span>
            </div>
          </div>
          <div className="p-4 rounded-xl bg-[#2A131B] border border-[#5E2335]">
            <div className="text-[11px] font-bold text-[#FDA4AF] uppercase">Test — Sai</div>
            <div className="text-2xl font-bold tabular-nums text-white mt-1">
              {testWrongSamples.length}{' '}
              <span className="text-xs font-semibold text-[#FDA4AF]/75">/ {EXERCISE_LIST.length * TEST_REPS_PER_CLASS}</span>
            </div>
          </div>
          <div className="p-4 rounded-xl bg-[#151820] border border-[#252A36]">
            <div className="text-[11px] font-bold text-[#9BA3B5] uppercase">Tình nguyện viên</div>
            <div className="text-2xl font-bold tabular-nums text-white mt-1">
              {new Set(samples.map((s) => s.subjectId)).size}{' '}
              <span className="text-xs font-semibold text-[#788092]">người</span>
            </div>
          </div>
        </div>

        {notice && (
          <div
            role="status"
            aria-live="polite"
            className="p-3 rounded-xl bg-[#141D2E] border border-[#2C4678] text-[#C8DCFF] text-xs font-semibold"
          >
            {notice}
          </div>
        )}
      </div>

      {/* Quota Matrix Table */}
      <div className="obs-card rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1F232D] flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#F3F5F8] flex items-center gap-2">
            <Database className="w-4 h-4 text-[#7CA8FA]" aria-hidden="true" />
            Ma Trận Hạn Mức Thu Dữ Liệu (Bấm ô để nhảy tới quay)
          </h2>
          <span className="text-xs text-[#788092]">
            16 mẫu Train/bài (~8–10 phút trọn 6 bài)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <caption className="sr-only">
              Bảng tiến độ thu dữ liệu theo 6 động tác, 4 tầm biên độ Train và 2 nhóm Test
            </caption>
            <thead>
              <tr className="bg-[#13151B] border-b border-[#1F232D] text-[#8B93A4]">
                <th scope="col" className="py-3 px-4">Động tác</th>
                <th scope="col" className="py-3 px-2.5 text-center">Train T1</th>
                <th scope="col" className="py-3 px-2.5 text-center">Train T2</th>
                <th scope="col" className="py-3 px-2.5 text-center">Train T3</th>
                <th scope="col" className="py-3 px-2.5 text-center">Train T4</th>
                <th scope="col" className="py-2.5 px-2.5 text-center text-[#8BB8FF]">
                  <div>Test Đúng</div>
                  <div className="text-[10px] font-normal opacity-75">1 • 2 • 1 • 1</div>
                </th>
                <th scope="col" className="py-2.5 px-2.5 text-center text-[#FDA4AF]">
                  <div>Test Sai</div>
                  <div className="text-[10px] font-normal opacity-75">2 • 2 • 1</div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D202A]">
              {EXERCISE_LIST.map((ex) => {
                const exTrain = trainSamples.filter((s) => s.exerciseId === ex.id);
                const tGood = testCorrectSamples.filter((s) => s.exerciseId === ex.id).length;
                const tBad = testWrongSamples.filter((s) => s.exerciseId === ex.id).length;
                const quotaCell =
                  filterSubject === 'ALL'
                    ? Math.max(1, new Set(samples.map((s) => s.subjectId)).size) * TRAIN_REPS_PER_LEVEL
                    : TRAIN_REPS_PER_LEVEL;

                return (
                  <tr key={ex.id} className="hover:bg-white/[0.02]">
                    <th scope="row" className="py-3 px-4 font-bold text-[#F1F4F9] whitespace-nowrap">
                      <div className="flex items-center gap-2.5">
                        <img
                          src={ex.guideImage}
                          alt=""
                          className="w-9 h-9 rounded-lg object-cover border border-[#2B303E] bg-white shrink-0"
                        />
                        <div>
                          <div>{ex.code} — {ex.nameVi}</div>
                          <div className="text-[11px] font-normal text-[#788092]">
                            Train: {exTrain.length} mẫu
                          </div>
                        </div>
                      </div>
                    </th>

                    {([1, 2, 3, 4] as AmplitudeLevel[]).map((lv) => {
                      const c = exTrain.filter((s) => s.amplitudeLevel === lv).length;
                      const done = c >= quotaCell;
                      const deg = ex.levels[lv - 1].targetAngleDeg;
                      return (
                        <td key={lv} className="py-2.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => onJumpToRecord(ex.id, 'train', 'correct', lv)}
                            className={`w-full py-2 px-2 rounded-xl border font-bold transition-colors cursor-pointer ${
                              done
                                ? 'bg-[#10251C] border-[#22513C] text-[#6EE7B7]'
                                : c > 0
                                  ? 'bg-[#172033] border-[#2C4678] text-[#8BB8FF]'
                                  : 'bg-[#13151B] border-[#222631] text-[#8B93A4] hover:border-[#343C4F]'
                            }`}
                          >
                            <div className="flex items-center justify-center gap-1">
                              {done && <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                              <span>{c}/{quotaCell}</span>
                            </div>
                            <div className="text-[10px] font-normal opacity-75">~{deg}°</div>
                          </button>
                        </td>
                      );
                    })}

                    <td className="py-2.5 px-2 text-center">
                      <button
                        type="button"
                        onClick={() => onJumpToRecord(ex.id, 'test', 'correct', 2)}
                        className={`w-full py-2 px-2 rounded-xl border font-bold cursor-pointer ${
                          tGood >= TEST_REPS_PER_CLASS
                            ? 'bg-[#172033] border-[#3B5998] text-[#8BB8FF]'
                            : 'bg-[#13151B] border-[#222631] text-[#A2AAB9] hover:border-[#3B5998]'
                        }`}
                      >
                        {tGood}/{TEST_REPS_PER_CLASS}
                      </button>
                    </td>

                    <td className="py-2.5 px-2 text-center">
                      <button
                        type="button"
                        onClick={() => onJumpToRecord(ex.id, 'test', 'wrong', 2)}
                        className={`w-full py-2 px-2 rounded-xl border font-bold cursor-pointer ${
                          tBad >= TEST_REPS_PER_CLASS
                            ? 'bg-[#31151E] border-[#6E273B] text-[#FDA4AF]'
                            : 'bg-[#13151B] border-[#222631] text-[#A2AAB9] hover:border-[#6E273B]'
                        }`}
                      >
                        {tBad}/{TEST_REPS_PER_CLASS}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Recorded Samples Table */}
      <div className="obs-card rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1F232D]">
          <h3 className="text-sm font-bold text-[#F3F5F8]">
            Danh Sách Mẫu Đã Lưu Gần Đây ({filtered.length} mẫu)
          </h3>
        </div>
        {filtered.length === 0 ? (
          <p className="text-xs text-[#788092] text-center py-8">
            Chưa có mẫu dữ liệu nào. Chuyển sang tab <strong>Thu Trực Tiếp</strong> để bắt đầu quay.
          </p>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-xs text-left border-collapse">
              <caption className="sr-only">Danh sách các mẫu rep đã lưu trữ cục bộ</caption>
              <thead className="bg-[#13151B] text-[#7C8496] sticky top-0 border-b border-[#1F232D]">
                <tr>
                  <th scope="col" className="py-2.5 px-3">Mã TV</th>
                  <th scope="col" className="py-2.5 px-2">Bài</th>
                  <th scope="col" className="py-2.5 px-2">Bên</th>
                  <th scope="col" className="py-2.5 px-2">Tập / Nhãn</th>
                  <th scope="col" className="py-2.5 px-2">Tầm / Lỗi</th>
                  <th scope="col" className="py-2.5 px-2">Góc đỉnh</th>
                  <th scope="col" className="py-2.5 px-2">Thời lượng</th>
                  <th scope="col" className="py-2.5 px-2">Δ Lưng</th>
                  <th scope="col" className="py-2.5 px-3 text-right">Xóa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D202A]">
                {[...filtered].reverse().slice(0, 60).map((s) => (
                  <tr key={s.sampleUuid} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-3 font-bold text-white">{s.subjectId}</td>
                    <td className="py-2.5 px-2 font-semibold text-[#D3D8E3]">{s.exerciseId}</td>
                    <td className="py-2.5 px-2 text-[#9BA3B5]">{s.side === 'right' ? 'Phải' : 'Trái'}</td>
                    <td className="py-2.5 px-2">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                          s.label === 'wrong'
                            ? 'bg-[#31151E] text-[#FDA4AF] border border-[#612336]'
                            : s.split === 'train'
                              ? 'bg-[#122B20] text-[#6EE7B7] border border-[#22523D]'
                              : 'bg-[#172033] text-[#8BB8FF] border border-[#2C4678]'
                        }`}
                      >
                        {s.split.toUpperCase()} • {s.label === 'correct' ? 'ĐÚNG' : 'SAI'}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-[#B8C0D0]">
                      {s.label === 'correct'
                        ? `Tầm ${s.amplitudeLevel}`
                        : ERROR_TYPE_LABELS[s.errorType]}
                    </td>
                    <td className="py-2.5 px-2 font-mono font-bold text-[#8BB8FF]">
                      {s.summary.peakAngleDeg}°
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[#9BA3B5]">{s.summary.durationSec}s</td>
                    <td className="py-2.5 px-2 font-mono text-[#FCD34D]">{s.summary.maxRelTrunkDeg}°</td>
                    <td className="py-2.5 px-3 text-right">
                      {s.id !== undefined && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteOne(s.id!)}
                          aria-label={`Xóa mẫu ${s.exerciseId} của ${s.subjectId}`}
                          className="p-1 text-[#788092] hover:text-[#FDA4AF] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
