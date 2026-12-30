/**
 * Longitudinal Recovery Progress Dashboard (Obsidian Dark Theme + 100% Real Data Only).
 * Zero pre-seeded / mock data: every chart point and KPI comes exclusively from
 * saved real webcam sessions evaluated by the user-trained MLP-AE model.
 */

import React, { useMemo } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Award,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Cpu,
  Play,
  Printer,
  Timer,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ErrorGroup } from '../../ai/autoencoderEngine';
import { EXERCISE_LIST, EXERCISE_SPECS } from '../../core/exercises';
import { computeLevelTargetDeg, REHAB_LEVELS } from '../../core/rehabEngine';
import type { ExerciseId } from '../../types/dataset';
import type {
  DailyRoadmapRecord,
  ExerciseProgressState,
  PatientProfile,
  RehabSessionRecord,
} from '../../types/rehab';

interface RecoveryDashboardViewProps {
  profile: PatientProfile;
  exerciseStates: Record<ExerciseId, ExerciseProgressState>;
  sessions: RehabSessionRecord[];
  dailyRoadmap: DailyRoadmapRecord;
  filterExercise: 'ALL' | ExerciseId;
  onFilterExerciseChange: (ex: 'ALL' | ExerciseId) => void;
  filterMode: 'all' | 'daily' | 'weekly';
  onFilterModeChange: (mode: 'all' | 'daily' | 'weekly') => void;
  onDeleteSession: (id: number) => Promise<void>;
  onJumpToExercise: (exerciseId: ExerciseId) => void;
}

const ERROR_GROUP_LABELS: Record<ErrorGroup, { labelVi: string; bg: string }> = {
  trunk_lean: {
    labelVi: 'Nghiêng trục lưng / Gập thân',
    bg: 'bg-[#F59E0B]',
  },
  joint_comp: {
    labelVi: 'Nhún vai / Lệch chậu bù trừ',
    bg: 'bg-[#FB7185]',
  },
  uncontrolled: {
    labelVi: 'Vung giật / Quá nhanh mất giữ',
    bg: 'bg-[#A78BFA]',
  },
};

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${mi}`;
}

export const RecoveryDashboardView: React.FC<RecoveryDashboardViewProps> = ({
  profile,
  exerciseStates,
  sessions,
  dailyRoadmap,
  filterExercise,
  onFilterExerciseChange,
  filterMode,
  onFilterModeChange,
  onDeleteSession,
  onJumpToExercise,
}) => {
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

    const errorTotals: Record<ErrorGroup, number> = {
      trunk_lean: 0,
      joint_comp: 0,
      uncontrolled: 0,
    };
    for (const s of filteredSessions) {
      errorTotals.trunk_lean += s.errorCounts.trunk_lean;
      errorTotals.joint_comp += s.errorCounts.joint_comp;
      errorTotals.uncontrolled += s.errorCounts.uncontrolled;
    }
    const totalTechErrors =
      errorTotals.trunk_lean + errorTotals.joint_comp + errorTotals.uncontrolled;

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
      errorTotals,
      totalTechErrors,
    };
  }, [filteredSessions, sessions]);

  const chartData = useMemo(() => {
    return filteredSessions.map((s, idx) => ({
      label: `${s.exerciseId} (${formatShortDate(s.completedAtISO)})`,
      shortLabel: `#${idx + 1} ${s.exerciseId}`,
      peakAngleDeg: s.avgPeakAngleDeg,
      lsiPct: s.avgLsiPct,
      techScorePct: s.avgTechScorePct,
      mseMilli: Number((s.avgMse * 1000).toFixed(3)),
      passedReps: s.passedReps,
      failedReps: s.failedReps,
    }));
  }, [filteredSessions]);

  const darkTooltipStyle = {
    backgroundColor: '#14171E',
    borderColor: '#2B3140',
    borderRadius: '12px',
    color: '#EEF1F6',
    fontSize: '12px',
  };

  return (
    <div className="space-y-5">
      {/* Top Header Row */}
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#F5F7FB]">
            Tiến Độ Phục Hồi Thực Tế
          </h2>
          <p className="text-xs sm:text-sm text-[#8B93A4] mt-0.5">
            {profile.patientName} ({profile.patientCode}) • Phục hồi{' '}
            <strong className="text-[#D3D8E3]">
              {profile.affectedSide === 'right' ? 'Bên Phải' : 'Bên Trái'}
            </strong>{' '}
            • Ngày {dailyRoadmap.dayNumber} • 100% dữ liệu thật (MLP-AE 32×19)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          <select
            aria-label="Lọc theo động tác"
            value={filterExercise}
            onChange={(e) => onFilterExerciseChange(e.target.value as 'ALL' | ExerciseId)}
            className="obs-input rounded-xl px-3 py-2 text-xs font-semibold"
          >
            <option value="ALL">Tất cả 6 động tác</option>
            {EXERCISE_LIST.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.code} — {ex.nameVi}
              </option>
            ))}
          </select>

          <select
            aria-label="Lọc theo loại buổi tập"
            value={filterMode}
            onChange={(e) => onFilterModeChange(e.target.value as 'all' | 'daily' | 'weekly')}
            className="obs-input rounded-xl px-3 py-2 text-xs font-semibold"
          >
            <option value="all">Mọi buổi tập</option>
            <option value="daily">Tập hằng ngày</option>
            <option value="weekly">Đánh giá tuần</option>
          </select>

          <button
            type="button"
            onClick={() => window.print()}
            disabled={sessions.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl obs-btn-primary disabled:opacity-35 text-xs font-bold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Xuất PDF
          </button>
        </div>
      </section>

      {/* Honest Empty State when zero real sessions exist */}
      {sessions.length === 0 ? (
        <section className="obs-card rounded-2xl border-dashed border-[#2C3240] p-8 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#172033] border border-[#2C4678] text-[#8BB8FF] flex items-center justify-center mx-auto mb-3">
            <Activity className="w-6 h-6" aria-hidden="true" />
          </div>
          <h3 className="text-base font-bold text-[#F3F5F8]">
            Chưa có dữ liệu buổi tập thực tế nào
          </h3>
          <p className="text-xs sm:text-sm text-[#8B93A4] max-w-lg mx-auto mt-1.5 leading-relaxed">
            Hệ thống cam kết <strong className="text-[#E2E8F0]">không dùng số liệu giả lập</strong>.
            Hãy hoàn tất buổi tập đầu tiên ở tab <strong className="text-[#8BB8FF]">Tập Phục Hồi AI</strong>{' '}
            để biểu đồ ROM, LSI %, TechScore và MSE tự động hiển thị tại đây.
          </p>
          <button
            type="button"
            onClick={() => onJumpToExercise(dailyRoadmap.items[0]?.exerciseId ?? 'UE-01')}
            className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl obs-btn-primary text-xs font-extrabold cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            Bắt đầu buổi tập đầu tiên ({dailyRoadmap.items[0]?.exerciseId ?? 'UE-01'})
          </button>
        </section>
      ) : filteredSessions.length === 0 ? (
        <section className="obs-card rounded-2xl p-6 text-center text-xs text-[#8B93A4]">
          Không có buổi tập nào khớp với bộ lọc hiện tại.
        </section>
      ) : (
        kpis && (
          <>
            {/* 4 Obsidian KPI Cards */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="obs-card rounded-2xl p-4">
                <div className="flex items-center justify-between text-xs text-[#9BA3B5] font-semibold">
                  <span>Buổi tập thực tế</span>
                  <span className="w-7 h-7 rounded-lg bg-[#1A1D25] border border-[#282D3A] flex items-center justify-center text-[#8BB8FF]">
                    <Calendar className="w-3.5 h-3.5" />
                  </span>
                </div>
                <div className="mt-2.5 text-3xl font-bold tabular-nums text-white">
                  {kpis.totalSessions}
                </div>
                <div className="mt-1.5 text-[11px] text-[#7D8597]">
                  {kpis.totalReps} rep • Đạt{' '}
                  <strong className="text-[#6EE7B7]">
                    {kpis.totalPassed}/{kpis.totalReps} ({kpis.passPct}%)
                  </strong>
                </div>
              </div>

              <div className="obs-card rounded-2xl p-4">
                <div className="flex items-center justify-between text-xs text-[#9BA3B5] font-semibold">
                  <span>Đối xứng chi (LSI %)</span>
                  <span className="w-7 h-7 rounded-lg bg-[#1A1D25] border border-[#282D3A] flex items-center justify-center text-[#6EE7B7]">
                    <TrendingUp className="w-3.5 h-3.5" />
                  </span>
                </div>
                <div className="mt-2.5 flex items-baseline gap-2">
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
                <div className="mt-1.5 text-[11px] text-[#7D8597]">So với mốc 100% bên lành</div>
              </div>

              <div className="obs-card rounded-2xl p-4">
                <div className="flex items-center justify-between text-xs text-[#9BA3B5] font-semibold">
                  <span>Độ chuẩn AI (MLP-AE)</span>
                  <span className="w-7 h-7 rounded-lg bg-[#1A1D25] border border-[#282D3A] flex items-center justify-center text-[#C4B5FD]">
                    <Cpu className="w-3.5 h-3.5" />
                  </span>
                </div>
                <div className="mt-2.5 flex items-baseline gap-2">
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
                <div className="mt-1.5 text-[11px] text-[#7D8597]">
                  MSE TB: <span className="font-mono text-[#D3D8E3]">{kpis.avgMse}</span>
                </div>
              </div>

              <div className="obs-card rounded-2xl p-4">
                <div className="flex items-center justify-between text-xs text-[#9BA3B5] font-semibold">
                  <span>Chức năng 5xSTS</span>
                  <span className="w-7 h-7 rounded-lg bg-[#1A1D25] border border-[#282D3A] flex items-center justify-center text-[#FCD34D]">
                    <Timer className="w-3.5 h-3.5" />
                  </span>
                </div>
                <div className="mt-2.5 text-3xl font-bold tabular-nums text-white">
                  {kpis.latestSts !== null ? `${kpis.latestSts}s` : '—'}
                </div>
                <div className="mt-1.5 text-[11px] text-[#7D8597]">
                  {kpis.latestSts !== null
                    ? kpis.latestSts <= 12
                      ? 'Đạt ngưỡng an toàn (< 12s)'
                      : 'Tiếp tục rèn cơ đùi (< 12s)'
                    : 'Tập 5 rep LE-02 để tự đo'}
                </div>
              </div>
            </section>

            {/* Primary Longitudinal Dark Charts */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="obs-card rounded-2xl p-4">
                <h3 className="text-sm font-bold text-[#F3F5F8] mb-0.5">
                  1. Biên độ khớp (°) &amp; Đối xứng bên lành (LSI %)
                </h3>
                <p className="text-[11px] text-[#7D8597] mb-3">
                  Đo trực tiếp từ khung xương 3D trên từng buổi tập thực tế.
                </p>
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartData} margin={{ top: 6, right: 8, left: -14, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#222631" />
                      <XAxis dataKey="shortLabel" tick={{ fontSize: 11, fill: '#8A92A3' }} />
                      <YAxis
                        yAxisId="lsi"
                        domain={[0, 100]}
                        tick={{ fontSize: 11, fill: '#6EE7B7' }}
                        unit="%"
                      />
                      <YAxis
                        yAxisId="deg"
                        orientation="right"
                        domain={[0, 180]}
                        tick={{ fontSize: 11, fill: '#7CA8FA' }}
                        unit="°"
                      />
                      <Tooltip
                        contentStyle={darkTooltipStyle}
                        labelFormatter={(_, payload) => payload?.[0]?.payload?.label ?? ''}
                      />
                      <Legend wrapperStyle={{ fontSize: 11, color: '#9BA3B5' }} />
                      <Line
                        yAxisId="lsi"
                        type="monotone"
                        dataKey="lsiPct"
                        name="LSI (% bên lành)"
                        stroke="#34D399"
                        strokeWidth={2.5}
                        dot={{ r: 3.5 }}
                      />
                      <Line
                        yAxisId="deg"
                        type="monotone"
                        dataKey="peakAngleDeg"
                        name="Góc đỉnh TB (°)"
                        stroke="#7CA8FA"
                        strokeWidth={2.2}
                        strokeDasharray="4 3"
                        dot={{ r: 3 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="obs-card rounded-2xl p-4">
                <h3 className="text-sm font-bold text-[#F3F5F8] mb-0.5">
                  2. Điểm kỹ thuật MLP-AE (%) &amp; Sai số tái tạo (MSE×1000)
                </h3>
                <p className="text-[11px] text-[#7D8597] mb-3">
                  Tập càng mượt ít bù trừ, TechScore càng cao và MSE càng giảm về 0.
                </p>
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartData} margin={{ top: 6, right: 8, left: -14, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#222631" />
                      <XAxis dataKey="shortLabel" tick={{ fontSize: 11, fill: '#8A92A3' }} />
                      <YAxis
                        yAxisId="score"
                        domain={[0, 100]}
                        tick={{ fontSize: 11, fill: '#A78BFA' }}
                        unit="%"
                      />
                      <YAxis
                        yAxisId="mse"
                        orientation="right"
                        tick={{ fontSize: 11, fill: '#FB7185' }}
                      />
                      <Tooltip
                        contentStyle={darkTooltipStyle}
                        labelFormatter={(_, payload) => payload?.[0]?.payload?.label ?? ''}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Line
                        yAxisId="score"
                        type="monotone"
                        dataKey="techScorePct"
                        name="Điểm AI (%)"
                        stroke="#A78BFA"
                        strokeWidth={2.5}
                        dot={{ r: 3.5 }}
                      />
                      <Bar
                        yAxisId="mse"
                        dataKey="mseMilli"
                        name="MSE×1000"
                        fill="#FB7185"
                        fillOpacity={0.55}
                        radius={[6, 6, 0, 0]}
                        barSize={20}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </section>

            {/* Pass/Fail Bars + 3-Group Error Profile */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7 obs-card rounded-2xl p-4">
                <h3 className="text-sm font-bold text-[#F3F5F8] mb-0.5">
                  3. Số lượt Đạt vs. Chưa đạt qua từng buổi
                </h3>
                <p className="text-[11px] text-[#7D8597] mb-3">
                  Cơ sở để động cơ lâm sàng quyết định thăng cấp hay giao tập bù.
                </p>
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#222631" />
                      <XAxis dataKey="shortLabel" tick={{ fontSize: 11, fill: '#8A92A3' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#8A92A3' }} />
                      <Tooltip
                        contentStyle={darkTooltipStyle}
                        labelFormatter={(_, payload) => payload?.[0]?.payload?.label ?? ''}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="passedReps" stackId="a" name="Rep Đạt" fill="#34D399" />
                      <Bar
                        dataKey="failedReps"
                        stackId="a"
                        name="Rep Chưa đạt"
                        fill="#FB7185"
                        radius={[5, 5, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="lg:col-span-5 obs-card rounded-2xl p-4 flex flex-col justify-between">
                <div>
                  <h3 className="text-sm font-bold text-[#F3F5F8] mb-0.5">
                    4. Hồ sơ 3 Nhóm Lỗi Bù Trừ (Explainable AI)
                  </h3>
                  <p className="text-[11px] text-[#7D8597] mb-4">
                    Phân tích nhóm đặc trưng có sai số tái tạo cao nhất trên các rep sai.
                  </p>

                  {kpis.totalTechErrors === 0 ? (
                    <div className="rounded-xl bg-[#10251C] border border-[#22513C] p-3.5 text-xs text-[#6EE7B7] flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Chưa ghi nhận lỗi bù trừ kỹ thuật nào — tư thế rất chuẩn!</span>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {(['trunk_lean', 'joint_comp', 'uncontrolled'] as ErrorGroup[]).map((g) => {
                        const count = kpis.errorTotals[g];
                        const pct = Math.round((count / kpis.totalTechErrors) * 100);
                        return (
                          <div key={g}>
                            <div className="flex justify-between text-xs font-semibold text-[#D3D8E3] mb-1">
                              <span>{ERROR_GROUP_LABELS[g].labelVi}</span>
                              <span className="font-mono">
                                {count} lần ({pct}%)
                              </span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-[#1E222D] overflow-hidden">
                              <div
                                className={`h-full rounded-full ${ERROR_GROUP_LABELS[g].bg}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-[#1F232D] text-[11px] text-[#788092]">
                  Bài tập có &lt;60% rep đạt do bù trừ tự động ghim tập bù (+3..+5 rep) &amp; chèn
                  1 bài bổ trợ cho ngày tiếp theo.
                </div>
              </div>
            </section>
          </>
        )
      )}

      {/* Obsidian 6-Exercise Status & Adaptive Plan Table (Screenshot-matched Table Style!) */}
      <section className="obs-card rounded-2xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#1F232D] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-[#7CA8FA]" aria-hidden="true" />
            <h3 className="text-sm font-bold text-[#F3F5F8]">
              Trạng Thái 4 Cấp Độ &amp; Lộ Trình 6 Động Tác
            </h3>
          </div>
          <span className="text-[11px] text-[#788092]">
            Lên cấp sau 2 buổi đạt liên tiếp • Trần 5 bài/ngày
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#13151B] border-b border-[#1F232D] text-[#7C8496] text-[11px] font-semibold">
                <th className="py-3 pl-4 pr-3">Động tác</th>
                <th className="py-3 px-3">Cấp độ</th>
                <th className="py-3 px-3">Trạng thái hôm nay</th>
                <th className="py-3 px-3">Mục tiêu ROM / AI</th>
                <th className="py-3 px-3">Mốc 100%</th>
                <th className="py-3 pl-3 pr-4 text-right no-print">Tập</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D202A]">
              {EXERCISE_LIST.map((ex) => {
                const st = exerciseStates[ex.id];
                const cfg = REHAB_LEVELS[st.currentLevel];
                const baseline = profile.healthyBaselineDeg[ex.id];
                const targetDeg = computeLevelTargetDeg(
                  ex.id,
                  st.currentLevel,
                  baseline,
                  st.romEaseDeg
                );
                const planEntry = dailyRoadmap.items.find((p) => p.exerciseId === ex.id);
                const doneToday = dailyRoadmap.completedExerciseIds.includes(ex.id);

                return (
                  <tr key={ex.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3 pl-4 pr-3">
                      <div className="font-bold text-[#F1F4F9]">
                        {ex.code} — {ex.nameVi}
                      </div>
                      <div className="text-[11px] text-[#788092]">
                        {ex.category === 'upper' ? 'Chi trên (Ngồi)' : 'Chi dưới & Thăng bằng'}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#1F1B33] text-[#C4B5FD] border border-[#3B3066]">
                        {cfg.shortVi}
                      </span>
                      {st.currentLevel < 4 && (
                        <div className="text-[10px] text-[#788092] mt-1">
                          Chuỗi: {st.consecutivePassSessions}/2
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {doneToday ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#122B20] text-[#6EE7B7] border border-[#22523D]">
                          <span className="w-1.5 h-1.5 rounded-full bg-current" />
                          Đã xong hôm nay
                        </span>
                      ) : planEntry ? (
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            planEntry.reason === 'remedial'
                              ? 'bg-[#31151E] text-[#FDA4AF] border border-[#612336]'
                              : planEntry.reason === 'supplementary'
                                ? 'bg-[#2C2011] text-[#FCD34D] border border-[#5B411B]'
                                : 'bg-[#172033] text-[#8BB8FF] border border-[#2C4678]'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-current" />
                          {planEntry.reason === 'remedial'
                            ? `Tập bù +${planEntry.carryOverReps}`
                            : planEntry.reason === 'supplementary'
                              ? 'Bổ trợ khớp'
                              : `Trong lộ trình (${planEntry.totalTargetReps}r)`}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#1A1D25] text-[#7D8597] border border-[#272C38]">
                          Nghỉ luân phiên
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-[#D3D8E3]">
                      ≥ {targetDeg}° · AI ≥ {cfg.minTechScorePct}%
                    </td>
                    <td className="py-3 px-3">
                      <span className="font-mono font-bold text-white">{baseline}°</span>{' '}
                      <span className="text-[10px] text-[#7D8597]">
                        ({profile.baselineSource[ex.id] === 'webcam_healthy' ? 'Bên lành' : 'AAOS'})
                      </span>
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right no-print">
                      <button
                        type="button"
                        onClick={() => onJumpToExercise(ex.id)}
                        aria-label={`Tập ngay ${ex.code}`}
                        className="w-8 h-8 rounded-full bg-[#191D26] hover:bg-[#233252] border border-[#2A303E] hover:border-[#496FB5] text-[#A2AAB9] hover:text-[#8BB8FF] inline-flex items-center justify-center cursor-pointer transition-colors"
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Real Session History Log */}
      {filteredSessions.length > 0 && (
        <section className="obs-card rounded-2xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#1F232D] flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-[#8BB8FF]" aria-hidden="true" />
            <h3 className="text-sm font-bold text-[#F3F5F8]">
              Nhật Ký Các Buổi Tập Thực Tế ({filteredSessions.length})
            </h3>
          </div>

          <div className="divide-y divide-[#1D202A]">
            {[...filteredSessions].reverse().map((s) => {
              const ex = EXERCISE_SPECS[s.exerciseId];
              return (
                <article
                  key={s.sessionUuid}
                  className="p-4 hover:bg-white/[0.015] transition-colors space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#F3F5F8] text-xs sm:text-sm">
                          {ex.code} — {ex.nameVi}
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#1B1F2A] text-[#B8C0D0] border border-[#2C3242]">
                          {s.isWeeklyAssessment
                            ? 'Đánh giá tuần'
                            : `Cấp ${s.levelBefore}${
                                s.levelAfter !== s.levelBefore ? ` → ${s.levelAfter}` : ''
                              }`}
                        </span>
                        {s.levelTransition === 'up' && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#122B20] text-[#6EE7B7] border border-[#22523D]">
                            • ↑ Thăng cấp
                          </span>
                        )}
                        {s.levelTransition === 'down' && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#2C2011] text-[#FCD34D] border border-[#5B411B]">
                            • ↓ Hạ bảo vệ
                          </span>
                        )}
                        {s.fiveTimesStsSec !== undefined && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#1F1B33] text-[#C4B5FD] border border-[#3B3066]">
                            5xSTS: {s.fiveTimesStsSec}s
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#788092] mt-0.5">
                        {formatShortDate(s.completedAtISO)} • Bên{' '}
                        {s.side === 'right' ? 'Phải' : 'Trái'} • Đau {s.painScore}/10 • Mệt{' '}
                        {s.fatigueScore}/10
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right text-xs">
                        <div className="font-bold text-white">
                          Đạt {s.passedReps}/{s.totalReps} ({Math.round(s.passRate * 100)}%)
                        </div>
                        <div className="text-[11px] text-[#8B93A4]">
                          {s.avgPeakAngleDeg}° (LSI {s.avgLsiPct}%) • AI{' '}
                          <strong className="text-[#8BB8FF]">{s.avgTechScorePct}%</strong> • MSE{' '}
                          <span className="font-mono">{s.avgMse.toFixed(4)}</span>
                        </div>
                      </div>

                      {s.id !== undefined && (
                        <button
                          type="button"
                          aria-label={`Xóa buổi tập ${ex.code}`}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Xóa buổi tập ${ex.code} (${formatShortDate(s.completedAtISO)})?`
                              )
                            ) {
                              void onDeleteSession(s.id!);
                            }
                          }}
                          className="p-2 rounded-lg text-[#687082] hover:text-[#FDA4AF] hover:bg-[#31151E] cursor-pointer no-print"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-[#A8B0C0] bg-[#111318] rounded-xl px-3 py-2 border border-[#1E222C]">
                    {s.prescriptionSummaryVi}
                  </p>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
