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
    <div className="space-y-6">
      {/* Top Stats & Export Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="subject-filter" className="text-xs font-bold uppercase text-slate-500">
              Lọc theo Tình nguyện viên:
            </label>
            <select
              id="subject-filter"
              value={filterSubject}
              onChange={(e) => setFilterSubject(e.target.value)}
              className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-900"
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
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold shadow-sm ${
                filtered.length === 0
                  ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  : 'bg-sky-600 text-white hover:bg-sky-700 cursor-pointer'
              }`}
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Xuất JSON huấn luyện ({filtered.length} mẫu)
            </button>

            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={() => exportDatasetCsv(filtered)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border ${
                filtered.length === 0
                  ? 'border-slate-200 text-slate-400 cursor-not-allowed'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 cursor-pointer'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              Xuất bảng CSV
            </button>

            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-300 bg-indigo-50 text-indigo-800 text-xs font-bold hover:bg-indigo-100 cursor-pointer">
              <Upload className="w-4 h-4" aria-hidden="true" />
              Gộp JSON từ bạn khác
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
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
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
                className="p-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                title="Xóa hết dữ liệu trình duyệt"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2.5 text-xs text-sky-950 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Lưu ý khi xuất dữ liệu huấn luyện AI:</strong> Hãy luôn bấm nút{' '}
            <strong className="text-sky-700">Xuất JSON huấn luyện</strong> (lưu đủ chuỗi thời gian{' '}
            <code>32 × 16</code> cho 3 mô hình Autoencoder). File <strong>CSV</strong> chỉ là bảng thống kê tóm tắt để xem trên Excel.
          </span>
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-xs font-bold text-emerald-800 uppercase">Tập Train (Mẫu Đúng)</div>
            <div className="text-2xl font-extrabold text-emerald-700 mt-1">
              {trainSamples.length}{' '}
              <span className="text-xs font-semibold text-emerald-600">/ {targetTrainQuota}</span>
            </div>
          </div>
          <div className="p-4 rounded-xl bg-sky-50 border border-sky-200">
            <div className="text-xs font-bold text-sky-800 uppercase">Tập Test — Đúng</div>
            <div className="text-2xl font-extrabold text-sky-700 mt-1">
              {testCorrectSamples.length}{' '}
              <span className="text-xs font-semibold text-sky-600">/ {EXERCISE_LIST.length * TEST_REPS_PER_CLASS}</span>
            </div>
          </div>
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200">
            <div className="text-xs font-bold text-rose-800 uppercase">Tập Test — Sai (Bắt lỗi)</div>
            <div className="text-2xl font-extrabold text-rose-700 mt-1">
              {testWrongSamples.length}{' '}
              <span className="text-xs font-semibold text-rose-600">/ {EXERCISE_LIST.length * TEST_REPS_PER_CLASS}</span>
            </div>
          </div>
          <div className="p-4 rounded-xl bg-slate-100 border border-slate-200">
            <div className="text-xs font-bold text-slate-600 uppercase">Số Tình Nguyện Viên</div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">
              {new Set(samples.map((s) => s.subjectId)).size}{' '}
              <span className="text-xs font-semibold text-slate-500">người (Mục tiêu 4–5)</span>
            </div>
          </div>
        </div>

        {notice && (
          <div
            role="status"
            aria-live="polite"
            className="p-3 rounded-xl bg-sky-50 border border-sky-300 text-sky-900 text-sm font-semibold"
          >
            {notice}
          </div>
        )}
      </div>

      {/* Quota Matrix Table: 6 Exercises x (4 Train Levels + Test Correct + Test Wrong) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm overflow-x-auto">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Database className="w-5 h-5 text-sky-600" aria-hidden="true" />
            Ma Trận Hạn Mức Thu Dữ Liệu (Bấm vào từng ô để nhảy thẳng tới quay bài đó)
          </h2>
          <span className="text-xs text-slate-500">
            Định mức 1 người: 16 mẫu Train/bài (~8–10 phút trọn 6 bài)
          </span>
        </div>

        <table className="w-full text-xs text-left border-collapse">
          <caption className="sr-only">
            Bảng tiến độ thu dữ liệu theo 6 động tác, 4 tầm biên độ Train và 2 nhóm Test
          </caption>
          <thead>
            <tr className="bg-slate-900 text-white">
              <th scope="col" className="py-3 px-3 rounded-tl-xl">Động tác</th>
              <th scope="col" className="py-3 px-2.5 text-center">Train Tầm 1</th>
              <th scope="col" className="py-3 px-2.5 text-center">Train Tầm 2</th>
              <th scope="col" className="py-3 px-2.5 text-center">Train Tầm 3</th>
              <th scope="col" className="py-3 px-2.5 text-center">Train Tầm 4</th>
              <th scope="col" className="py-2.5 px-2.5 text-center bg-sky-900">
                <div>Test Đúng</div>
                <div className="text-[10px] font-medium text-sky-200 mt-0.5">T1:1 • T2:2 • T3:1 • T4:1</div>
              </th>
              <th scope="col" className="py-2.5 px-2.5 text-center bg-rose-900 rounded-tr-xl">
                <div>Test Sai</div>
                <div className="text-[10px] font-medium text-rose-200 mt-0.5">Thân:2 • Khớp:2 • Nhanh:1</div>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {EXERCISE_LIST.map((ex) => {
              const exTrain = trainSamples.filter((s) => s.exerciseId === ex.id);
              const tGood = testCorrectSamples.filter((s) => s.exerciseId === ex.id).length;
              const tBad = testWrongSamples.filter((s) => s.exerciseId === ex.id).length;
              const quotaCell =
                filterSubject === 'ALL'
                  ? Math.max(1, new Set(samples.map((s) => s.subjectId)).size) * TRAIN_REPS_PER_LEVEL
                  : TRAIN_REPS_PER_LEVEL;

              return (
                <tr key={ex.id} className="hover:bg-slate-50">
                  <th scope="row" className="py-3 px-3 font-bold text-slate-900 whitespace-nowrap">
                    <div className="flex items-center gap-2.5">
                      <img
                        src={ex.guideImage}
                        alt=""
                        className="w-10 h-10 rounded-lg object-cover border border-slate-200 bg-slate-50 shrink-0"
                      />
                      <div>
                        <div>{ex.code} — {ex.nameVi}</div>
                        <div className="text-[11px] font-normal text-slate-500">
                          Tổng Train: {exTrain.length} mẫu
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
                              ? 'bg-emerald-100 border-emerald-400 text-emerald-900'
                              : c > 0
                                ? 'bg-sky-50 border-sky-300 text-sky-900 hover:bg-sky-100'
                                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <div className="flex items-center justify-center gap-1">
                            {done && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />}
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
                          ? 'bg-sky-100 border-sky-400 text-sky-900'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-sky-50'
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
                          ? 'bg-rose-100 border-rose-400 text-rose-900'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-rose-50'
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

      {/* Recent Recorded Samples Table */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <h3 className="text-sm font-bold text-slate-900 mb-3">
          Danh Sách Mẫu Đã Lưu Gần Đây ({filtered.length} mẫu)
        </h3>
        {filtered.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-8">
            Chưa có mẫu dữ liệu nào. Chuyển sang tab <strong>Thu Dữ Liệu Trực Tiếp</strong> để bắt
            đầu quay bằng Webcam!
          </p>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-xs text-left border-collapse">
              <caption className="sr-only">Danh sách các mẫu rep đã lưu trữ cục bộ</caption>
              <thead className="bg-slate-100 text-slate-700 sticky top-0">
                <tr>
                  <th scope="col" className="py-2 px-2.5">Mã TV</th>
                  <th scope="col" className="py-2 px-2">Bài</th>
                  <th scope="col" className="py-2 px-2">Bên</th>
                  <th scope="col" className="py-2 px-2">Tập / Nhãn</th>
                  <th scope="col" className="py-2 px-2">Tầm / Lỗi</th>
                  <th scope="col" className="py-2 px-2">Góc đỉnh</th>
                  <th scope="col" className="py-2 px-2">Thời lượng</th>
                  <th scope="col" className="py-2 px-2">Δ Lưng</th>
                  <th scope="col" className="py-2 px-2.5 text-right">Xóa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...filtered].reverse().slice(0, 60).map((s) => (
                  <tr key={s.sampleUuid} className="hover:bg-slate-50">
                    <td className="py-2 px-2.5 font-bold text-slate-900">{s.subjectId}</td>
                    <td className="py-2 px-2 font-semibold">{s.exerciseId}</td>
                    <td className="py-2 px-2">{s.side === 'right' ? 'Phải' : 'Trái'}</td>
                    <td className="py-2 px-2">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold text-[11px] ${
                          s.label === 'wrong'
                            ? 'bg-rose-100 text-rose-800'
                            : s.split === 'train'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-sky-100 text-sky-800'
                        }`}
                      >
                        {s.split.toUpperCase()} • {s.label === 'correct' ? 'ĐÚNG' : 'SAI'}
                      </span>
                    </td>
                    <td className="py-2 px-2 text-slate-700">
                      {s.label === 'correct'
                        ? `Tầm ${s.amplitudeLevel}`
                        : ERROR_TYPE_LABELS[s.errorType]}
                    </td>
                    <td className="py-2 px-2 font-bold text-sky-700">{s.summary.peakAngleDeg}°</td>
                    <td className="py-2 px-2">{s.summary.durationSec}s</td>
                    <td className="py-2 px-2">{s.summary.maxRelTrunkDeg}°</td>
                    <td className="py-2 px-2.5 text-right">
                      {s.id !== undefined && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteOne(s.id!)}
                          aria-label={`Xóa mẫu ${s.exerciseId} của ${s.subjectId}`}
                          className="p-1 text-rose-500 hover:text-rose-700 cursor-pointer"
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
