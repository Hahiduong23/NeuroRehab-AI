/**
 * Longitudinal Recovery Progress Dashboard (Phase 3 — 100% Real Data Only).
 * Zero pre-seeded / mock data: every chart point and KPI comes exclusively from
 * saved real webcam sessions evaluated by the user-trained MLP-AE model.
 */

import React, { useMemo, useState } from 'react';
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
import {
  buildTodayPlan,
  computeLevelTargetDeg,
  REHAB_LEVELS,
} from '../../core/rehabEngine';
import type { ExerciseId } from '../../types/dataset';
import type {
  ExerciseProgressState,
  PatientProfile,
  RehabSessionRecord,
} from '../../types/rehab';

interface RecoveryDashboardViewProps {
  profile: PatientProfile;
  exerciseStates: Record<ExerciseId, ExerciseProgressState>;
  sessions: RehabSessionRecord[];
  onDeleteSession: (id: number) => Promise<void>;
  onJumpToExercise: (exerciseId: ExerciseId) => void;
}

const ERROR_GROUP_LABELS: Record<ErrorGroup, { labelVi: string; color: string; bg: string }> = {
  trunk_lean: {
    labelVi: 'Nghiêng trục lưng / Gập thân',
    color: '#ef4444',
    bg: 'bg-rose-500',
  },
  joint_comp: {
    labelVi: 'Nhún vai / Lệch chậu bù trừ',
    color: '#f59e0b',
    bg: 'bg-amber-500',
  },
  uncontrolled: {
    labelVi: 'Vung giật / Quá nhanh mất giữ',
    color: '#8b5cf6',
    bg: 'bg-violet-500',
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
  onDeleteSession,
  onJumpToExercise,
}) => {
  const [filterExercise, setFilterExercise] = useState<'ALL' | ExerciseId>('ALL');
  const [filterMode, setFilterMode] = useState<'all' | 'daily' | 'weekly'>('all');

  const todayPlan = useMemo(
    () => buildTodayPlan(profile, exerciseStates),
    [profile, exerciseStates]
  );

  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      if (filterExercise !== 'ALL' && s.exerciseId !== filterExercise) return false;
      if (filterMode === 'daily' && s.isWeeklyAssessment) return false;
      if (filterMode === 'weekly' && !s.isWeeklyAssessment) return false;
      return true;
    });
  }, [sessions, filterExercise, filterMode]);

  const kpis = useMemo(() => {
    if (filteredSessions.length === 0) {
      return null;
    }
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
      idx: `#${idx + 1}`,
      label: `${s.exerciseId} (${formatShortDate(s.completedAtISO)})`,
      shortLabel: `#${idx + 1} ${s.exerciseId}`,
      peakAngleDeg: s.avgPeakAngleDeg,
      maxAngleDeg: s.maxPeakAngleDeg,
      lsiPct: s.avgLsiPct,
      techScorePct: s.avgTechScorePct,
      mseMilli: Number((s.avgMse * 1000).toFixed(3)),
      passedReps: s.passedReps,
      failedReps: s.failedReps,
      painScore: s.painScore,
    }));
  }, [filteredSessions]);

  const handlePrintReport = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Clinical Header + Print & Filter Controls */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-sky-700 bg-sky-50 border border-sky-200 px-2.5 py-1 rounded-full mb-2">
              <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
              100% Dữ Liệu Đo Thực Tế • Không Số Liệu Giả
            </div>
            <h2 className="text-xl font-black text-slate-900">
              Báo Cáo Tiến Độ Phục Hồi Chức Năng
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Người tập: <strong className="text-slate-900">{profile.patientName}</strong> (Mã:{' '}
              <strong>{profile.patientCode}</strong>) • Bên cần phục hồi:{' '}
              <strong>{profile.affectedSide === 'right' ? 'Bên Phải' : 'Bên Trái'}</strong> • AI
              chấm điểm: <strong>MLP-AE 32×19 (ROC-AUC 0.9956)</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <select
              aria-label="Lọc theo động tác"
              value={filterExercise}
              onChange={(e) => setFilterExercise(e.target.value as 'ALL' | ExerciseId)}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800"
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
              onChange={(e) => setFilterMode(e.target.value as 'all' | 'daily' | 'weekly')}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800"
            >
              <option value="all">Mọi buổi tập</option>
              <option value="daily">Tập thích ứng hằng ngày</option>
              <option value="weekly">Đánh giá tuần chuẩn hóa</option>
            </select>

            <button
              type="button"
              onClick={handlePrintReport}
              disabled={sessions.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              Xuất PDF / In Báo Cáo
            </button>
          </div>
        </div>
      </section>

      {/* Honest Empty State when zero real sessions exist */}
      {sessions.length === 0 ? (
        <section className="bg-white rounded-2xl border-2 border-dashed border-slate-300 p-8 text-center shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center mx-auto mb-3">
            <Activity className="w-7 h-7" aria-hidden="true" />
          </div>
          <h3 className="text-lg font-extrabold text-slate-900">
            Chưa có dữ liệu buổi tập thực tế nào được ghi nhận
          </h3>
          <p className="text-sm text-slate-600 max-w-xl mx-auto mt-2 leading-relaxed">
            Hệ thống cam kết <strong>không hiển thị số liệu giả lập</strong>. Ngay khi bạn hoàn tất
            và bấm <strong>“Hoàn tất & Lưu buổi tập”</strong> ở tab <strong>Tập Phục Hồi AI</strong>,
            các biểu đồ biên độ khớp (ROM), chỉ số đối xứng (LSI %), điểm chuẩn AI (MLP-AE) và xu
            hướng sai số MSE sẽ tự động hiện lên tại đây.
          </p>
          <button
            type="button"
            onClick={() => onJumpToExercise(todayPlan[0]?.exerciseId ?? 'UE-01')}
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm shadow cursor-pointer"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            Bắt đầu buổi tập đầu tiên ({todayPlan[0]?.exerciseId ?? 'UE-01'})
          </button>
        </section>
      ) : filteredSessions.length === 0 ? (
        <section className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-sm text-slate-600">
          Không có buổi tập nào khớp với bộ lọc hiện tại. Hãy chọn <strong>Tất cả 6 động tác</strong>{' '}
          hoặc <strong>Mọi buổi tập</strong>.
        </section>
      ) : (
        kpis && (
          <>
            {/* 4 Objective Clinical KPIs */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                  <span>TỔNG BUỔI TẬP THỰC TẾ</span>
                  <Calendar className="w-4 h-4 text-sky-600" aria-hidden="true" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-3xl font-black text-slate-900">{kpis.totalSessions}</span>
                  <span className="text-xs font-semibold text-slate-500">buổi</span>
                </div>
                <div className="mt-2 text-xs text-slate-600">
                  Đã chấm <strong className="text-slate-900">{kpis.totalReps} rep</strong> • Tỷ lệ
                  đạt{' '}
                  <strong className="text-emerald-700">
                    {kpis.totalPassed}/{kpis.totalReps} ({kpis.passPct}%)
                  </strong>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                  <span>ĐỐI XỨNG CHI (LSI %)</span>
                  <TrendingUp className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-3xl font-black text-emerald-700">{kpis.avgLsi}%</span>
                  {kpis.lsiDelta !== null && (
                    <span
                      className={`inline-flex items-center text-xs font-extrabold ${
                        kpis.lsiDelta >= 0 ? 'text-emerald-600' : 'text-rose-600'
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
                <div className="mt-2 text-xs text-slate-600">
                  So với mốc 100% bên lành đã hiệu chuẩn
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                  <span>ĐỘ CHUẨN AI (MLP-AE)</span>
                  <Cpu className="w-4 h-4 text-indigo-600" aria-hidden="true" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-3xl font-black text-indigo-700">{kpis.avgTech}%</span>
                  {kpis.techDelta !== null && (
                    <span
                      className={`inline-flex items-center text-xs font-extrabold ${
                        kpis.techDelta >= 0 ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {kpis.techDelta >= 0 ? `+${kpis.techDelta}%` : `${kpis.techDelta}%`}
                    </span>
                  )}
                </div>
                <div className="mt-2 text-xs text-slate-600">
                  Sai số tái tạo MSE TB: <strong className="font-mono">{kpis.avgMse}</strong>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                  <span>CHỨC NĂNG 5xSTS (LE-02)</span>
                  <Timer className="w-4 h-4 text-amber-600" aria-hidden="true" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-3xl font-black text-slate-900">
                    {kpis.latestSts !== null ? `${kpis.latestSts}s` : '—'}
                  </span>
                </div>
                <div className="mt-2 text-xs text-slate-600">
                  {kpis.latestSts !== null
                    ? kpis.latestSts <= 12
                      ? 'Đạt ngưỡng an toàn đi lại (< 12s)'
                      : 'Cần cải thiện sức cơ đùi & thăng bằng (mục tiêu < 12s)'
                    : 'Tập đủ 5 rep bài LE-02 để đo thời gian'}
                </div>
              </div>
            </section>

            {/* Primary Longitudinal Charts */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Chart 1: ROM Peak Angle & LSI % */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <h3 className="text-sm font-extrabold text-slate-900 mb-1">
                  1. Tiến trình Biên độ khớp (°) & Đối xứng bên lành (LSI %)
                </h3>
                <p className="text-xs text-slate-500 mb-4">
                  Đo bằng hình học 3D trục cơ thể trên từng buổi tập thực tế.
                </p>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="shortLabel" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis
                        yAxisId="lsi"
                        domain={[0, 100]}
                        tick={{ fontSize: 11, fill: '#059669' }}
                        unit="%"
                      />
                      <YAxis
                        yAxisId="deg"
                        orientation="right"
                        domain={[0, 180]}
                        tick={{ fontSize: 11, fill: '#0284c7' }}
                        unit="°"
                      />
                      <Tooltip
                        labelFormatter={(_, payload) =>
                          payload?.[0]?.payload?.label ?? ''
                        }
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Line
                        yAxisId="lsi"
                        type="monotone"
                        dataKey="lsiPct"
                        name="LSI (% bên lành)"
                        stroke="#10b981"
                        strokeWidth={3}
                        dot={{ r: 4 }}
                      />
                      <Line
                        yAxisId="deg"
                        type="monotone"
                        dataKey="peakAngleDeg"
                        name="Góc đỉnh TB (°)"
                        stroke="#0284c7"
                        strokeWidth={2.5}
                        strokeDasharray="4 3"
                        dot={{ r: 3.5 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Chart 2: Autoencoder TechScore % & MSE */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <h3 className="text-sm font-extrabold text-slate-900 mb-1">
                  2. Độ chuẩn kỹ thuật MLP-AE (%) & Sai số tái tạo (MSE × 1000)
                </h3>
                <p className="text-xs text-slate-500 mb-4">
                  Khi vận động mượt và ít bù trừ hơn, TechScore tăng lên và MSE giảm xuống gần 0.
                </p>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="shortLabel" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis
                        yAxisId="score"
                        domain={[0, 100]}
                        tick={{ fontSize: 11, fill: '#4f46e5' }}
                        unit="%"
                      />
                      <YAxis
                        yAxisId="mse"
                        orientation="right"
                        tick={{ fontSize: 11, fill: '#e11d48' }}
                      />
                      <Tooltip
                        labelFormatter={(_, payload) =>
                          payload?.[0]?.payload?.label ?? ''
                        }
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Line
                        yAxisId="score"
                        type="monotone"
                        dataKey="techScorePct"
                        name="Điểm kỹ thuật AI (%)"
                        stroke="#4f46e5"
                        strokeWidth={3}
                        dot={{ r: 4 }}
                      />
                      <Bar
                        yAxisId="mse"
                        dataKey="mseMilli"
                        name="Sai số tái tạo (MSE×1000)"
                        fill="#fda4af"
                        radius={[6, 6, 0, 0]}
                        barSize={22}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </section>

            {/* Chart 3: Pass/Fail Bars + 3-Group Explainable AI Error Breakdown */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <h3 className="text-sm font-extrabold text-slate-900 mb-1">
                  3. Số lượt Đạt chuẩn vs. Chưa đạt qua từng buổi
                </h3>
                <p className="text-xs text-slate-500 mb-4">
                  Cơ sở để hệ thống tự quyết định thăng cấp hoặc giao tập bù ngày mai.
                </p>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="shortLabel" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                      <Tooltip
                        labelFormatter={(_, payload) =>
                          payload?.[0]?.payload?.label ?? ''
                        }
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar
                        dataKey="passedReps"
                        stackId="a"
                        name="Rep Đạt chuẩn"
                        fill="#10b981"
                        radius={[0, 0, 4, 4]}
                      />
                      <Bar
                        dataKey="failedReps"
                        stackId="a"
                        name="Rep Chưa đạt"
                        fill="#f43f5e"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 mb-1">
                    4. Hồ sơ 3 Nhóm Lỗi Bù Trừ (Explainable AI)
                  </h3>
                  <p className="text-xs text-slate-500 mb-4">
                    Phân tích từ nhóm đặc trưng có sai số tái tạo cao nhất trên các rep chưa đạt.
                  </p>

                  {kpis.totalTechErrors === 0 ? (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-xs text-emerald-800 flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />
                      <span>
                        Chưa ghi nhận lỗi bù trừ kỹ thuật nào trong bộ lọc này — tư thế rất chuẩn!
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-3.5">
                      {(['trunk_lean', 'joint_comp', 'uncontrolled'] as ErrorGroup[]).map((g) => {
                        const count = kpis.errorTotals[g];
                        const pct = Math.round((count / kpis.totalTechErrors) * 100);
                        return (
                          <div key={g}>
                            <div className="flex justify-between text-xs font-bold text-slate-700 mb-1">
                              <span>{ERROR_GROUP_LABELS[g].labelVi}</span>
                              <span>
                                {count} lần ({pct}%)
                              </span>
                            </div>
                            <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full ${ERROR_GROUP_LABELS[g].bg}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
                  Mỗi khi một bài có &lt;60% rep đạt do lỗi bù trừ, hệ thống tự động ghim tập bù
                  (+3..+5 rep) và gợi ý 1 bài bổ trợ khớp cho ngày mai.
                </div>
              </div>
            </section>
          </>
        )
      )}

      {/* 6-Exercise Current Level Matrix & Tomorrow's Adaptive Plan */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-sky-600" aria-hidden="true" />
            <h3 className="text-base font-extrabold text-slate-900">
              Trạng Thái 4 Cấp Độ & Kế Hoạch Tập Bù Tự Động (6 Động Tác)
            </h3>
          </div>
          <span className="text-xs text-slate-500">
            Thăng cấp khi đạt chuẩn 2 buổi liên tiếp • Giới hạn tối đa 5 bài/buổi
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[11px]">
                <th className="py-2.5 pr-3">Động tác</th>
                <th className="py-2.5 px-3">Cấp độ hiện tại</th>
                <th className="py-2.5 px-3">Mục tiêu ROM / AI</th>
                <th className="py-2.5 px-3">Mốc 100% bên lành</th>
                <th className="py-2.5 px-3">Giáo án buổi tiếp theo</th>
                <th className="py-2.5 pl-3 text-right no-print">Tập ngay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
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
                const planEntry = todayPlan.find((p) => p.exerciseId === ex.id);

                return (
                  <tr key={ex.id} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-3">
                      <div className="font-extrabold text-slate-900">
                        {ex.code} — {ex.nameVi}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {ex.category === 'upper' ? 'Chi trên (Ngồi)' : 'Chi dưới & Thăng bằng'}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full font-extrabold bg-sky-100 text-sky-800">
                        {cfg.nameVi}
                      </span>
                      {st.currentLevel < 4 && (
                        <div className="text-[11px] text-slate-500 mt-1">
                          Chuỗi đạt thăng cấp: <strong>{st.consecutivePassSessions}/2</strong>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 font-semibold text-slate-800">
                      ≥ {targetDeg}° • AI ≥ {cfg.minTechScorePct}%
                      {st.romEaseDeg > 0 && (
                        <div className="text-[11px] text-amber-700 font-bold">
                          (Đang nới lỏng -{st.romEaseDeg}°)
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <span className="font-bold text-slate-900">{baseline}°</span>{' '}
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        {profile.baselineSource[ex.id] === 'webcam_healthy'
                          ? 'Đã đo bên lành'
                          : 'Chuẩn AAOS'}
                      </span>
                    </td>
                    <td className="py-3 px-3 max-w-xs">
                      {planEntry ? (
                        <div>
                          <span
                            className={`inline-block text-[10px] font-extrabold px-2 py-0.5 rounded-full mb-1 ${
                              planEntry.reason === 'remedial'
                                ? 'bg-rose-100 text-rose-800'
                                : planEntry.reason === 'supplementary'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {planEntry.reasonBadgeVi} ({planEntry.totalTargetReps} rep)
                          </span>
                          <div className="text-[11px] text-slate-600 line-clamp-2">
                            {st.lastPrescriptionNoteVi ?? planEntry.reasonDetailVi}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">
                          Nghỉ luân phiên (giới hạn an toàn 5 bài/buổi)
                        </span>
                      )}
                    </td>
                    <td className="py-3 pl-3 text-right no-print">
                      <button
                        type="button"
                        onClick={() => onJumpToExercise(ex.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold cursor-pointer"
                      >
                        <Play className="w-3 h-3" aria-hidden="true" />
                        Tập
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
        <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-4">
            <ClipboardList className="w-5 h-5 text-slate-700" aria-hidden="true" />
            <h3 className="text-base font-extrabold text-slate-900">
              Nhật Ký Các Buổi Tập Thực Tế ({filteredSessions.length} buổi)
            </h3>
          </div>

          <div className="space-y-3">
            {[...filteredSessions].reverse().map((s) => {
              const ex = EXERCISE_SPECS[s.exerciseId];
              return (
                <article
                  key={s.sessionUuid}
                  className="rounded-xl border border-slate-200 p-4 hover:border-slate-300 transition-colors"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-slate-900 text-sm">
                          {ex.code} — {ex.nameVi}
                        </span>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                          {s.isWeeklyAssessment
                            ? 'Đánh giá tuần chuẩn hóa'
                            : `Cấp ${s.levelBefore}${
                                s.levelAfter !== s.levelBefore ? ` → Cấp ${s.levelAfter}` : ''
                              }`}
                        </span>
                        {s.levelTransition === 'up' && (
                          <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                            ↑ Thăng cấp
                          </span>
                        )}
                        {s.levelTransition === 'down' && (
                          <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            ↓ Hạ cấp bảo vệ
                          </span>
                        )}
                        {s.fiveTimesStsSec !== undefined && (
                          <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                            5xSTS: {s.fiveTimesStsSec}s
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1">
                        {formatShortDate(s.completedAtISO)} • Bên{' '}
                        {s.side === 'right' ? 'Phải' : 'Trái'} • Đau {s.painScore}/10 • Mệt{' '}
                        {s.fatigueScore}/10
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right text-xs">
                        <div className="font-extrabold text-slate-900">
                          Đạt {s.passedReps}/{s.totalReps} rep ({Math.round(s.passRate * 100)}%)
                        </div>
                        <div className="text-[11px] text-slate-600">
                          Góc TB <strong>{s.avgPeakAngleDeg}°</strong> (LSI{' '}
                          <strong>{s.avgLsiPct}%</strong>) • AI{' '}
                          <strong className="text-indigo-700">{s.avgTechScorePct}%</strong> • MSE{' '}
                          <span className="font-mono">{s.avgMse.toFixed(4)}</span>
                        </div>
                      </div>

                      {s.id !== undefined && (
                        <button
                          type="button"
                          aria-label={`Xóa buổi tập ${ex.code} lúc ${formatShortDate(s.completedAtISO)}`}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Xóa buổi tập ${ex.code} (${formatShortDate(s.completedAtISO)}) khỏi nhật ký thực tế?`
                              )
                            ) {
                              void onDeleteSession(s.id!);
                            }
                          }}
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer no-print"
                          title="Xóa buổi tập này"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="mt-2.5 text-xs text-slate-700 bg-slate-50 rounded-lg px-3 py-2 border border-slate-100">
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
