import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Camera,
  Database,
  Lock,
  ShieldCheck,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import { ConsentNoticeModal } from './components/ConsentNoticeModal';
import { DataCollectorStudio } from './components/DataCollectorStudio';
import { QuotaMatrixView } from './components/QuotaMatrixView';
import { PatientProfileView } from './components/rehab/PatientProfileView';
import { RecoveryDashboardView } from './components/rehab/RecoveryDashboardView';
import { RehabTrainerStudio } from './components/rehab/RehabTrainerStudio';
import {
  createDefaultExerciseStates,
  createDefaultProfile,
} from './core/rehabEngine';
import { getAllSamples } from './storage/datasetDb';
import {
  deleteRehabSession,
  loadAllRehabSessions,
  loadExerciseStates,
  loadPatientProfile,
} from './storage/rehabDb';
import type {
  AmplitudeLevel,
  DatasetSplit,
  ExerciseId,
  RecordedRepSample,
  SampleLabel,
} from './types/dataset';
import type {
  ExerciseProgressState,
  PatientProfile,
  RehabSessionRecord,
} from './types/rehab';

type MainTabId = 'rehab' | 'dashboard' | 'profile' | 'collector';
type CollectorSubTab = 'collect' | 'quota';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<MainTabId>('rehab');
  const [collectorSubTab, setCollectorSubTab] = useState<CollectorSubTab>('collect');

  // Phase 3 Real-Data Clinical State (IndexedDB: NeuroRehabClinical_v3)
  const [profile, setProfile] = useState<PatientProfile>(() => createDefaultProfile());
  const [exerciseStates, setExerciseStates] = useState<Record<ExerciseId, ExerciseProgressState>>(
    () => createDefaultExerciseStates()
  );
  const [rehabSessions, setRehabSessions] = useState<RehabSessionRecord[]>([]);
  const [jumpExerciseSignal, setJumpExerciseSignal] = useState<{
    id: ExerciseId;
    seq: number;
  } | null>(null);

  // Phase 1/v2.1 Data Collector State (IndexedDB: NeuroRehabDataset_v2 — untouched)
  const [samples, setSamples] = useState<RecordedRepSample[]>([]);
  const [consentAccepted, setConsentAccepted] = useState<boolean>(
    () => localStorage.getItem('neurorehab_collector_consent_v2') === '1'
  );
  const [showPrivacyModal, setShowPrivacyModal] = useState<boolean>(false);

  const [subjectId, setSubjectId] = useState<string>('S01');
  const [collectorExerciseId, setCollectorExerciseId] = useState<ExerciseId>('UE-01');
  const [split, setSplit] = useState<DatasetSplit>('train');
  const [label, setLabel] = useState<SampleLabel>('correct');
  const [amplitudeLevel, setAmplitudeLevel] = useState<AmplitudeLevel>(1);

  const loadClinicalData = useCallback(async () => {
    const [prof, states, sessions] = await Promise.all([
      loadPatientProfile(),
      loadExerciseStates(),
      loadAllRehabSessions(),
    ]);
    setProfile(prof);
    setExerciseStates(states);
    setRehabSessions(sessions);
  }, []);

  const loadSamples = useCallback(async () => {
    const all = await getAllSamples();
    setSamples(all);
  }, []);

  useEffect(() => {
    void loadClinicalData();
    void loadSamples();
  }, [loadClinicalData, loadSamples]);

  useEffect(() => {
    const titles: Record<MainTabId, string> = {
      rehab: 'Tập Phục Hồi AI Trực Tiếp | NeuroRehab AI',
      dashboard: 'Tiến Độ Phục Hồi Thực Tế | NeuroRehab AI',
      profile: 'Hồ Sơ & Đo Bên Lành | NeuroRehab AI',
      collector: 'Thu Dữ Liệu Huấn Luyện v2.1 | NeuroRehab AI',
    };
    document.title = titles[activeTab];
  }, [activeTab]);

  const handleAcceptConsent = () => {
    localStorage.setItem('neurorehab_collector_consent_v2', '1');
    setConsentAccepted(true);
    setShowPrivacyModal(false);
  };

  const handleDeleteSession = async (id: number) => {
    await deleteRehabSession(id);
    await loadClinicalData();
  };

  const handleJumpToExercise = (exId: ExerciseId) => {
    setJumpExerciseSignal((prev) => ({ id: exId, seq: (prev?.seq ?? 0) + 1 }));
    setActiveTab('rehab');
  };

  const consentDialogOpen =
    showPrivacyModal || (activeTab === 'collector' && !consentAccepted);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <ConsentNoticeModal open={consentDialogOpen} onAccept={handleAcceptConsent} />

      {/* Semantic Header */}
      <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30 shadow-md no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="./icon.svg" alt="" className="w-10 h-10 rounded-xl shadow" />
            <div>
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight leading-tight">
                NeuroRehab AI{' '}
                <span className="text-emerald-400 font-semibold text-xs sm:text-sm">
                  • Phục Hồi Chức Năng AI Trực Tiếp (MLP-AE)
                </span>
              </h1>
              <p className="text-[11px] text-slate-300 flex items-center gap-1.5 mt-0.5">
                <Lock className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                <span>
                  100% xử lý cục bộ trên trình duyệt • Không tải video lên mạng • Dữ liệu thực tế
                  (IndexedDB)
                </span>
              </p>
            </div>
          </div>

          <nav aria-label="Điều hướng chính" className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-current={activeTab === 'rehab' ? 'page' : undefined}
              onClick={() => setActiveTab('rehab')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                activeTab === 'rehab'
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Activity className="w-4 h-4" aria-hidden="true" />
              Tập Phục Hồi AI
            </button>

            <button
              type="button"
              aria-current={activeTab === 'dashboard' ? 'page' : undefined}
              onClick={() => setActiveTab('dashboard')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                activeTab === 'dashboard'
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <TrendingUp className="w-4 h-4" aria-hidden="true" />
              Tiến Độ Phục Hồi
              {rehabSessions.length > 0 && (
                <span className="ml-0.5 px-1.5 py-0.5 text-[10px] rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                  {rehabSessions.length}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-current={activeTab === 'profile' ? 'page' : undefined}
              onClick={() => setActiveTab('profile')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                activeTab === 'profile'
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <UserCheck className="w-4 h-4" aria-hidden="true" />
              Hồ Sơ & Bên Lành
            </button>

            <button
              type="button"
              aria-current={activeTab === 'collector' ? 'page' : undefined}
              onClick={() => setActiveTab('collector')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                activeTab === 'collector'
                  ? 'bg-slate-700 text-sky-300 border border-slate-600'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Database className="w-4 h-4" aria-hidden="true" />
              Thu Data ({samples.length})
            </button>

            <button
              type="button"
              onClick={() => setShowPrivacyModal(true)}
              aria-label="Xem thông báo bảo mật"
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              title="Thông báo bảo mật cục bộ"
            >
              <ShieldCheck className="w-4 h-4" />
            </button>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main id="main-content" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'rehab' && (
          <RehabTrainerStudio
            profile={profile}
            exerciseStates={exerciseStates}
            jumpExerciseSignal={jumpExerciseSignal}
            onSessionCompleted={async () => {
              await loadClinicalData();
            }}
            onNavigateDashboard={() => setActiveTab('dashboard')}
          />
        )}

        {activeTab === 'dashboard' && (
          <RecoveryDashboardView
            profile={profile}
            exerciseStates={exerciseStates}
            sessions={rehabSessions}
            onDeleteSession={handleDeleteSession}
            onJumpToExercise={handleJumpToExercise}
          />
        )}

        {activeTab === 'profile' && (
          <PatientProfileView
            profile={profile}
            sessionCount={rehabSessions.length}
            onProfileUpdated={setProfile}
            onProgressReset={loadClinicalData}
          />
        )}

        {activeTab === 'collector' && (
          <div className="space-y-5">
            {/* Sub-bar to switch between Phase 1 Data Collector & Quota Matrix */}
            <div className="bg-sky-950 text-sky-100 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs">
                <strong>Công cụ Thu Dữ Liệu Huấn Luyện (v2.1):</strong> Dùng khi muốn quay thêm
                tình nguyện viên mới để tái huấn luyện mô hình Autoencoder.
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCollectorSubTab('collect')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                    collectorSubTab === 'collect'
                      ? 'bg-sky-600 text-white'
                      : 'bg-sky-900/60 text-sky-200 hover:bg-sky-800'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  Thu Trực Tiếp
                </button>
                <button
                  type="button"
                  onClick={() => setCollectorSubTab('quota')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                    collectorSubTab === 'quota'
                      ? 'bg-sky-600 text-white'
                      : 'bg-sky-900/60 text-sky-200 hover:bg-sky-800'
                  }`}
                >
                  <Database className="w-3.5 h-3.5" aria-hidden="true" />
                  Ma Trận & Xuất File ({samples.length})
                </button>
              </div>
            </div>

            {collectorSubTab === 'collect' ? (
              <DataCollectorStudio
                samples={samples}
                subjectId={subjectId}
                onSubjectIdChange={setSubjectId}
                exerciseId={collectorExerciseId}
                onExerciseIdChange={setCollectorExerciseId}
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
                  setCollectorExerciseId(exId);
                  setSplit(sp);
                  setLabel(lb);
                  setAmplitudeLevel(lv);
                  setCollectorSubTab('collect');
                }}
              />
            )}
          </div>
        )}
      </main>

      <footer className="bg-white border-t border-slate-200 py-3.5 px-6 text-center text-xs text-slate-500 no-print">
        NeuroRehab AI v3.0 • Khung xương 3D MediaPipe (33 điểm) + Mô hình học sâu MLP-AE (32×19,
        ROC-AUC 0.9956) chạy trực tiếp trên trình duyệt
      </footer>
    </div>
  );
};

export default App;
