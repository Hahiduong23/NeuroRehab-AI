/**
 * Streamlined Longitudinal Recovery Dashboard (v3.2 — 100% Real Data Only).
 * Zero redundancy:
 * - 1 filter bar + PDF print button
 * - 3 KPI cards (LSI %, AI TechScore %, Pass Rate + 5xSTS when present)
 * - 2 merged charts (Recovery LSI+AI% with ROM/MSE in tooltip; Stacked Pass + 3 Error Groups)
 * - 1 compact 5-column 6-exercise status table
 * - Collapsible 1-line-per-session history log
 */

import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  Cpu,
  Layers,
  Play,
  Printer,
  RotateCcw,
  Timer,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EXERCISE_LIST, EXERCISE_SPECS } from '../../core/exercises';
import { getLocalDateKey, REHAB_LEVELS } from '../../core/rehabEngine';
import type { ExerciseId } from '../../types/dataset';
import type {
  ExerciseProgressState,
  PatientProfile,
  RehabSessionRecord,
  TrainingShiftRecord,
} from '../../types/rehab';
import { CustomDropdown, type DropdownOption } from '../ui/CustomDropdown';
import { SegmentedControl } from '../ui/SegmentedControl';

interface RecoveryDashboardViewProps {
  profile: PatientProfile;
  exerciseStates: Record<ExerciseId, ExerciseProgressState>;
  sessions: RehabSessionRecord[];
  allShifts: TrainingShiftRecord[];
  activeShift: TrainingShiftRecord;
  onDeleteSession: (id: number) => Promise<void>;
  onJumpToExercise: (exerciseId: ExerciseId) => void;
}

const VI_WEEKDAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${mi}`;
}

function formatTimeOnly(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatDayGroupHeading(localDateKey: string): string {
  const todayKey = getLocalDateKey();
  const yestDate = new Date();
  yestDate.setDate(yestDate.getDate() - 1);
  const yesterdayKey = getLocalDateKey(yestDate);

  const d = new Date(`${localDateKey}T12:00:00`);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const weekday = VI_WEEKDAYS[d.getDay()];

  if (localDateKey === todayKey) {
    return `Hôm nay · ${weekday}, ${dd}/${mm}/${yyyy}`;
  }
  if (localDateKey === yesterdayKey) {
    return `Hôm qua · ${weekday}, ${dd}/${mm}/${yyyy}`;
  }
  return `${weekday}, ${dd}/${mm}/${yyyy}`;
}

export const RecoveryDashboardView: React.FC<RecoveryDashboardViewProps> = ({
  profile,
  exerciseStates,
  sessions,
  allShifts,
  activeShift,
  onDeleteSession,
  onJumpToExercise,
}) => {
  const [filterExercise, setFilterExercise] = useState<'ALL' | ExerciseId>('ALL');
  const [filterMode, setFilterMode] = useState<'all' | 'daily' | 'weekly'>('all');
  const hasActiveFilter = filterExercise !== 'ALL' || filterMode !== 'all';

  const exerciseFilterOptions = useMemo<DropdownOption<'ALL' | ExerciseId>[]>(() => {
    return [
      {
        value: 'ALL',
        label: 'Tất cả 6 bài tập',
        shortLabel: 'Tất cả 6 bài',
      },
      ...EXERCISE_LIST.map((ex) => ({
        value: ex.id,
        label: `${ex.code} — ${ex.nameVi}`,
        shortLabel: `${ex.code} · ${ex.nameVi.split('(')[0].trim()}`,
        dotColor: ex.category === 'upper' ? '#7CA8FA' : '#34D399',
        group: ex.category === 'upper' ? 'Chi trên (Ngồi ghế)' : 'Chi dưới & Thăng bằng',
      })),
    ];
  }, []);

  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      if (filterExercise !== 'ALL' && s.exerciseId !== filterExercise) return false;
      if (filterMode === 'daily' && s.isWeeklyAssessment) return false;
      if (filterMode === 'weekly' && !s.isWeeklyAssessment) return false;
      return true;
    });
  }, [sessions, filterExercise, filterMode]);

  const kpis = useMemo(() => {
    if (filteredSessions.length === 0) return null;
    const totalSessions = filteredSessions.length;
    const totalReps = filteredSessions.reduce((acc, s) => acc + s.totalReps, 0);
    const totalPassed = filteredSessions.reduce((acc, s) => acc + s.passedReps, 0);
    const avgLsi =
      filteredSessions.reduce((acc, s) => acc + s.avgLsiPct, 0) / totalSessions;
    const avgTech =
      filteredSessions.reduce((acc, s) => acc + s.avgTechScorePct, 0) / totalSessions;
    const avgMse =
      filteredSessions.reduce((acc, s) => acc + s.avgMse, 0) / totalSessions;

    const first = filteredSessions[0];
    const last = filteredSessions[filteredSessions.length - 1];
    const lsiDelta =
      totalSessions >= 2 ? Number((last.avgLsiPct - first.avgLsiPct).toFixed(1)) : null;
    const techDelta =
      totalSessions >= 2
        ? Number((last.avgTechScorePct - first.avgTechScorePct).toFixed(1))
        : null;

    const stsSessions = sessions.filter((s) => s.fiveTimesStsSec !== undefined);
    const latestSts: number | null =
      stsSessions.length > 0 ? (stsSessions[stsSessions.length - 1].fiveTimesStsSec ?? null) : null;

    return {
      totalSessions,
      totalReps,
      totalPassed,
      passPct: totalReps > 0 ? Math.round((totalPassed / totalReps) * 100) : 0,
      avgLsi: Number(avgLsi.toFixed(1)),
      avgTech: Number(avgTech.toFixed(1)),
      avgMse: Number(avgMse.toFixed(5)),
      lsiDelta,
      techDelta,
      latestSts,
    };
  }, [filteredSessions, sessions]);

  const chartData = useMemo(() => {
    const compactTicks = filteredSessions.length > 14;
    return filteredSessions.map((s, idx) => {
      const romShortfalls = Math.max(
        0,
        s.failedReps -
          (s.errorCounts.trunk_lean + s.errorCounts.joint_comp + s.errorCounts.uncontrolled)
      );
      const compactCode = s.exerciseId.replace('-', '');
      return {
        label: `${s.exerciseId} · ${formatShortDate(s.completedAtISO)}`,
        shortLabel: compactTicks ? `#${idx + 1} ${compactCode}` : `#${idx + 1} ${s.exerciseId}`,
        lsiPct: s.avgLsiPct,
        techScorePct: s.avgTechScorePct,
        peakAngleDeg: s.avgPeakAngleDeg,
        mse: s.avgMse,
        passedReps: s.passedReps,
        errTrunk: s.errorCounts.trunk_lean,
        errJoint: s.errorCounts.joint_comp,
        errTempo: s.errorCounts.uncontrolled,
        errRom: romShortfalls,
      };
    });
  }, [filteredSessions]);

  const latestLsiByExercise = useMemo(() => {
    const map: Partial<Record<ExerciseId, number>> = {};
    for (const s of sessions) {
      map[s.exerciseId] = s.avgLsiPct;
    }
    return map;
  }, [sessions]);

  // Nested 3-level grouping: Real Calendar Date -> Ca tập (with proposed exercises) -> Completed Sessions
  const sessionsByDayAndCa = useMemo(() => {
    const shiftLookup = new Map<string, TrainingShiftRecord>();
    for (const sh of allShifts) {
      shiftLookup.set(sh.shiftId, sh);
    }

    const dayMap = new Map<
      string,
      Map<number, { caNumber: number; shift?: TrainingShiftRecord; items: RehabSessionRecord[] }>
    >();

    for (const s of [...filteredSessions].reverse()) {
      const localKey = getLocalDateKey(new Date(s.completedAtISO));
      const caNum = s.caNumber ?? 1;
      const shiftId = s.shiftId ?? `${localKey}#ca-${caNum}`;
      const matchedShift = shiftLookup.get(shiftId);

      let caMap = dayMap.get(localKey);
      if (!caMap) {
        caMap = new Map();
        dayMap.set(localKey, caMap);
      }
      let bucket = caMap.get(caNum);
      if (!bucket) {
        bucket = { caNumber: caNum, shift: matchedShift, items: [] };
        caMap.set(caNum, bucket);
      }
      bucket.items.push(s);
    }

    return Array.from(dayMap.entries()).map(([dayKey, caMap]) => {
      const shifts = Array.from(caMap.values())
        .sort((a, b) => b.caNumber - a.caNumber)
        .map((b) => {
          const passed = b.items.reduce((acc, x) => acc + x.passedReps, 0);
          const total = b.items.reduce((acc, x) => acc + x.totalReps, 0);
          const avgAi = Number(
            (b.items.reduce((acc, x) => acc + x.avgTechScorePct, 0) / Math.max(1, b.items.length)).toFixed(1)
          );
          const practicedIds = new Set(b.items.map((x) => x.exerciseId));
          return { ...b, passed, total, avgAi, practicedIds };
        });

      const allDayItems = shifts.flatMap((sh) => sh.items);
      const passed = allDayItems.reduce((acc, x) => acc + x.passedReps, 0);
      const total = allDayItems.reduce((acc, x) => acc + x.totalReps, 0);
      const avgAi = Number(
        (
          allDayItems.reduce((acc, x) => acc + x.avgTechScorePct, 0) /
          Math.max(1, allDayItems.length)
        ).toFixed(1)
      );

      return {
        dayKey,
        label: formatDayGroupHeading(dayKey),
        shifts,
        sessionCount: allDayItems.length,
        passed,
        total,
        avgAi,
      };
    });
  }, [filteredSessions, allShifts]);

  return (
    <div className="space-y-5">
      {/* Header + Unified Precision Filter Toolbar */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#F5F7FB]">
              Tiến Độ Phục Hồi
            </h2>
            <p className="text-xs text-[#8B93A4] mt-0.5">
              {sessions.length > 0
                ? `Hồ sơ ${profile.patientCode} (${profile.affectedSide === 'right' ? 'Bên phải' : 'Bên trái'}) · ${kpis?.totalReps ?? 0} lượt tập thực tế`
                : `Chưa có buổi tập nào · Hồ sơ ${profile.patientCode} (${profile.affectedSide === 'right' ? 'Bên phải' : 'Bên trái'})`}
            </p>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            disabled={sessions.length === 0}
            className="no-print h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl obs-btn-primary disabled:opacity-35 text-xs sm:text-[13px] font-bold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Xuất PDF
          </button>
        </div>

        {/* Cohesive Obsidian Filter Strip */}
        <div className="no-print obs-card rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <CustomDropdown
              ariaLabel="Lọc theo bài tập"
              prefixLabel="Bài tập"
              value={filterExercise}
              onChange={(next) => setFilterExercise(next)}
              options={exerciseFilterOptions}
              menuWidthClass="min-w-[18rem]"
            />

            <span className="hidden sm:inline-block w-px h-5 bg-[#232836]" aria-hidden="true" />

            <div className="flex items-center gap-2">
              <span
                id="filter-session-type-lbl"
                className="hidden md:inline text-[11px] font-medium text-[#7F889B]"
              >
                Loại buổi:
              </span>
              <SegmentedControl
                ariaLabel="Lọc theo loại buổi tập"
                value={filterMode}
                onChange={(next) => setFilterMode(next)}
                options={[
                  { value: 'all', label: 'Tất cả' },
                  { value: 'daily', label: 'Hằng ngày' },
                  { value: 'weekly', label: 'Đánh giá tuần' },
                ]}
              />
            </div>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setFilterExercise('ALL');
                  setFilterMode('all');
                }}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl obs-control text-xs font-medium text-[#9EC3FF] hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                Xoá lọc
              </button>
            )}
            <span
              aria-live="polite"
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl bg-[#10131A] border border-[#222734] text-xs text-[#8B93A4]"
            >
              <strong className="font-mono font-semibold text-[#EEF1F6]">
                {filteredSessions.length}
              </strong>
              <span>buổi</span>
            </span>
          </div>
        </div>
      </section>

      {/* Honest Empty State */}
      {sessions.length === 0 ? (
        <section className="obs-card rounded-2xl border-dashed border-[#2C3240] p-8 text-center">
          <div className="w-11 h-11 rounded-2xl bg-[#172033] border border-[#2C4678] text-[#8BB8FF] flex items-center justify-center mx-auto mb-3">
            <Activity className="w-5 h-5" aria-hidden="true" />
          </div>
          <h3 className="text-sm sm:text-base font-bold text-[#F3F5F8]">
            Chưa có dữ liệu buổi tập thực tế
          </h3>
          <p className="text-xs text-[#8B93A4] max-w-md mx-auto mt-1.5 leading-relaxed">
            Biểu đồ phục hồi chỉ hiển thị từ dữ liệu tập thật. Hoàn tất buổi tập đầu tiên để bắt đầu
            ghi nhận LSI %, điểm AI và tiến trình 4 cấp độ.
          </p>
          <button
            type="button"
            onClick={() => onJumpToExercise(activeShift.items[0]?.exerciseId ?? 'UE-01')}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl obs-btn-primary text-xs font-extrabold cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            Bắt đầu tập ({activeShift.items[0]?.exerciseId ?? 'UE-01'})
          </button>
        </section>
      ) : filteredSessions.length === 0 ? (
        <section className="obs-card rounded-2xl p-6 text-center space-y-2.5">
          <p className="text-xs text-[#8B93A4]">Không có buổi tập nào khớp bộ lọc đang chọn.</p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setFilterExercise('ALL');
                setFilterMode('all');
              }}
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-xl obs-control text-xs font-medium text-[#9EC3FF] hover:text-white cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              Xoá lọc để xem tất cả
            </button>
          )}
        </section>
      ) : (
        kpis && (
          <>
            {/* 3 Streamlined KPI Cards */}
            <section className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="obs-card rounded-2xl p-4">
                <div className="flex items-center justify-between text-xs text-[#9BA3B5] font-semibold">
                  <span>Đối xứng bên lành (LSI)</span>
                  <TrendingUp className="w-4 h-4 text-[#6EE7B7]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-3xl font-bold tabular-nums text-[#6EE7B7]">
                    {kpis.avgLsi}%
                  </span>
                  {kpis.lsiDelta !== null && (
                    <span
                      className={`inline-flex items-center text-xs font-bold ${
                        kpis.lsiDelta >= 0 ? 'text-[#6EE7B7]' : 'text-[#FDA4AF]'
                      }`}
                    >
                      {kpis.lsiDelta >= 0 ? (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5" />
                      )}
                      {kpis.lsiDelta >= 0 ? `+${kpis.lsiDelta}%` : `${kpis.lsiDelta}%`}
                    </span>
                  )}
                </div>
                <div className="mt-1 text-[11px] text-[#788092]">
                  Trung bình biên độ khớp so với mốc 100%
                </div>
              </div>

              <div className="obs-card rounded-2xl p-4">
                <div className="flex items-center justify-between text-xs text-[#9BA3B5] font-semibold">
                  <span>Điểm kỹ thuật AI</span>
                  <Cpu className="w-4 h-4 text-[#8BB8FF]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-3xl font-bold tabular-nums text-[#8BB8FF]">
                    {kpis.avgTech}%
                  </span>
                  {kpis.techDelta !== null && (
                    <span
                      className={`text-xs font-bold ${
                        kpis.techDelta >= 0 ? 'text-[#6EE7B7]' : 'text-[#FDA4AF]'
                      }`}
                    >
                      {kpis.techDelta >= 0 ? `+${kpis.techDelta}%` : `${kpis.techDelta}%`}
                    </span>
                  )}
                </div>
                <div className="mt-1 text-[11px] text-[#788092]">
                  Sai số tái tạo MSE TB: <span className="font-mono text-[#D3D8E3]">{kpis.avgMse}</span>
                </div>
              </div>

              <div className="obs-card rounded-2xl p-4">
                <div className="flex items-center justify-between text-xs text-[#9BA3B5] font-semibold">
                  <span>Tỷ lệ rep đạt chuẩn</span>
                  {kpis.latestSts !== null ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-[#FCD34D] bg-[#2C2011] border border-[#5B411B] px-2 py-0.5 rounded-full">
                      <Timer className="w-3 h-3" />
                      5xSTS {kpis.latestSts}s
                    </span>
                  ) : (
                    <Activity className="w-4 h-4 text-[#C4B5FD]" />
                  )}
                </div>
                <div className="mt-2 text-3xl font-bold tabular-nums text-white">
                  {kpis.passPct}%
                </div>
                <div className="mt-1 text-[11px] text-[#788092]">
                  Đạt <strong className="text-[#6EE7B7]">{kpis.totalPassed}</strong> /{' '}
                  {kpis.totalReps} lượt thực tế
                </div>
              </div>
            </section>

            {/* 2 Merged Charts */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Chart 1: Combined Recovery (LSI % + AI TechScore % on unified 0..100% axis; ROM & MSE in tooltip) */}
              <div className="obs-card rounded-2xl p-4">
                <h3 className="text-sm font-bold text-[#F3F5F8] mb-0.5">
                  Xu hướng Phục hồi (LSI % &amp; Điểm AI %)
                </h3>
                <p className="text-[11px] text-[#788092] mb-3">
                  Rê chuột vào từng điểm để xem chi tiết góc đỉnh (°) và sai số MSE.
                </p>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 6, right: 14, left: -16, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#222631" />
                      <XAxis
                        dataKey="shortLabel"
                        interval={0}
                        angle={-30}
                        textAnchor="end"
                        height={52}
                        tickMargin={6}
                        tick={{ fontSize: chartData.length > 14 ? 9.5 : 10.5, fill: '#8A92A3' }}
                      />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#8A92A3' }} unit="%" />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const d = payload[0].payload as (typeof chartData)[number];
                          return (
                            <div className="rounded-xl bg-[#14171F] border border-[#2B3140] px-3 py-2 text-xs shadow-xl space-y-1">
                              <div className="font-bold text-white">{d.label}</div>
                              <div className="text-[#6EE7B7]">
                                LSI: <strong>{d.lsiPct}%</strong> (Góc đỉnh TB {d.peakAngleDeg}°)
                              </div>
                              <div className="text-[#8BB8FF]">
                                Điểm AI: <strong>{d.techScorePct}%</strong> (MSE{' '}
                                <span className="font-mono">{d.mse.toFixed(4)}</span>)
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
                      <Line
                        type="monotone"
                        dataKey="lsiPct"
                        name="LSI (% bên lành)"
                        stroke="#34D399"
                        strokeWidth={2.5}
                        dot={{ r: 3.5 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="techScorePct"
                        name="Điểm kỹ thuật AI (%)"
                        stroke="#7CA8FA"
                        strokeWidth={2.5}
                        dot={{ r: 3.5 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Chart 2: Merged Pass vs 3 Error Groups + ROM Shortfall */}
              <div className="obs-card rounded-2xl p-4">
                <h3 className="text-sm font-bold text-[#F3F5F8] mb-0.5">
                  Chất lượng từng buổi (Đạt &amp; Phân loại lỗi)
                </h3>
                <p className="text-[11px] text-[#788092] mb-3">
                  Thống kê lượt Đạt và phân loại 3 nhóm lỗi kỹ thuật trong từng buổi.
                </p>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 6, right: 12, left: -18, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#222631" />
                      <XAxis
                        dataKey="shortLabel"
                        interval={0}
                        angle={-30}
                        textAnchor="end"
                        height={52}
                        tickMargin={6}
                        tick={{ fontSize: chartData.length > 14 ? 9.5 : 10.5, fill: '#8A92A3' }}
                      />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#8A92A3' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#14171F',
                          borderColor: '#2B3140',
                          borderRadius: '12px',
                          color: '#EEF1F6',
                          fontSize: '12px',
                        }}
                        labelFormatter={(_, payload) => payload?.[0]?.payload?.label ?? ''}
                      />
                      <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
                      <Bar dataKey="passedReps" stackId="a" name="Đạt" fill="#34D399" />
                      <Bar dataKey="errTrunk" stackId="a" name="Lỗi Lưng" fill="#F59E0B" />
                      <Bar dataKey="errJoint" stackId="a" name="Lỗi Khớp" fill="#FB7185" />
                      <Bar dataKey="errTempo" stackId="a" name="Lỗi Nhịp" fill="#A78BFA" />
                      <Bar
                        dataKey="errRom"
                        stackId="a"
                        name="Thiếu góc"
                        fill="#64748B"
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </section>
          </>
        )
      )}

      {/* 1 Streamlined 5-Column Exercise Table */}
      <section className="obs-card rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#1F232D] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#F3F5F8]">Tổng quan 6 động tác</h3>
          <span className="text-[11px] text-[#788092]">Lên cấp sau 2 buổi đạt liên tiếp</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#13151B] border-b border-[#1F232D] text-[#7C8496] text-[11px]">
                <th className="py-2.5 pl-4 pr-3">Bài</th>
                <th className="py-2.5 px-3">Cấp</th>
                <th className="py-2.5 px-3">Chuỗi lên cấp</th>
                <th className="py-2.5 px-3">Kế hoạch ca tới</th>
                <th className="py-2.5 pl-3 pr-4 text-right">LSI gần nhất</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D202A]">
              {EXERCISE_LIST.map((ex) => {
                const st = exerciseStates[ex.id];
                const cfg = REHAB_LEVELS[st.currentLevel];
                const latestLsi = latestLsiByExercise[ex.id];

                return (
                  <tr key={ex.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 pl-4 pr-3 font-bold text-[#F1F4F9]">
                      {ex.code}{' '}
                      <span className="font-normal text-[#9BA3B5]">
                        · {ex.nameVi.split('(')[0].trim()}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#1F1B33] text-[#C4B5FD] border border-[#3B3066]">
                        {cfg.shortVi}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#B8C0D0]">
                      {st.currentLevel < 4 ? `${st.consecutivePassSessions}/2` : 'Tối đa'}
                    </td>
                    <td className="py-2.5 px-3">
                      {st.pendingCarryOverReps > 0 ? (
                        <span className="text-[#FDA4AF] font-semibold">
                          Tập bù +{st.pendingCarryOverReps} rep
                          {st.pendingSupplementaryId ? ` + bổ trợ ${st.pendingSupplementaryId}` : ''}
                        </span>
                      ) : st.romEaseDeg > 0 ? (
                        <span className="text-[#FCD34D] font-semibold">
                          Hạ nhẹ -{st.romEaseDeg}° ROM
                        </span>
                      ) : (
                        <span className="text-[#788092]">Lịch chuẩn 5 rep</span>
                      )}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 text-right font-mono font-bold text-[#6EE7B7]">
                      {latestLsi !== undefined ? `${latestLsi}%` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3-Level Nested History: Real Calendar Day -> Ca tập (with proposed exercises) -> Exercise Records */}
      {sessionsByDayAndCa.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-sm font-bold text-[#F3F5F8]">
              Nhật ký buổi tập ({filteredSessions.length} lượt · {sessionsByDayAndCa.length} ngày)
            </h3>
            <span className="text-[11px] text-[#788092]">
              Phân nhóm theo Ngày → Ca tập → Bài tập
            </span>
          </div>

          {sessionsByDayAndCa.map((dayGroup) => (
            <div key={dayGroup.dayKey} className="obs-card rounded-2xl overflow-hidden">
              {/* Level 1: Real Calendar Day Header */}
              <div className="px-4 py-3 bg-[#141821] border-b border-[#222836] flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 font-extrabold text-white">
                  <CalendarDays className="w-4 h-4 text-[#7CA8FA]" aria-hidden="true" />
                  {dayGroup.label}
                </span>
                <div className="flex items-center gap-3 text-[11px] text-[#9BA3B5]">
                  <span>
                    <strong className="text-white">{dayGroup.shifts.length}</strong> ca
                  </span>
                  <span>
                    Đạt{' '}
                    <strong className="text-[#6EE7B7]">
                      {dayGroup.passed}/{dayGroup.total}
                    </strong>{' '}
                    rep
                  </span>
                  <span>
                    AI TB <strong className="font-mono text-[#8BB8FF]">{dayGroup.avgAi}%</strong>
                  </span>
                </div>
              </div>

              {/* Level 2: Ca tập blocks inside this Real Day */}
              <div className="divide-y divide-[#222632]">
                {dayGroup.shifts.map((sh) => (
                  <div key={`${dayGroup.dayKey}-ca-${sh.caNumber}`} className="bg-[#0F1116]/60">
                    {/* Ca Sub-Header + Proposed Exercises Strip */}
                    <div className="px-4 py-2.5 bg-[#12151C] border-b border-[#1C202A] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 font-bold text-[#8BB8FF]">
                          <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                          Ca {sh.caNumber}
                        </span>

                        {/* Proposed exercises for this Ca with ✓ checkmarks */}
                        {sh.shift && (
                          <div className="flex flex-wrap items-center gap-1">
                            {sh.shift.items.map((prop) => {
                              const done =
                                sh.shift!.completedExerciseIds.includes(prop.exerciseId) ||
                                sh.practicedIds.has(prop.exerciseId);
                              return (
                                <span
                                  key={prop.exerciseId}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                    done
                                      ? 'bg-[#10241B] border-[#1F4A36] text-[#6EE7B7]'
                                      : 'bg-[#161922] border-[#262B38] text-[#6E7687]'
                                  }`}
                                >
                                  {done && <Check className="w-2.5 h-2.5" />}
                                  {prop.exerciseId}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5 text-[11px] text-[#8B93A4]">
                        <span>
                          {sh.items.length} lượt · Đạt{' '}
                          <strong className="text-[#6EE7B7]">
                            {sh.passed}/{sh.total}
                          </strong>
                        </span>
                        <span className="font-mono text-[#8BB8FF] font-semibold">
                          AI {sh.avgAi}%
                        </span>
                      </div>
                    </div>

                    {/* Level 3: Individual Exercise Sessions inside this Ca */}
                    <div className="divide-y divide-[#1A1E28]">
                      {sh.items.map((s) => {
                        const ex = EXERCISE_SPECS[s.exerciseId];
                        return (
                          <details key={s.sessionUuid} className="group">
                            <summary className="list-none pl-6 pr-4 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-white/[0.02] cursor-pointer text-xs">
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <ChevronDown className="w-3.5 h-3.5 text-[#687082] transition-transform group-open:rotate-180 shrink-0" />
                                <span className="font-mono text-[#788092]">
                                  {formatTimeOnly(s.completedAtISO)}
                                </span>
                                <span className="font-bold text-[#F3F5F8]">{ex.code}</span>
                                <span className="text-[#9BA3B5] hidden md:inline">
                                  · {ex.nameVi.split('(')[0].trim()}
                                </span>
                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#1A1E28] text-[#B8C0D0] border border-[#2A303E]">
                                  {s.isWeeklyAssessment ? 'Tuần' : `Cấp ${s.levelBefore}`}
                                </span>
                                {s.levelTransition === 'up' && (
                                  <span className="text-[10px] font-bold text-[#6EE7B7]">
                                    ↑ Lên Cấp {s.levelAfter}
                                  </span>
                                )}
                                {s.levelTransition === 'down' && (
                                  <span className="text-[10px] font-bold text-[#FCD34D]">
                                    ↓ Hạ Cấp {s.levelAfter}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-3">
                                <span className="text-[#D3D8E3]">
                                  Đạt{' '}
                                  <strong className="text-[#6EE7B7]">
                                    {s.passedReps}/{s.totalReps}
                                  </strong>
                                </span>
                                <span className="font-mono text-[#8BB8FF] font-bold">
                                  AI {s.avgTechScorePct}%
                                </span>
                                <span className="font-mono text-[#6EE7B7] hidden sm:inline">
                                  LSI {s.avgLsiPct}%
                                </span>
                                {s.id !== undefined && (
                                  <button
                                    type="button"
                                    aria-label={`Xóa buổi tập ${ex.code}`}
                                    onClick={(e) => {
                                      e.preventDefault();
                                      if (window.confirm(`Xóa buổi tập ${ex.code}?`)) {
                                        void onDeleteSession(s.id!);
                                      }
                                    }}
                                    className="p-1 rounded-lg text-[#687082] hover:text-[#FDA4AF] hover:bg-[#31151E] cursor-pointer no-print"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </summary>

                            <div className="px-4 pb-3 pt-1.5 ml-8 text-xs text-[#9BA3B5] space-y-1.5 border-t border-[#1A1E28]">
                              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                                <span>
                                  Góc đỉnh TB:{' '}
                                  <strong className="text-white">{s.avgPeakAngleDeg}°</strong>
                                </span>
                                <span>
                                  MSE:{' '}
                                  <strong className="font-mono text-white">
                                    {s.avgMse.toFixed(5)}
                                  </strong>
                                </span>
                                <span>
                                  Đau: <strong className="text-white">{s.painScore}/10</strong>
                                </span>
                                <span>
                                  Mệt: <strong className="text-white">{s.fatigueScore}/10</strong>
                                </span>
                                {s.fiveTimesStsSec !== undefined && (
                                  <span>
                                    5xSTS:{' '}
                                    <strong className="text-[#FCD34D]">{s.fiveTimesStsSec}s</strong>
                                  </span>
                                )}
                              </div>
                              <p className="text-[#C7CDD9]">{s.prescriptionSummaryVi}</p>
                            </div>
                          </details>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
};
