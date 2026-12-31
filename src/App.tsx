import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Cpu,
  Database,
  Info,
  Lock,
  MoreHorizontal,
  ShieldCheck,
  TrendingUp,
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
  const desktopInfoRef = useRef<HTMLDivElement | null>(null);
  const mobileInfoRef = useRef<HTMLDivElement | null>(null);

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

  // Dismiss popovers on outside click / Escape
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setShowMoreMenu(false);
      }
      const inDesktopInfo = desktopInfoRef.current?.contains(target) ?? false;
      const inMobileInfo = mobileInfoRef.current?.contains(target) ?? false;
      if (!inDesktopInfo && !inMobileInfo) {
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
  ];

  const renderModelInfoCard = () => (
    <div className="w-80 rounded-2xl obs-popover-menu p-4 space-y-3 text-xs">
      <div className="flex items-center gap-2 font-bold text-white">
        <Cpu className="w-4 h-4 text-[#7CA8FA] shrink-0" />
        <span className="truncate">Mô hình 1D-CNN-AE (Masked 32×19)</span>
      </div>
      <div className="grid grid-cols-2 gap-2 text-[11px]">
        <div className="p-2 rounded-xl bg-[#101218] border border-[#20242E]">
          <div className="text-[#788092]">ROC-AUC (Test thật)</div>
          <div className="font-mono font-bold text-[#6EE7B7] text-sm mt-0.5">0.9989</div>
        </div>
        <div className="p-2 rounded-xl bg-[#101218] border border-[#20242E]">
          <div className="text-[#788092]">Accuracy / F1</div>
          <div className="font-mono font-bold text-[#8BB8FF] text-sm mt-0.5">
            95.0% / 94.7%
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
          100% xử lý trực tiếp trên máy bằng MediaPipe 33 điểm. Không lưu hay gửi video lên mạng.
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
  );

  return (
    <div className="min-h-screen bg-[#090A0D] text-[#EEF1F6] flex flex-col">
      <ConsentNoticeModal open={consentDialogOpen} onAccept={handleAcceptConsent} />

      <div className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-5 flex items-start gap-3 sm:gap-4">
        {/* FAR-LEFT STICKY VERTICAL PILL RAIL (Houses Logo, Navigation, AI Info & Unified Profile Avatar) */}
        <aside
          aria-label="Thanh điều hướng chính"
          className="hidden lg:flex lg:sticky lg:top-0 lg:h-[100dvh] self-start flex-col items-center justify-between py-4 w-[56px] shrink-0 z-40 no-print"
        >
          {/* Top: Custom Brand Logo */}
          <button
            type="button"
            onClick={() => setActiveTab('rehab')}
            aria-label="NeuroRehab AI — Về trang Tập luyện"
            className="group relative w-11 h-11 rounded-2xl obs-rail-dock overflow-hidden p-0.5 hover:border-[#4A68A8] transition-colors cursor-pointer"
          >
            <img
              src="./logo.png"
              alt="NeuroRehab AI"
              className="w-full h-full rounded-[13px] object-cover"
            />
            <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-14 top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-lg obs-popover-menu text-[11px] font-bold text-[#EEF1F6] whitespace-nowrap z-50">
              NeuroRehab AI
            </span>
          </button>

          {/* Center Floating Pill Dock (Vertically Centered on Scroll) */}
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
                  <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-13 px-2.5 py-1 rounded-lg obs-popover-menu text-[11px] font-bold text-[#EEF1F6] whitespace-nowrap z-50">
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
              <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-13 px-2.5 py-1 rounded-lg obs-popover-menu text-[11px] font-bold text-[#EEF1F6] whitespace-nowrap z-50">
                Thu dữ liệu ({samples.length})
              </span>
            </button>
          </nav>

          {/* Bottom Dock: AI Model Info & Privacy + Single Unified Patient Profile Avatar */}
          <div className="obs-rail-dock rounded-full py-2 px-1.5 flex flex-col items-center gap-2">
            {/* ⓘ AI Model & Local Privacy Info */}
            <div ref={desktopInfoRef} className="relative">
              <button
                type="button"
                aria-label="Thông tin mô hình AI & Bảo mật"
                aria-expanded={showModelInfo}
                onClick={() => setShowModelInfo((v) => !v)}
                className={`group relative w-9 h-9 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                  showModelInfo
                    ? 'bg-[#1D283E] border-[#3B5998] text-[#8BB8FF]'
                    : 'border-transparent text-[#7C8496] hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Info className="w-[17px] h-[17px]" />
                {!showModelInfo && (
                  <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-12 px-2.5 py-1 rounded-lg obs-popover-menu text-[11px] font-bold text-[#EEF1F6] whitespace-nowrap z-50">
                    Mô hình AI &amp; Bảo mật
                  </span>
                )}
              </button>

              {showModelInfo && (
                <div className="absolute left-13 bottom-0 z-50">
                  {renderModelInfoCard()}
                </div>
              )}
            </div>

            <span className="w-6 h-px bg-[#242834]" aria-hidden="true" />

            {/* Single Unified Patient Profile Avatar (replaces both Hồ sơ tab icon & top-bar name pill) */}
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              aria-label={`Hồ sơ bệnh nhân: ${profile.patientName} (${profile.patientCode})`}
              aria-current={activeTab === 'profile' ? 'page' : undefined}
              className={`group relative w-10 h-10 rounded-full flex items-center justify-center text-[11px] font-extrabold transition-all cursor-pointer ${
                activeTab === 'profile'
                  ? 'bg-gradient-to-br from-[#345494] to-[#1D2C4A] text-white border border-[#7CA8FA] shadow-[0_0_16px_rgba(124,168,250,0.38)]'
                  : 'bg-gradient-to-br from-[#23355B] to-[#161E30] text-[#B8D4FF] border border-[#3B558A]/60 hover:border-[#6D9DF6] hover:text-white'
              }`}
            >
              <span>{initials}</span>
              <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-13 bottom-0 px-3 py-2 rounded-xl obs-popover-menu text-left whitespace-nowrap z-50">
                <span className="block text-xs font-bold text-[#F5F7FB]">
                  {profile.patientName}
                </span>
                <span className="block text-[10px] text-[#8B93A4] mt-0.5">
                  Hồ sơ · Ca {activeShift.caNumber} · {profile.patientCode}
                </span>
              </span>
            </button>
          </div>
        </aside>

        {/* RIGHT WORKSPACE: COMPACT MOBILE-ONLY HEADER + FULL-HEIGHT OBSIDIAN MAIN FRAME */}
        <div className="flex-1 min-w-0 py-3 sm:py-4 flex flex-col gap-3">
          {/* Mobile & Tablet Compact Header (Hidden on Desktop since Left Rail holds everything!) */}
          <header className="flex lg:hidden flex-wrap items-center justify-between gap-2 px-0.5 no-print">
            {/* Left: Custom Logo */}
            <button
              type="button"
              onClick={() => setActiveTab('rehab')}
              aria-label="NeuroRehab AI"
              className="flex items-center gap-2 cursor-pointer"
            >
              <img
                src="./logo.png"
                alt="NeuroRehab AI"
                className="w-8 h-8 rounded-xl border border-[#283144] object-cover"
              />
              <span className="font-bold text-sm text-[#F5F7FB] hidden sm:inline">
                NeuroRehab AI
              </span>
            </button>

            {/* Center: Compact Workspace Tabs */}
            <nav
              aria-label="Điều hướng di động"
              className="flex items-center gap-1 p-1 rounded-2xl bg-[#111318] border border-[#222631]"
            >
              {(
                [
                  ['rehab', 'Tập luyện', Activity],
                  ['dashboard', 'Tiến độ', TrendingUp],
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
                  <div className="absolute right-0 mt-2 w-56 rounded-2xl obs-popover-menu p-1.5 z-50">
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

            {/* Right: ⓘ AI Info + Single Patient Profile Avatar */}
            <div className="flex items-center gap-1.5">
              <div ref={mobileInfoRef} className="relative">
                <button
                  type="button"
                  aria-label="Thông tin mô hình AI & Bảo mật"
                  aria-expanded={showModelInfo}
                  onClick={() => setShowModelInfo((v) => !v)}
                  className={`w-8 h-8 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                    showModelInfo
                      ? 'bg-[#1D283E] border-[#3B5998] text-[#8BB8FF]'
                      : 'bg-[#12141A] border-[#242834] text-[#8B93A4] hover:text-white'
                  }`}
                >
                  <Info className="w-4 h-4" />
                </button>

                {showModelInfo && (
                  <div className="absolute right-0 mt-2 z-50">
                    {renderModelInfoCard()}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                aria-label={`Hồ sơ bệnh nhân: ${profile.patientName}`}
                aria-current={activeTab === 'profile' ? 'page' : undefined}
                className={`w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-extrabold transition-all cursor-pointer ${
                  activeTab === 'profile'
                    ? 'bg-gradient-to-br from-[#345494] to-[#1D2C4A] text-white border border-[#7CA8FA]'
                    : 'bg-gradient-to-br from-[#23355B] to-[#161E30] text-[#B8D4FF] border border-[#3B558A]/60'
                }`}
                title={`${profile.patientName} · Hồ sơ`}
              >
                {initials}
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
