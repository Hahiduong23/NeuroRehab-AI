import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CalendarCheck2,
  Camera,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Database,
  FastForward,
  FileText,
  Lock,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import { ConsentNoticeModal } from './components/ConsentNoticeModal';
import { DataCollectorStudio } from './components/DataCollectorStudio';
import { QuotaMatrixView } from './components/QuotaMatrixView';
import { PatientProfileView } from './components/rehab/PatientProfileView';
import { RecoveryDashboardView } from './components/rehab/RecoveryDashboardView';
import { RehabTrainerStudio } from './components/rehab/RehabTrainerStudio';
import { EXERCISE_LIST, EXERCISE_SPECS } from './core/exercises';
import {
  createDailyRoadmap,
  createDefaultExerciseStates,
  createDefaultProfile,
  getLocalDateKey,
} from './core/rehabEngine';
import { getAllSamples } from './storage/datasetDb';
import {
  advanceToNextTrainingDay,
  deleteRehabSession,
  loadAllRehabSessions,
  loadExerciseStates,
  loadOrCreateActiveRoadmap,
  loadPatientProfile,
  markRoadmapExerciseDone,
} from './storage/rehabDb';
import type {
  AmplitudeLevel,
  DatasetSplit,
  ExerciseId,
  RecordedRepSample,
  SampleLabel,
} from './types/dataset';
import type {
  DailyRoadmapRecord,
  ExerciseProgressState,
  PatientProfile,
  RehabSessionRecord,
} from './types/rehab';

type MainTabId = 'rehab' | 'dashboard' | 'profile' | 'collector';
type CollectorSubTab = 'collect' | 'quota';

const SECTION_META: Record<MainTabId, { title: string; subtitle: string }> = {
  rehab: {
    title: 'Tập Phục Hồi AI',
    subtitle: 'Lộ trình từng ngày & chấm kỹ thuật thời gian thực bằng MLP-AE',
  },
  dashboard: {
    title: 'Tiến Độ Phục Hồi',
    subtitle: 'Biểu đồ & chỉ số y khoa 100% từ các buổi tập thực tế',
  },
  profile: {
    title: 'Hồ Sơ & Bên Lành',
    subtitle: 'Cá nhân hóa mốc 100% theo thể trạng & thiết lập bên phục hồi',
  },
  collector: {
    title: 'Thu Data (v2.1)',
    subtitle: 'Công cụ thu mẫu khung xương 33 điểm (32×16) cho huấn luyện AI',
  },
};

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<MainTabId>('rehab');
  const [collectorSubTab, setCollectorSubTab] = useState<CollectorSubTab>('collect');
  const [quickSearch, setQuickSearch] = useState<string>('');
  const [searchFocused, setSearchFocused] = useState<boolean>(false);

  // Phase 3+ Real-Data Clinical State (IndexedDB: NeuroRehabClinical_v3)
  const [profile, setProfile] = useState<PatientProfile>(() => createDefaultProfile());
  const [exerciseStates, setExerciseStates] = useState<Record<ExerciseId, ExerciseProgressState>>(
    () => createDefaultExerciseStates()
  );
  const [rehabSessions, setRehabSessions] = useState<RehabSessionRecord[]>([]);
  const [dailyRoadmap, setDailyRoadmap] = useState<DailyRoadmapRecord>(() =>
    createDailyRoadmap({
      dateKey: getLocalDateKey(),
      dayNumber: 1,
      profile: createDefaultProfile(),
      states: createDefaultExerciseStates(),
    })
  );
  const [selectedRehabExercise, setSelectedRehabExercise] = useState<ExerciseId>('UE-01');
  const [weeklyModeFromSidebar, setWeeklyModeFromSidebar] = useState<boolean>(false);
  const [dashboardFilterEx, setDashboardFilterEx] = useState<'ALL' | ExerciseId>('ALL');
  const [dashboardFilterMode, setDashboardFilterMode] = useState<'all' | 'daily' | 'weekly'>('all');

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
    const roadmap = await loadOrCreateActiveRoadmap(prof, states);
    setProfile(prof);
    setExerciseStates(states);
    setRehabSessions(sessions);
    setDailyRoadmap(roadmap);

    // Default active exercise to first uncompleted item in today's roadmap
    const firstUndone = roadmap.items.find(
      (it) => !roadmap.completedExerciseIds.includes(it.exerciseId)
    );
    if (firstUndone) {
      setSelectedRehabExercise((prev) =>
        roadmap.items.some((i) => i.exerciseId === prev) ? prev : firstUndone.exerciseId
      );
    }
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
    document.title = `${SECTION_META[activeTab].title} | NeuroRehab AI`;
  }, [activeTab]);

  const handleAcceptConsent = () => {
    localStorage.setItem('neurorehab_collector_consent_v2', '1');
    setConsentAccepted(true);
    setShowPrivacyModal(false);
  };

  const handleSessionCompleted = async (session: RehabSessionRecord) => {
    if (!session.isWeeklyAssessment) {
      await markRoadmapExerciseDone(dailyRoadmap.dateKey, session.exerciseId);
    }
    await loadClinicalData();
  };

  const handleAdvanceNextDay = async () => {
    const nextMap = await advanceToNextTrainingDay(profile, exerciseStates);
    setDailyRoadmap(nextMap);
    setWeeklyModeFromSidebar(false);
    if (nextMap.items[0]) {
      setSelectedRehabExercise(nextMap.items[0].exerciseId);
    }
    setActiveTab('rehab');
  };

  const handleDeleteSession = async (id: number) => {
    await deleteRehabSession(id);
    await loadClinicalData();
  };

  const handleJumpToExercise = (exId: ExerciseId) => {
    setSelectedRehabExercise(exId);
    setWeeklyModeFromSidebar(false);
    setActiveTab('rehab');
  };

  const quickSearchMatches = useMemo(() => {
    const q = quickSearch.trim().toLowerCase();
    if (!q) return EXERCISE_LIST;
    return EXERCISE_LIST.filter(
      (ex) =>
        ex.code.toLowerCase().includes(q) ||
        ex.nameVi.toLowerCase().includes(q) ||
        ex.nameEn.toLowerCase().includes(q)
    );
  }, [quickSearch]);

  const completedTodayCount = useMemo(
    () =>
      dailyRoadmap.items.filter((it) => dailyRoadmap.completedExerciseIds.includes(it.exerciseId))
        .length,
    [dailyRoadmap]
  );

  const initials = useMemo(() => {
    const parts = profile.patientName.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return (profile.patientName.slice(0, 2) || 'NR').toUpperCase();
  }, [profile.patientName]);

  const consentDialogOpen =
    showPrivacyModal || (activeTab === 'collector' && !consentAccepted);

  const railItems: { id: MainTabId; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'rehab', label: 'Tập Phục Hồi AI', icon: <Activity className="w-[18px] h-[18px]" /> },
    {
      id: 'dashboard',
      label: 'Tiến Độ Phục Hồi',
      icon: <TrendingUp className="w-[18px] h-[18px]" />,
      badge: rehabSessions.length || undefined,
    },
    { id: 'profile', label: 'Hồ Sơ & Bên Lành', icon: <UserCheck className="w-[18px] h-[18px]" /> },
    {
      id: 'collector',
      label: 'Thu Data (v2.1)',
      icon: <Database className="w-[18px] h-[18px]" />,
      badge: samples.length || undefined,
    },
  ];

  return (
    <div className="min-h-screen bg-[#090A0D] text-[#EEF1F6] flex flex-col">
      <ConsentNoticeModal open={consentDialogOpen} onAccept={handleAcceptConsent} />

      {/* Outer Precision App Container */}
      <div className="flex-1 w-full max-w-[1520px] mx-auto px-3 sm:px-5 py-3 sm:py-4 flex gap-3 sm:gap-4">
        {/* 1. FAR-LEFT FLOATING VERTICAL PILL ICON RAIL (Desktop) */}
        <aside
          aria-label="Thanh điều hướng nhanh"
          className="hidden lg:flex flex-col items-center justify-between py-4 w-[58px] shrink-0 no-print"
        >
          {/* Top Brand Mark */}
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
            aria-label="Điều hướng phân hệ"
            className="obs-rail-dock rounded-full py-3 px-1.5 flex flex-col items-center gap-2.5"
          >
            {railItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveTab(item.id)}
                  className={`relative w-10 h-10 rounded-full flex items-center justify-center transition-all cursor-pointer ${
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
                </button>
              );
            })}
          </nav>

          {/* Bottom Security & Status Dock */}
          <div className="obs-rail-dock rounded-full py-2.5 px-1.5 flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPrivacyModal(true)}
              title="Bảo mật cục bộ — Không lưu video"
              aria-label="Xem thông báo bảo mật"
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#7C8496] hover:text-[#6EE7B7] hover:bg-white/[0.05] cursor-pointer"
            >
              <ShieldCheck className="w-[17px] h-[17px]" />
            </button>
            <div
              title="MLP-AE 32×19 chạy 100% cục bộ"
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#7CA8FA] bg-[#172033]/70 border border-[#2C4678]/50"
            >
              <Cpu className="w-[16px] h-[16px]" />
            </div>
          </div>
        </aside>

        {/* 2. RIGHT WORKSPACE: TOP BEZEL BAR + CURVED RECESSED FRAME */}
        <div className="flex-1 min-w-0 flex flex-col gap-3">
          {/* Top Bezel Header Bar (matching reference notch/pill layout) */}
          <header className="flex flex-wrap items-center justify-between gap-3 px-1 sm:px-2 no-print">
            {/* Left Breadcrumb / Title */}
            <div className="flex items-center gap-2.5">
              <img src="./icon.svg" alt="" className="w-7 h-7 rounded-lg lg:hidden" />
              <div className="flex items-center gap-2 text-sm font-semibold text-[#D3D8E3]">
                <span className="text-[#7C8496] hidden sm:inline">NeuroRehab AI</span>
                <ChevronRight className="w-3.5 h-3.5 text-[#4E5566] hidden sm:inline" />
                <span className="text-[#F3F5F8] font-bold">{SECTION_META[activeTab].title}</span>
              </div>
              <span className="hidden xl:inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6EE7B7] bg-[#12261E] border border-[#1E4435] px-2.5 py-0.5 rounded-full">
                <Lock className="w-3 h-3" aria-hidden="true" />
                MLP-AE Cục Bộ
              </span>
            </div>

            {/* Center Recessed Quick Exercise Search Pill */}
            <div className="relative w-full sm:w-72 md:w-80 order-3 sm:order-2">
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#121419] border border-[#252935] focus-within:border-[#7CA8FA] shadow-inner transition-colors">
                <Search className="w-3.5 h-3.5 text-[#6E7687] shrink-0" aria-hidden="true" />
                <input
                  type="text"
                  value={quickSearch}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => window.setTimeout(() => setSearchFocused(false), 160)}
                  onChange={(e) => setQuickSearch(e.target.value)}
                  placeholder="Tìm nhanh bài tập (UE-01, gối, vai...)"
                  aria-label="Tìm nhanh bài tập"
                  className="bg-transparent text-xs text-[#E5E9F0] placeholder-[#676F80] w-full focus:outline-none"
                />
                <span className="text-[10px] font-mono text-[#6E7687] border border-[#2A2F3D] rounded px-1.5 py-0.5 shrink-0">
                  6 bài
                </span>
              </div>

              {searchFocused && (
                <div className="absolute left-0 right-0 mt-1.5 rounded-2xl bg-[#14171E] border border-[#292E3B] shadow-2xl p-1.5 z-50">
                  {quickSearchMatches.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-[#7C8496]">
                      Không tìm thấy động tác phù hợp.
                    </div>
                  ) : (
                    quickSearchMatches.map((ex) => {
                      const done = dailyRoadmap.completedExerciseIds.includes(ex.id);
                      return (
                        <button
                          key={ex.id}
                          type="button"
                          onMouseDown={() => {
                            handleJumpToExercise(ex.id);
                            setQuickSearch('');
                            setSearchFocused(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#1E2433] flex items-center justify-between gap-2 text-xs cursor-pointer"
                        >
                          <div>
                            <span className="font-bold text-[#8BB8FF]">{ex.code}</span>{' '}
                            <span className="text-[#E2E8F0]">{ex.nameVi}</span>
                          </div>
                          {done && (
                            <span className="text-[10px] font-bold text-[#6EE7B7]">✓ Xong</span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Right Profile Pill (like "Welcome back Drake Le") */}
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className="order-2 sm:order-3 flex items-center gap-2.5 pl-1.5 pr-3.5 py-1 rounded-full bg-[#13151B] border border-[#242834] hover:border-[#394256] transition-colors cursor-pointer"
            >
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#2B4374] to-[#1A2438] border border-[#476DB3]/50 flex items-center justify-center text-xs font-extrabold text-[#B8D4FF]">
                {initials}
              </div>
              <div className="text-left leading-tight">
                <div className="text-[10px] text-[#7E8799]">
                  Ngày {dailyRoadmap.dayNumber} • {profile.patientCode}
                </div>
                <div className="text-xs font-bold text-[#F1F4F9] max-w-[130px] truncate">
                  {profile.patientName}
                </div>
              </div>
            </button>
          </header>

          {/* Mobile Horizontal Tab Switcher (shown on < lg screens) */}
          <nav
            aria-label="Điều hướng di động"
            className="flex lg:hidden items-center gap-1.5 overflow-x-auto pb-1 no-print"
          >
            {railItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
                    active
                      ? 'obs-nav-active'
                      : 'bg-[#121419] border border-[#222630] text-[#8B93A4]'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* MAIN RECESSED OBSIDIAN SHELL FRAME */}
          <div className="flex-1 obs-shell-frame rounded-[22px] overflow-hidden flex flex-col md:flex-row min-h-[calc(100vh-110px)]">
            {/* Inner Left Contextual Sidebar (mirrors "Team Members / Roles..." column) */}
            <aside
              aria-label="Menu ngữ cảnh"
              className="w-full md:w-[248px] shrink-0 bg-[#111318]/90 border-b md:border-b-0 md:border-r border-[#1E222B] p-3.5 flex flex-col justify-between gap-4 no-print"
            >
              {activeTab === 'rehab' && (
                <div className="space-y-3">
                  {/* Daily Progress Summary Header */}
                  <div className="px-2 pt-1 pb-2 border-b border-[#1E222B]">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#7C8496]">
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarCheck2 className="w-3.5 h-3.5 text-[#7CA8FA]" />
                        Lộ Trình Ngày {dailyRoadmap.dayNumber}
                      </span>
                      <span className="text-[#6EE7B7] font-extrabold">
                        {completedTodayCount}/{dailyRoadmap.items.length} ✓
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 rounded-full bg-[#1C2029] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#7CA8FA] to-[#34D399] transition-all duration-300"
                        style={{
                          width: `${Math.round(
                            (completedTodayCount / Math.max(1, dailyRoadmap.items.length)) * 100
                          )}%`,
                        }}
                      />
                    </div>
                    <p className="text-[11px] text-[#8A92A3] mt-1.5 leading-snug">
                      {dailyRoadmap.focusLabelVi}
                    </p>
                  </div>

                  {/* 5 Daily Roadmap Exercise Nav Pills */}
                  <div className="space-y-1.5">
                    {dailyRoadmap.items.map((item) => {
                      const ex = EXERCISE_SPECS[item.exerciseId];
                      const done = dailyRoadmap.completedExerciseIds.includes(item.exerciseId);
                      const isActive = !weeklyModeFromSidebar && selectedRehabExercise === item.exerciseId;

                      return (
                        <button
                          key={item.exerciseId}
                          type="button"
                          onClick={() => {
                            setSelectedRehabExercise(item.exerciseId);
                            setWeeklyModeFromSidebar(false);
                          }}
                          className={`w-full text-left px-3 py-2.5 rounded-xl transition-all flex items-center justify-between gap-2 cursor-pointer ${
                            isActive
                              ? 'obs-nav-active'
                              : 'border border-transparent hover:bg-white/[0.03] text-[#A2AAB9] hover:text-[#EEF1F6]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                                done
                                  ? 'bg-[#143024] text-[#6EE7B7] border border-[#245941]'
                                  : item.reason === 'remedial'
                                    ? 'bg-[#31161F] text-[#FDA4AF] border border-[#5E2536]'
                                    : item.reason === 'supplementary'
                                      ? 'bg-[#2E2212] text-[#FCD34D] border border-[#5B411B]'
                                      : 'bg-[#1A1E28] text-[#7E8799] border border-[#2A303E]'
                              }`}
                            >
                              {done ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <span className="w-1.5 h-1.5 rounded-full bg-current" />
                              )}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-bold truncate">
                                {ex.code} · {ex.nameVi.split('(')[0].trim()}
                              </div>
                              <div className="text-[10px] text-[#7C8496] truncate">
                                {done
                                  ? 'Đã hoàn thành hôm nay'
                                  : item.reason === 'remedial'
                                    ? `Tập bù +${item.carryOverReps} rep`
                                    : item.reason === 'supplementary'
                                      ? 'Bài bổ trợ khớp'
                                      : `Cấp ${item.level} • ≥ ${item.targetAngleDeg}°`}
                              </div>
                            </div>
                          </div>
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md bg-white/[0.05] text-[#B8C0D0] shrink-0">
                            {item.totalTargetReps}r
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Secondary Mode + Next Day Simulation */}
                  <div className="pt-2 border-t border-[#1E222B] space-y-1.5">
                    <button
                      type="button"
                      onClick={() => setWeeklyModeFromSidebar((v) => !v)}
                      className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        weeklyModeFromSidebar
                          ? 'bg-[#241B38] border border-[#5B3EA8] text-[#D8B4FE]'
                          : 'border border-transparent text-[#9BA3B5] hover:bg-white/[0.04] hover:text-white'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Sparkles className="w-3.5 h-3.5" />
                        Đánh giá tuần (5xSTS)
                      </span>
                      <span className="text-[10px] opacity-75">
                        {weeklyModeFromSidebar ? 'BẬT' : 'Tắt'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleAdvanceNextDay()}
                      className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold text-[#8BB8FF] bg-[#151D2E] hover:bg-[#1B2740] border border-[#26385B] flex items-center justify-between gap-2 cursor-pointer transition-colors"
                      title="Tạo lộ trình cho ngày tiếp theo (mang theo bài tập bù + bài bổ trợ từ kết quả hôm nay)"
                    >
                      <span className="inline-flex items-center gap-2">
                        <FastForward className="w-3.5 h-3.5" />
                        Sang Ngày {dailyRoadmap.dayNumber + 1} →
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {activeTab === 'dashboard' && (
                <div className="space-y-3">
                  <div className="px-2 pt-1 pb-2 border-b border-[#1E222B]">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#7C8496]">
                      Bộ lọc báo cáo thật
                    </div>
                  </div>
                  <div className="space-y-1">
                    {(
                      [
                        ['all', 'Tất cả buổi tập'],
                        ['daily', 'Tập thích ứng hằng ngày'],
                        ['weekly', 'Đánh giá tuần chuẩn hóa'],
                      ] as const
                    ).map(([mode, lbl]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setDashboardFilterMode(mode)}
                        className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                          dashboardFilterMode === mode
                            ? 'obs-nav-active'
                            : 'text-[#9BA3B5] hover:bg-white/[0.04] hover:text-white border border-transparent'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  <div className="pt-2 border-t border-[#1E222B] space-y-1">
                    <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-[#6A7283] mb-1">
                      Lọc theo động tác
                    </div>
                    <button
                      type="button"
                      onClick={() => setDashboardFilterEx('ALL')}
                      className={`w-full text-left px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        dashboardFilterEx === 'ALL'
                          ? 'bg-[#1B2232] text-[#8BB8FF]'
                          : 'text-[#9BA3B5] hover:bg-white/[0.04]'
                      }`}
                    >
                      Tất cả 6 động tác
                    </button>
                    {EXERCISE_LIST.map((ex) => (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => setDashboardFilterEx(ex.id)}
                        className={`w-full text-left px-3 py-1.5 rounded-lg text-xs cursor-pointer truncate ${
                          dashboardFilterEx === ex.id
                            ? 'bg-[#1B2232] text-[#8BB8FF] font-bold'
                            : 'text-[#8B93A4] hover:bg-white/[0.04]'
                        }`}
                      >
                        {ex.code} · {ex.nameVi.split('(')[0].trim()}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => window.print()}
                    disabled={rehabSessions.length === 0}
                    className="w-full mt-2 px-3 py-2.5 rounded-xl obs-btn-primary disabled:opacity-35 text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Xuất Báo Cáo PDF
                  </button>
                </div>
              )}

              {activeTab === 'profile' && (
                <div className="space-y-2">
                  <div className="px-2 pt-1 pb-2 border-b border-[#1E222B]">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#7C8496]">
                      Cá nhân hóa thể trạng
                    </div>
                  </div>
                  <div className="obs-nav-active px-3 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2">
                    <UserCheck className="w-4 h-4" />
                    Hồ sơ &amp; Đo bên lành
                  </div>
                  <div className="p-3 rounded-xl bg-[#151820] border border-[#222733] text-[11px] text-[#9BA3B5] leading-relaxed space-y-1.5">
                    <p>
                      <strong className="text-[#E2E8F0]">Bên cần phục hồi:</strong>{' '}
                      {profile.affectedSide === 'right' ? 'Bên Phải' : 'Bên Trái'}
                    </p>
                    <p>
                      <strong className="text-[#E2E8F0]">Mốc 100% mặc định:</strong> Chuẩn y khoa
                      AAOS — có thể đo lại bằng Webcam trên bên lành bất cứ lúc nào.
                    </p>
                  </div>
                </div>
              )}

              {activeTab === 'collector' && (
                <div className="space-y-2">
                  <div className="px-2 pt-1 pb-2 border-b border-[#1E222B]">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#7C8496]">
                      Công cụ Thu Data (v2.1)
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCollectorSubTab('collect')}
                    className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer ${
                      collectorSubTab === 'collect'
                        ? 'obs-nav-active'
                        : 'text-[#9BA3B5] hover:bg-white/[0.04] border border-transparent'
                    }`}
                  >
                    <Camera className="w-4 h-4" />
                    Thu dữ liệu trực tiếp
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollectorSubTab('quota')}
                    className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between cursor-pointer ${
                      collectorSubTab === 'quota'
                        ? 'obs-nav-active'
                        : 'text-[#9BA3B5] hover:bg-white/[0.04] border border-transparent'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Database className="w-4 h-4" />
                      Ma trận &amp; Xuất File
                    </span>
                    <span className="text-[10px] font-mono bg-white/10 px-1.5 py-0.5 rounded">
                      {samples.length}
                    </span>
                  </button>
                </div>
              )}

              {/* Bottom subtle info block in sidebar */}
              <div className="hidden md:block pt-3 border-t border-[#1E222B] text-[10px] text-[#646C7E] leading-relaxed">
                <div className="font-bold text-[#8A92A3]">NeuroRehab AI v3.1</div>
                <div>MediaPipe 33 điểm + MLP-AE 32×19</div>
                <div>100% dữ liệu lưu cục bộ IndexedDB</div>
              </div>
            </aside>

            {/* Main Content Canvas */}
            <main
              id="main-content"
              className="flex-1 min-w-0 p-4 sm:p-6 overflow-y-auto bg-[#0D0F13]/80"
            >
              {activeTab === 'rehab' && (
                <RehabTrainerStudio
                  profile={profile}
                  exerciseStates={exerciseStates}
                  dailyRoadmap={dailyRoadmap}
                  selectedExerciseId={selectedRehabExercise}
                  onSelectExercise={setSelectedRehabExercise}
                  isWeeklyAssessment={weeklyModeFromSidebar}
                  onToggleWeeklyAssessment={setWeeklyModeFromSidebar}
                  onAdvanceNextDay={handleAdvanceNextDay}
                  onSessionCompleted={handleSessionCompleted}
                  onNavigateDashboard={() => setActiveTab('dashboard')}
                />
              )}

              {activeTab === 'dashboard' && (
                <RecoveryDashboardView
                  profile={profile}
                  exerciseStates={exerciseStates}
                  sessions={rehabSessions}
                  dailyRoadmap={dailyRoadmap}
                  filterExercise={dashboardFilterEx}
                  onFilterExerciseChange={setDashboardFilterEx}
                  filterMode={dashboardFilterMode}
                  onFilterModeChange={setDashboardFilterMode}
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
                  <div className="obs-card rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-extrabold text-[#F3F5F8]">
                        Thu Dữ Liệu Khung Xương 33 Điểm (v2.1)
                      </h2>
                      <p className="text-xs text-[#8A92A3] mt-0.5">
                        Kho dữ liệu huấn luyện độc lập (<code className="text-[#8BB8FF]">NeuroRehabDataset_v2</code>) — giữ nguyên 100% khi dùng tính năng phục hồi.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCollectorSubTab('collect')}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                          collectorSubTab === 'collect'
                            ? 'obs-btn-primary'
                            : 'bg-[#171A22] border border-[#282D3A] text-[#A2AAB9] hover:text-white'
                        }`}
                      >
                        <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                        Thu Trực Tiếp
                      </button>
                      <button
                        type="button"
                        onClick={() => setCollectorSubTab('quota')}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                          collectorSubTab === 'quota'
                            ? 'obs-btn-primary'
                            : 'bg-[#171A22] border border-[#282D3A] text-[#A2AAB9] hover:text-white'
                        }`}
                      >
                        <Database className="w-3.5 h-3.5" aria-hidden="true" />
                        Ma Trận &amp; Xuất File ({samples.length})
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
          </div>
        </div>
      </div>
    </div>
  );
};

export default App;
