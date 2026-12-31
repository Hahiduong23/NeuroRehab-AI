import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ChevronRight,
  Cpu,
  Database,
  Info,
  Lock,
  MoreHorizontal,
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
  createTrainingShift,
  getLocalDateKey,
} from './core/rehabEngine';
import { getAllSamples } from './storage/datasetDb';
import {
  createNextShiftForToday,
  deleteRehabSession,
  loadAllRehabSessions,
  loadAllTrainingShifts,
  loadExerciseStates,
  loadOrCreateTodayShifts,
  loadPatientProfile,
  markShiftExerciseDone,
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
  TrainingShiftRecord,
} from './types/rehab';

type MainTabId = 'rehab' | 'dashboard' | 'profile' | 'research';

const TAB_TITLES: Record<MainTabId, string> = {
  rehab: 'Tập luyện | NeuroRehab AI',
  dashboard: 'Tiến độ | NeuroRehab AI',
  profile: 'Hồ sơ | NeuroRehab AI',
  research: 'Thu dữ liệu huấn luyện | NeuroRehab AI',
};

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<MainTabId>('rehab');
  const [showMoreMenu, setShowMoreMenu] = useState<boolean>(false);
  const [showModelInfo, setShowModelInfo] = useState<boolean>(false);

  // Clinical real-data state (IndexedDB: NeuroRehabClinical_v3)
  const [profile, setProfile] = useState<PatientProfile>(() => createDefaultProfile());
  const [exerciseStates, setExerciseStates] = useState<Record<ExerciseId, ExerciseProgressState>>(
    () => createDefaultExerciseStates()
  );
  const [rehabSessions, setRehabSessions] = useState<RehabSessionRecord[]>([]);
  const [todayShifts, setTodayShifts] = useState<TrainingShiftRecord[]>(() => [
    createTrainingShift({
      dateKey: getLocalDateKey(),
      caNumber: 1,
      profile: createDefaultProfile(),
      states: createDefaultExerciseStates(),
    }),
  ]);
  const [allShifts, setAllShifts] = useState<TrainingShiftRecord[]>([]);
  const [activeShiftId, setActiveShiftId] = useState<string>(() => `${getLocalDateKey()}#ca-1`);
  const [selectedRehabExercise, setSelectedRehabExercise] = useState<ExerciseId>('UE-01');
  const [isWeeklyAssessment, setIsWeeklyAssessment] = useState<boolean>(false);

  // Research Data Collector state (IndexedDB: NeuroRehabDataset_v2 — untouched)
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

  const collectorSectionRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const infoPopoverRef = useRef<HTMLDivElement | null>(null);

  const loadClinicalData = useCallback(async () => {
    const [prof, states, sessions] = await Promise.all([
      loadPatientProfile(),
      loadExerciseStates(),
      loadAllRehabSessions(),
    ]);
    const shiftsToday = await loadOrCreateTodayShifts(prof, states, sessions);
    const everyShift = await loadAllTrainingShifts();
    setProfile(prof);
    setExerciseStates(states);
    setRehabSessions(sessions);
    setTodayShifts(shiftsToday);
    setAllShifts(everyShift);

    const latestShift = shiftsToday[shiftsToday.length - 1];
    setActiveShiftId((prev) =>
      shiftsToday.some((s) => s.shiftId === prev) ? prev : latestShift.shiftId
    );
    // Keep currently selected exercise stable; only initialize if not in shift on first load
    setSelectedRehabExercise((prev) =>
      latestShift.items.some((i) => i.exerciseId === prev)
        ? prev
        : (latestShift.items[0]?.exerciseId ?? 'UE-01')
    );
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
    document.title = TAB_TITLES[activeTab];
  }, [activeTab]);

  // Dismiss header popovers on outside click / Escape
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
      if (infoPopoverRef.current && !infoPopoverRef.current.contains(e.target as Node)) {
        setShowModelInfo(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowMoreMenu(false);
        setShowModelInfo(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const handleAcceptConsent = () => {
    localStorage.setItem('neurorehab_collector_consent_v2', '1');
    setConsentAccepted(true);
    setShowPrivacyModal(false);
  };

  const activeShift = useMemo(
    () => todayShifts.find((s) => s.shiftId === activeShiftId) ?? todayShifts[todayShifts.length - 1],
    [todayShifts, activeShiftId]
  );

  const handleSessionCompleted = async (session: RehabSessionRecord) => {
    if (!session.isWeeklyAssessment && activeShift) {
      await markShiftExerciseDone(activeShift.shiftId, session.exerciseId);
    }
    await loadClinicalData();
  };

  const handleStartNewShift = async () => {
    const created = await createNextShiftForToday(profile, exerciseStates);
    const updatedAll = await loadAllTrainingShifts();
    setTodayShifts((prev) => [...prev, created]);
    setAllShifts(updatedAll);
    setActiveShiftId(created.shiftId);
    setIsWeeklyAssessment(false);
    if (created.items[0]) {
      setSelectedRehabExercise(created.items[0].exerciseId);
    }
    setActiveTab('rehab');
  };

  const handleSelectShift = (shiftId: string) => {
    setActiveShiftId(shiftId);
    const found = todayShifts.find((s) => s.shiftId === shiftId);
    if (found) {
      const nextUndone =
        found.items.find((it) => !found.completedExerciseIds.includes(it.exerciseId)) ??
        found.items[0];
      if (nextUndone) setSelectedRehabExercise(nextUndone.exerciseId);
    }
  };

  const handleDeleteSession = async (id: number) => {
    await deleteRehabSession(id);
    await loadClinicalData();
  };

  const handleJumpToExercise = (exId: ExerciseId) => {
    setSelectedRehabExercise(exId);
    setIsWeeklyAssessment(false);
    setActiveTab('rehab');
  };

  const initials = useMemo(() => {
    const parts = profile.patientName.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return (profile.patientName.slice(0, 2) || 'NR').toUpperCase();
  }, [profile.patientName]);

  const consentDialogOpen =
    showPrivacyModal || (activeTab === 'research' && !consentAccepted);

  const SECTION_LABEL: Record<MainTabId, string> = {
    rehab: 'Tập luyện',
    dashboard: 'Tiến độ',
    profile: 'Hồ sơ',
    research: 'Thu dữ liệu huấn luyện',
  };

  const railPrimaryItems: {
    id: MainTabId;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }[] = [
    { id: 'rehab', label: 'Tập luyện', icon: <Activity className="w-[18px] h-[18px]" /> },
    {
      id: 'dashboard',
      label: 'Tiến độ',
      icon: <TrendingUp className="w-[18px] h-[18px]" />,
      badge: rehabSessions.length || undefined,
    },
    { id: 'profile', label: 'Hồ sơ', icon: <UserCheck className="w-[18px] h-[18px]" /> },
  ];

  return (
    <div className="min-h-screen bg-[#090A0D] text-[#EEF1F6] flex flex-col">
      <ConsentNoticeModal open={consentDialogOpen} onAccept={handleAcceptConsent} />

      <div className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-5 flex items-start gap-3 sm:gap-4">
        {/* FAR-LEFT STICKY VERTICAL PILL ICON RAIL (Always centered in viewport on scroll!) */}
        <aside
          aria-label="Thanh điều hướng chính"
          className="hidden lg:flex lg:sticky lg:top-0 lg:h-[100dvh] self-start flex-col items-center justify-between py-4 w-[56px] shrink-0 no-print"
        >
          {/* Brand Logo */}
          <button
            type="button"
            onClick={() => setActiveTab('rehab')}
            title="NeuroRehab AI"
            className="w-11 h-11 rounded-2xl obs-rail-dock flex items-center justify-center hover:border-[#394256] transition-colors cursor-pointer"
          >
            <img src="./icon.svg" alt="NeuroRehab AI" className="w-7 h-7 rounded-lg" />
          </button>

          {/* Center Floating Pill Dock */}
          <nav
            aria-label="Phân hệ ứng dụng"
            className="obs-rail-dock rounded-full py-3 px-1.5 flex flex-col items-center gap-2.5"
          >
            {railPrimaryItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveTab(item.id)}
                  className={`group relative w-10 h-10 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                    active
                      ? 'bg-[#1D283E] text-[#8BB8FF] border border-[#3B5998] shadow-[0_0_16px_rgba(124,168,250,0.3)]'
                      : 'text-[#7C8496] hover:text-[#E2E8F0] hover:bg-white/[0.05] border border-transparent'
                  }`}
                >
                  {item.icon}
                  {item.badge !== undefined && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#7CA8FA] text-[#08101E] text-[9px] font-black flex items-center justify-center">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                  <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-13 px-2.5 py-1 rounded-lg bg-[#14171F] border border-[#2A303E] text-[11px] font-bold text-[#EEF1F6] whitespace-nowrap shadow-xl z-50">
                    {item.label}
                  </span>
                </button>
              );
            })}

            <span className="w-6 h-px bg-[#242834] my-0.5" aria-hidden="true" />

            {/* Data Collection Mode */}
            <button
              type="button"
              title="Thu dữ liệu huấn luyện"
              aria-label="Thu dữ liệu huấn luyện"
              aria-current={activeTab === 'research' ? 'page' : undefined}
              onClick={() => setActiveTab('research')}
              className={`group relative w-10 h-10 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                activeTab === 'research'
                  ? 'bg-[#1D283E] text-[#8BB8FF] border border-[#3B5998] shadow-[0_0_16px_rgba(124,168,250,0.3)]'
                  : 'text-[#687082] hover:text-[#E2E8F0] hover:bg-white/[0.05] border border-transparent'
              }`}
            >
              <Database className="w-[17px] h-[17px]" />
              <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-13 px-2.5 py-1 rounded-lg bg-[#14171F] border border-[#2A303E] text-[11px] font-bold text-[#EEF1F6] whitespace-nowrap shadow-xl z-50">
                Thu dữ liệu ({samples.length})
              </span>
            </button>
          </nav>

          {/* Bottom Privacy Shield Dock */}
          <div className="obs-rail-dock rounded-full py-2 px-1.5 flex flex-col items-center">
            <button
              type="button"
              onClick={() => setShowPrivacyModal(true)}
              title="Quyền riêng tư & Bảo mật"
              aria-label="Xem thông báo bảo mật"
              className="group relative w-9 h-9 rounded-full flex items-center justify-center text-[#7C8496] hover:text-[#6EE7B7] hover:bg-white/[0.05] cursor-pointer"
            >
              <ShieldCheck className="w-[17px] h-[17px]" />
              <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-12 px-2.5 py-1 rounded-lg bg-[#14171F] border border-[#2A303E] text-[11px] font-bold text-[#6EE7B7] whitespace-nowrap shadow-xl z-50">
                Quyền riêng tư
              </span>
            </button>
          </div>
        </aside>

        {/* RIGHT WORKSPACE: CLEAN TOP HEADER + OBSIDIAN MAIN FRAME */}
        <div className="flex-1 min-w-0 py-3 sm:py-4 flex flex-col gap-3">
          <header className="flex flex-wrap items-center justify-between gap-3 px-1 no-print">
            {/* Left: Clean Breadcrumb */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('rehab')}
                className="flex items-center gap-2 cursor-pointer lg:hidden"
              >
                <img src="./icon.svg" alt="" className="w-7 h-7 rounded-lg" />
              </button>
              <div className="flex items-center gap-1.5 text-sm">
                <span className="text-[#7C8496] font-semibold hidden sm:inline">NeuroRehab AI</span>
                <ChevronRight className="w-3.5 h-3.5 text-[#4E5566] hidden sm:inline" />
                <span className="font-bold text-[#F5F7FB]">{SECTION_LABEL[activeTab]}</span>
              </div>
            </div>

            {/* Mobile-only Compact Horizontal Tabs (hidden on desktop since left rail handles nav) */}
            <nav
              aria-label="Điều hướng di động"
              className="flex lg:hidden items-center gap-1 p-1 rounded-2xl bg-[#111318] border border-[#222631]"
            >
              {(
                [
                  ['rehab', 'Tập luyện', Activity],
                  ['dashboard', 'Tiến độ', TrendingUp],
                  ['profile', 'Hồ sơ', UserCheck],
                ] as const
              ).map(([id, labelVi, Icon]) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setActiveTab(id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      active
                        ? 'obs-nav-active'
                        : 'text-[#8B93A4] hover:text-[#EEF1F6] border border-transparent'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{labelVi}</span>
                  </button>
                );
              })}

              <div ref={moreMenuRef} className="relative">
                <button
                  type="button"
                  aria-label="Thu dữ liệu huấn luyện"
                  aria-expanded={showMoreMenu}
                  onClick={() => setShowMoreMenu((v) => !v)}
                  className={`inline-flex items-center justify-center w-8 h-7 rounded-xl cursor-pointer ${
                    activeTab === 'research' || showMoreMenu
                      ? 'bg-[#1D283E] text-[#8BB8FF] border border-[#3B5998]'
                      : 'text-[#7C8496] hover:text-white border border-transparent'
                  }`}
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>

                {showMoreMenu && (
                  <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-[#14171F] border border-[#2A303E] shadow-2xl p-1.5 z-50">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('research');
                        setShowMoreMenu(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/[0.05] flex items-center justify-between gap-2 text-xs font-semibold text-[#E5E9F0] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Database className="w-4 h-4 text-[#8BB8FF]" />
                        Thu dữ liệu mẫu
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/10">
                        {samples.length}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </nav>

            {/* Right: Single ⓘ Model Info Popover + Profile Pill */}
            <div className="flex items-center gap-2">
            <div ref={infoPopoverRef} className="relative">
              <button
                type="button"
                aria-label="Thông tin mô hình AI & Bảo mật"
                aria-expanded={showModelInfo}
                onClick={() => setShowModelInfo((v) => !v)}
                className={`w-9 h-9 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                  showModelInfo
                    ? 'bg-[#1D283E] border-[#3B5998] text-[#8BB8FF]'
                    : 'bg-[#12141A] border-[#242834] text-[#8B93A4] hover:text-white hover:border-[#394256]'
                }`}
                title="Về mô hình 1D-CNN-AE & Bảo mật cục bộ"
              >
                <Info className="w-4 h-4" />
              </button>

              {showModelInfo && (
                <div className="absolute right-0 mt-2 w-80 rounded-2xl bg-[#14171F] border border-[#2A303E] shadow-2xl p-4 z-50 space-y-3 text-xs">
                  <div className="flex items-center gap-2 font-bold text-white">
                    <Cpu className="w-4 h-4 text-[#7CA8FA] shrink-0" />
                    <span className="truncate">Mô hình 1D-CNN-AE (Masked 32×19)</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="p-2 rounded-xl bg-[#101218] border border-[#20242E]">
                      <div className="text-[#788092]">ROC-AUC (Test thật)</div>
                      <div className="font-mono font-bold text-[#6EE7B7] text-sm mt-0.5">0.9967</div>
                    </div>
                    <div className="p-2 rounded-xl bg-[#101218] border border-[#20242E]">
                      <div className="text-[#788092]">Accuracy / F1</div>
                      <div className="font-mono font-bold text-[#8BB8FF] text-sm mt-0.5">
                        96.7% / 96.6%
                      </div>
                    </div>
                    <div className="p-2 rounded-xl bg-[#101218] border border-[#20242E]">
                      <div className="text-[#788092]">Định vị khớp sai</div>
                      <div className="font-mono font-bold text-[#FCD34D] text-sm mt-0.5">73.3%</div>
                    </div>
                    <div className="p-2 rounded-xl bg-[#101218] border border-[#20242E]">
                      <div className="text-[#788092]">Tốc độ / Trọng lượng</div>
                      <div className="font-mono font-bold text-white text-sm mt-0.5">
                        &lt; 1ms · 442 KB
                      </div>
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#10251C] border border-[#22513C] text-[#A7F3D0] text-[11px] flex items-start gap-2">
                    <Lock className="w-3.5 h-3.5 text-[#6EE7B7] shrink-0 mt-0.5" />
                    <span>
                      100% xử lý trực tiếp trên máy bằng MediaPipe 33 điểm. Không lưu hay gửi video
                      lên mạng.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowModelInfo(false);
                      setShowPrivacyModal(true);
                    }}
                    className="w-full py-1.5 rounded-lg bg-[#1A1E28] hover:bg-[#232938] text-[#B8C0D0] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-[#6EE7B7]" />
                    Xem thông báo bảo mật chi tiết
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className="flex items-center gap-2 pl-1 pr-3 py-1 rounded-full bg-[#13151B] border border-[#242834] hover:border-[#394256] transition-colors cursor-pointer"
              title="Mở Hồ sơ & Mốc bên lành"
            >
              <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#2B4374] to-[#1A2438] border border-[#476DB3]/50 flex items-center justify-center text-[11px] font-extrabold text-[#B8D4FF]">
                {initials}
              </div>
              <div className="text-left leading-tight hidden sm:block">
                <div className="text-[11px] font-bold text-[#F1F4F9] max-w-[115px] truncate">
                  {profile.patientName}
                </div>
                <div className="text-[10px] text-[#7E8799]">
                  Ca {activeShift.caNumber} · {profile.patientCode}
                </div>
              </div>
            </button>
          </div>
        </header>

        {/* MAIN OBSIDIAN WORKSPACE FRAME */}
        <main
          id="main-content"
          className="flex-1 obs-shell-frame rounded-[22px] p-4 sm:p-6 overflow-y-auto"
        >
          {activeTab === 'rehab' && (
            <RehabTrainerStudio
              profile={profile}
              exerciseStates={exerciseStates}
              todayShifts={todayShifts}
              activeShift={activeShift}
              onSelectShift={handleSelectShift}
              onStartNewShift={handleStartNewShift}
              selectedExerciseId={selectedRehabExercise}
              onSelectExercise={setSelectedRehabExercise}
              isWeeklyAssessment={isWeeklyAssessment}
              onToggleWeeklyAssessment={setIsWeeklyAssessment}
              onSessionCompleted={handleSessionCompleted}
              onNavigateDashboard={() => setActiveTab('dashboard')}
            />
          )}

          {activeTab === 'dashboard' && (
            <RecoveryDashboardView
              profile={profile}
              exerciseStates={exerciseStates}
              sessions={rehabSessions}
              allShifts={allShifts}
              activeShift={activeShift}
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

          {activeTab === 'research' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1F232D]">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#8BB8FF]">
                    Công cụ nghiên cứu &amp; huấn luyện
                  </div>
                  <h2 className="text-xl font-bold text-[#F5F7FB] mt-0.5">
                    Thu Dữ Liệu Huấn Luyện ({samples.length} mẫu)
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('rehab')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#161920] hover:bg-[#1E222D] border border-[#2A303E] text-xs font-bold text-[#D3D8E3] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Quay lại Tập luyện
                </button>
              </div>

              {/* Combined single scrollable page: Quota Matrix on top -> Collector below */}
              <QuotaMatrixView
                samples={samples}
                activeSubjectId={subjectId}
                onSamplesChanged={loadSamples}
                onJumpToRecord={(exId, sp, lb, lv) => {
                  setCollectorExerciseId(exId);
                  setSplit(sp);
                  setLabel(lb);
                  setAmplitudeLevel(lv);
                  collectorSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              />

              <div ref={collectorSectionRef} className="pt-4 border-t border-[#1F232D]">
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
              </div>
            </div>
          )}
        </main>
        </div>
      </div>
    </div>
  );
};

export default App;
