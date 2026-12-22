import React, { useCallback, useEffect, useState } from 'react';
import { Camera, Database, Lock, ShieldCheck } from 'lucide-react';
import { ConsentNoticeModal } from './components/ConsentNoticeModal';
import { DataCollectorStudio } from './components/DataCollectorStudio';
import { QuotaMatrixView } from './components/QuotaMatrixView';
import { getAllSamples } from './storage/datasetDb';
import type {
  AmplitudeLevel,
  DatasetSplit,
  ExerciseId,
  RecordedRepSample,
  SampleLabel,
} from './types/dataset';

type TabId = 'collect' | 'quota';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('collect');
  const [samples, setSamples] = useState<RecordedRepSample[]>([]);
  const [consentAccepted, setConsentAccepted] = useState<boolean>(
    () => localStorage.getItem('neurorehab_collector_consent_v2') === '1'
  );

  // Shared active recording target state
  const [subjectId, setSubjectId] = useState<string>('S01');
  const [exerciseId, setExerciseId] = useState<ExerciseId>('UE-01');
  const [split, setSplit] = useState<DatasetSplit>('train');
  const [label, setLabel] = useState<SampleLabel>('correct');
  const [amplitudeLevel, setAmplitudeLevel] = useState<AmplitudeLevel>(1);

  const loadSamples = useCallback(async () => {
    const all = await getAllSamples();
    setSamples(all);
  }, []);

  useEffect(() => {
    void loadSamples();
  }, [loadSamples]);

  useEffect(() => {
    document.title =
      activeTab === 'collect'
        ? 'Thu Dữ Liệu Khung Xương 3D | NeuroRehab AI'
        : 'Hạn Mức & Xuất Dữ Liệu | NeuroRehab AI';
  }, [activeTab]);

  const handleAcceptConsent = () => {
    localStorage.setItem('neurorehab_collector_consent_v2', '1');
    setConsentAccepted(true);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <ConsentNoticeModal open={!consentAccepted} onAccept={handleAcceptConsent} />

      {/* Semantic Header */}
      <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30 shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="./icon.svg" alt="" className="w-10 h-10 rounded-xl shadow" />
            <div>
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight leading-tight">
                NeuroRehab AI{' '}
                <span className="text-sky-400 font-semibold text-xs sm:text-sm">
                  • Giai đoạn 1: Công Cụ Thu Data Huấn Luyện (6 Động Tác)
                </span>
              </h1>
              <p className="text-[11px] text-slate-300 flex items-center gap-1.5 mt-0.5">
                <Lock className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                <span>
                  Không lưu Video • Chỉ lưu khung xương 33 điểm & Ma trận 32×16 cục bộ (IndexedDB)
                </span>
              </p>
            </div>
          </div>

          <nav aria-label="Điều hướng công cụ thu dữ liệu" className="flex items-center gap-2">
            <button
              type="button"
              aria-current={activeTab === 'collect' ? 'page' : undefined}
              onClick={() => setActiveTab('collect')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                activeTab === 'collect'
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Camera className="w-4 h-4" aria-hidden="true" />
              Thu Dữ Liệu Trực Tiếp
            </button>
            <button
              type="button"
              aria-current={activeTab === 'quota' ? 'page' : undefined}
              onClick={() => setActiveTab('quota')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                activeTab === 'quota'
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Database className="w-4 h-4" aria-hidden="true" />
              Tiến Độ & Xuất File ({samples.length})
            </button>
            <button
              type="button"
              onClick={() => setConsentAccepted(false)}
              aria-label="Xem lại thông báo bảo mật"
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              title="Thông báo bảo mật tình nguyện viên"
            >
              <ShieldCheck className="w-4 h-4" />
            </button>
          </nav>
        </div>
      </header>

      {/* Quick Volunteer Workflow Bar */}
      <div className="bg-sky-950 text-sky-100 border-b border-sky-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Quy trình nhanh (~8–10 phút/người):</strong> 1. Nhập mã (S01, S02...) → 2. Nhìn
            ảnh minh họa bên phải → 3. Bấm <strong>Bật Camera</strong> & giữ yên 2s chụp mốc 0 → 4.
            Tập mỗi tầm 4 lần (tổng 16 lần/bài) → 5. Sang tab <strong>Tiến Độ & Xuất File</strong>{' '}
            tải file <code>.json</code>.
          </span>
        </div>
      </div>

      {/* Main Content */}
      <main id="main-content" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'collect' ? (
          <DataCollectorStudio
            samples={samples}
            subjectId={subjectId}
            onSubjectIdChange={setSubjectId}
            exerciseId={exerciseId}
            onExerciseIdChange={setExerciseId}
            split={split}
            label={label}
            amplitudeLevel={amplitudeLevel}
            onSplitLabelChange={(sp, lb) => {
              setSplit(sp);
              setLabel(lb);
            }}
            onLevelChange={setAmplitudeLevel}
            onSampleSaved={loadSamples}
          />
        ) : (
          <QuotaMatrixView
            samples={samples}
            activeSubjectId={subjectId}
            onSamplesChanged={loadSamples}
            onJumpToRecord={(exId, sp, lb, lv) => {
              setExerciseId(exId);
              setSplit(sp);
              setLabel(lb);
              setAmplitudeLevel(lv);
              setActiveTab('collect');
            }}
          />
        )}
      </main>

      <footer className="bg-white border-t border-slate-200 py-3.5 px-6 text-center text-xs text-slate-500">
        NeuroRehab AI Dataset Collector v2.0 • Schema chuẩn 32×16 + 6-bit Conditioning cho MLP-AE /
        1D-CNN-AE / LSTM-AE
      </footer>
    </div>
  );
};

export default App;
