/**
 * Longitudinal Post-Stroke Recovery Analytics Dashboard.
 * Visualizes multi-session progress across 5 Clinical Kinematic Pillars,
 * detects MCID milestones and False Progress (Compensation), and exports
 * clinical PDF reports & JSON backups.
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Database,
  Download,
  FileText,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CLINICAL_EXERCISES, EXERCISE_LIST } from '../clinical/exercises';
import { analyzeLongitudinalTrend } from '../clinical/recoveryScorer';
import {
  clearAllPatientSessions,
  savePatientProfile,
  saveSessionRecord,
  seedDemoEightWeekData,
} from '../storage/db';
import { exportClinicalPdfReport, exportProfileJson } from '../storage/reportExporter';
import type { ExerciseId, PatientProfile, SessionRecord } from '../types/rehab';

interface RecoveryDashboardProps {
  patient: PatientProfile;
  sessions: SessionRecord[];
  initialExerciseId: ExerciseId;
  onDataChanged: () => Promise<void>;
}

export const RecoveryDashboard: React.FC<RecoveryDashboardProps> = ({
  patient,
  sessions,
  initialExerciseId,
  onDataChanged,
}) => {
  const [selectedExId, setSelectedExId] = useState<ExerciseId>(initialExerciseId);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);

  const ex = CLINICAL_EXERCISES[selectedExId];

  const exSessions = useMemo(
    () =>
      sessions
        .filter((s) => s.exerciseId === selectedExId)
        .sort((a, b) => a.dateISO.localeCompare(b.dateISO)),
    [sessions, selectedExId]
  );

  const stsSessions = useMemo(
    () =>
      sessions
        .filter((s) => s.exerciseId === 'LE-02')
        .sort((a, b) => a.dateISO.localeCompare(b.dateISO)),
    [sessions]
  );

  const trend = useMemo(
    () => analyzeLongitudinalTrend(sessions, selectedExId),
    [sessions, selectedExId]
  );

  const latest = exSessions[exSessions.length - 1];
  const baseline = exSessions[0];

  const chartData = useMemo(
    () =>
      exSessions.map((s, i) => ({
        label: `B${i + 1} (T${s.weekNumber})`,
        date: s.dateISO.slice(0, 10),
        aromTrue: s.trueUncompensatedAromDeg,
        aromRaw: s.rawPeakAngleDeg,
        target: s.adaptiveTargetDeg,
        trunkTilt: s.avgTrunkTiltDeg,
        crs: s.pillars.crsScore,
        lsi: s.lsiPct,
        sparc: s.avgSparc,
      })),
    [exSessions]
  );

  const stsChartData = useMemo(
    () =>
      stsSessions.map((s, i) => ({
        label: `Tuần ${s.weekNumber || i + 1}`,
        timeSec: s.fiveRepDurationSec,
        crs: s.pillars.crsScore,
      })),
    [stsSessions]
  );

  const pillarBarData = useMemo(() => {
    if (!latest) return [];
    return [
      { name: 'Đối xứng LSI\n(30%)', score: latest.pillars.lsiScore },
      { name: 'Không bù trừ\n(25%)', score: latest.pillars.compensationScore },
      { name: 'Độ mượt SPARC\n(20%)', score: latest.pillars.smoothnessScore },
      { name: 'Tốc độ / Giữ\n(15%)', score: latest.pillars.speedHoldScore },
      { name: 'Sức bền\n(10%)', score: latest.pillars.enduranceScore },
    ];
  }, [latest]);

  const handleSeedDemo = async () => {
    setBusy(true);
    await seedDemoEightWeekData(patient.id);
    await onDataChanged();
    setSelectedExId('UE-01');
    setStatusMsg(
      'Đã nạp dữ liệu mô phỏng 8 tuần (24 buổi Gập vai UE-01, 8 tuần nghiệm pháp 5xSTS LE-02 và 6 buổi Dang vai UE-02)!'
    );
    setBusy(false);
  };

  const handleClear = async () => {
    if (!window.confirm('Xóa toàn bộ lịch sử các buổi tập đã lưu trên trình duyệt này?')) return;
    setBusy(true);
    await clearAllPatientSessions(patient.id);
    await onDataChanged();
    setStatusMsg('Đã xóa sạch dữ liệu buổi tập cục bộ.');
    setBusy(false);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { patient?: PatientProfile; sessions?: SessionRecord[] };
      if (parsed.patient) {
        await savePatientProfile({ ...parsed.patient, id: patient.id });
      }
      if (Array.isArray(parsed.sessions)) {
        await clearAllPatientSessions(patient.id);
        for (const s of parsed.sessions) {
          const { id: _ignore, ...rest } = s;
          await saveSessionRecord({ ...rest, patientId: patient.id });
        }
      }
      await onDataChanged();
      setStatusMsg(`Đã nhập thành công hồ sơ từ file ${file.name}!`);
    } catch {
      setStatusMsg('File JSON không hợp lệ. Vui lòng chọn đúng file sao lưu của NeuroRehab AI.');
    }
  };

  const trendBannerStyle =
    trend.status === 'mcid_achieved'
      ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
      : trend.status === 'false_progress'
        ? 'bg-rose-50 border-rose-400 text-rose-950'
        : trend.status === 'plateau'
          ? 'bg-amber-50 border-amber-400 text-amber-950'
          : 'bg-sky-50 border-sky-300 text-sky-950';

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="dash-ex-select" className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Phân tích bài tập:
          </label>
          <select
            id="dash-ex-select"
            value={selectedExId}
            onChange={(e) => setSelectedExId(e.target.value as ExerciseId)}
            className="rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-bold text-slate-900"
          >
            {EXERCISE_LIST.map((item) => {
              const count = sessions.filter((s) => s.exerciseId === item.id).length;
              return (
                <option key={item.id} value={item.id}>
                  {item.code} — {item.nameVi} ({count} buổi)
                </option>
              );
            })}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSeedDemo()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 shadow-sm cursor-pointer"
          >
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            Nạp dữ liệu Demo 8 Tuần
          </button>

          <button
            type="button"
            disabled={exSessions.length === 0}
            onClick={() => exportClinicalPdfReport(patient, sessions, selectedExId)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold shadow-sm ${
              exSessions.length === 0
                ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                : 'bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer'
            }`}
          >
            <FileText className="w-4 h-4" aria-hidden="true" />
            Xuất Báo cáo PDF Bác sĩ
          </button>

          <button
            type="button"
            onClick={() => exportProfileJson(patient, sessions)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Sao lưu JSON
          </button>

          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer">
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Nhập JSON
            <input type="file" accept="application/json" onChange={handleImportJson} className="hidden" />
          </label>

          {sessions.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClear()}
              aria-label="Xóa dữ liệu buổi tập"
              className="p-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
              title="Xóa dữ liệu cục bộ"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {statusMsg && (
        <div
          role="status"
          aria-live="polite"
          className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-sm font-medium"
        >
          {statusMsg}
        </div>
      )}

      {/* Longitudinal Clinical Milestone & Trend Banner */}
      <div className={`rounded-2xl border-2 p-5 shadow-sm ${trendBannerStyle}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 rounded-xl bg-white/80 shrink-0">
              {trend.status === 'mcid_achieved' ? (
                <Award className="w-6 h-6 text-emerald-600" aria-hidden="true" />
              ) : trend.status === 'false_progress' ? (
                <AlertTriangle className="w-6 h-6 text-rose-600" aria-hidden="true" />
              ) : (
                <TrendingUp className="w-6 h-6 text-sky-600" aria-hidden="true" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/90 border border-current/20">
                  {trend.badgeVi}
                </span>
                <span className="text-xs font-semibold opacity-80">
                  {ex.code} • {ex.nameVi} ({exSessions.length} buổi)
                </span>
              </div>
              <p className="font-bold text-base mt-1.5">{trend.summaryVi}</p>
              <p className="text-sm opacity-90 mt-1">
                <strong>Đề xuất buổi tiếp theo:</strong> {trend.recommendationVi}
              </p>
            </div>
          </div>

          <div className="bg-white/90 rounded-xl px-4 py-3 border border-slate-200/80 text-center min-w-[155px]">
            <div className="text-[11px] font-bold uppercase text-slate-500">Mục tiêu kế tiếp</div>
            <div className="text-2xl font-extrabold text-sky-700 mt-0.5">
              {trend.nextRecommendedTargetDeg}°
            </div>
            <div className="text-[11px] text-slate-500">EWMA CRS: {trend.ewmaCrs}/100</div>
          </div>
        </div>
      </div>

      {exSessions.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-4">
          <Database className="w-12 h-12 text-slate-300 mx-auto" aria-hidden="true" />
          <h3 className="text-lg font-bold text-slate-800">
            Chưa có dữ liệu buổi tập nào cho bài {ex.code}
          </h3>
          <p className="text-sm text-slate-600 max-w-lg mx-auto">
            Bạn có thể vào mục <strong>Tập Luyện AI 3D</strong> để thực hiện buổi tập thực tế, hoặc
            bấm nút <strong>"Nạp dữ liệu Demo 8 Tuần"</strong> ở góc trên để xem ngay biểu đồ theo
            dõi phục hồi dọc 24 buổi cùng cột mốc lâm sàng MCID.
          </p>
          <button
            type="button"
            onClick={() => void handleSeedDemo()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 text-white font-bold text-sm hover:bg-indigo-700 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            Nạp Dữ Liệu Mô Phỏng 8 Tuần (24 Buổi)
          </button>
        </div>
      ) : (
        <>
          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="text-xs font-bold uppercase text-slate-500">
                Điểm Phục Hồi Tổng Hợp (CRS)
              </div>
              <div className="flex items-baseline gap-2 mt-2">
                <span className="text-3xl font-extrabold text-emerald-700">
                  {latest.pillars.crsScore}
                </span>
                <span className="text-sm font-semibold text-slate-400">/ 100</span>
              </div>
              <div className="text-xs text-emerald-700 font-semibold mt-1">
                {latest.pillars.crsScore - baseline.pillars.crsScore >= 0 ? '+' : ''}
                {latest.pillars.crsScore - baseline.pillars.crsScore} điểm so với Tuần 1 (
                {baseline.pillars.crsScore})
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="text-xs font-bold uppercase text-slate-500">
                Quy Chiếu Thang Fugl-Meyer
              </div>
              <div className="flex items-baseline gap-2 mt-2">
                <span className="text-3xl font-extrabold text-sky-700">
                  Mức {latest.pillars.fmaGrade}
                </span>
                <span className="text-sm font-semibold text-slate-400">/ 2</span>
              </div>
              <div className="text-xs text-slate-600 mt-1">
                {latest.pillars.fmaGrade === 2
                  ? 'Hoàn chỉnh, độc lập, không bù trừ'
                  : latest.pillars.fmaGrade === 1
                    ? 'Thực hiện một phần / còn bù trừ'
                    : 'Cần hỗ trợ tập thụ động / trợ giúp'}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="text-xs font-bold uppercase text-slate-500">
                Biên Độ Thực & Đối Xứng (LSI)
              </div>
              <div className="flex items-baseline gap-2 mt-2">
                <span className="text-3xl font-extrabold text-indigo-700">
                  {latest.trueUncompensatedAromDeg}°
                </span>
                <span className="text-sm font-bold text-indigo-500">({latest.lsiPct}%)</span>
              </div>
              <div className="text-xs text-slate-600 mt-1">
                Tăng {trend.aromGainDeg >= 0 ? '+' : ''}
                {trend.aromGainDeg}° • Mốc bên lành: {latest.unaffectedBenchmarkDeg}°
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="text-xs font-bold uppercase text-slate-500">
                Độ Mượt Thần Kinh-Cơ (SPARC)
              </div>
              <div className="flex items-baseline gap-2 mt-2">
                <span className="text-3xl font-extrabold text-violet-700">{latest.avgSparc}</span>
                <span className="text-xs font-semibold text-slate-500">
                  ({latest.avgVelocityPeaks} đỉnh tốc độ)
                </span>
              </div>
              <div className="text-xs text-slate-600 mt-1">
                Tuần 1: {baseline.avgSparc} (tiến gần -1.5 = càng mượt)
              </div>
            </div>
          </div>

          {/* 2x2 Clinical Charts Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Chart 1: True Uncompensated AROM vs Raw & Adaptive Target */}
            <figure className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <figcaption className="text-sm font-bold text-slate-900 mb-1">
                A. Biên Độ Thực Không Bù Trừ (AROM) vs. Góc Thô & Mục Tiêu Thích Ứng
              </figcaption>
              <p className="text-xs text-slate-500 mb-4">
                Đường nét đứt (Góc thô) tách khỏi đường xanh (AROM Thực) khi người bệnh rướn lưng bù trừ.
              </p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 'auto']} tick={{ fontSize: 11 }} unit="°" />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line
                      type="monotone"
                      dataKey="aromRaw"
                      name="Góc thô (có bù trừ)"
                      stroke="#94a3b8"
                      strokeDasharray="5 5"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="aromTrue"
                      name="AROM Thực (Không bù trừ)"
                      stroke="#0284c7"
                      strokeWidth={3}
                      dot={{ r: 3.5 }}
                    />
                    <Line
                      type="stepAfter"
                      dataKey="target"
                      name="Mục tiêu thích ứng (+5°)"
                      stroke="#10b981"
                      strokeWidth={2}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </figure>

            {/* Chart 2: Trunk Compensation Tilt Reduction */}
            <figure className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <figcaption className="text-sm font-bold text-slate-900 mb-1">
                B. Sự Giảm Dần Cử Động Bù Trừ Thân Mình (Trunk Tilt °)
              </figcaption>
              <p className="text-xs text-slate-500 mb-4">
                Phục hồi thực chất = Biên độ khớp tăng đồng thời độ lệch trục cột sống giảm về dưới ngưỡng sinh lý ({ex.thresholds.maxTrunkTiltDeg}°).
              </p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 24]} tick={{ fontSize: 11 }} unit="°" />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <ReferenceLine
                      y={ex.thresholds.maxTrunkTiltDeg}
                      stroke="#16a34a"
                      strokeDasharray="4 4"
                      label={{ value: `Chuẩn ≤ ${ex.thresholds.maxTrunkTiltDeg}°`, fill: '#15803d', fontSize: 11 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="trunkTilt"
                      name="Góc nghiêng cột sống (°)"
                      stroke="#e11d48"
                      strokeWidth={2.8}
                      dot={{ r: 3.5 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </figure>

            {/* Chart 3: CRS 0-100 & LSI % Trajectory */}
            <figure className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <figcaption className="text-sm font-bold text-slate-900 mb-1">
                C. Tiến Triển Điểm Phục Hồi Tổng Hợp (CRS) & Đối Xứng Hai Bên (LSI %)
              </figcaption>
              <p className="text-xs text-slate-500 mb-4">
                Vùng điểm ≥ 80 và không bù trừ tương ứng phân loại Fugl-Meyer Mức 2 (Độc lập).
              </p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <ReferenceLine y={80} stroke="#059669" strokeDasharray="4 4" />
                    <Line
                      type="monotone"
                      dataKey="crs"
                      name="Điểm Phục Hồi CRS (0-100)"
                      stroke="#059669"
                      strokeWidth={3}
                      dot={{ r: 3.5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="lsi"
                      name="Đối xứng Liệt/Lành (LSI %)"
                      stroke="#7c3aed"
                      strokeWidth={2.4}
                      dot={{ r: 3 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </figure>

            {/* Chart 4: Either 5xSTS Clinical Benchmark Chart OR Latest 5-Pillar Breakdown */}
            <figure className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              {stsChartData.length >= 2 ? (
                <>
                  <figcaption className="text-sm font-bold text-slate-900 mb-1">
                    D. Nghiệm Pháp 5 Lần Ngồi–Đứng (5xSTS — Chuẩn 12.0s & MCID -3.0s)
                  </figcaption>
                  <p className="text-xs text-slate-500 mb-4">
                    Thời gian giảm ≥ 3.0 giây so với Tuần 1 xác nhận cải thiện chức năng chi dưới có ý nghĩa lâm sàng (MCID).
                  </p>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={stsChartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis domain={[9, 21]} tick={{ fontSize: 11 }} unit="s" />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <ReferenceLine
                          y={12.0}
                          stroke="#059669"
                          strokeDasharray="4 4"
                          label={{ value: 'Chuẩn 12.0s', fill: '#047857', fontSize: 11 }}
                        />
                        <ReferenceLine
                          y={Math.max(12, stsChartData[0].timeSec - 3.0)}
                          stroke="#6366f1"
                          strokeDasharray="3 3"
                          label={{ value: 'Mốc MCID (-3.0s)', fill: '#4338ca', fontSize: 11 }}
                        />
                        <Line
                          type="monotone"
                          dataKey="timeSec"
                          name="Thời gian 5xSTS (giây)"
                          stroke="#d97706"
                          strokeWidth={3}
                          dot={{ r: 4.5 }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </>
              ) : (
                <>
                  <figcaption className="text-sm font-bold text-slate-900 mb-1">
                    D. Phân Tích 5 Trụ Cột Động Học Buổi Tập Gần Nhất
                  </figcaption>
                  <p className="text-xs text-slate-500 mb-4">
                    Điểm thành phần của từng trụ cột cấu thành Điểm Phục Hồi Tổng Hợp CRS ({latest.pillars.crsScore}/100).
                  </p>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={pillarBarData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="name" tick={{ fontSize: 10.5 }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="score" name="Điểm (0-100)" fill="#0284c7" radius={[8, 8, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </>
              )}
            </figure>
          </div>

          {/* Accessible Data Table of All Sessions for This Exercise */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 mb-3">
              Bảng Lịch Sử Các Buổi Tập Đã Lưu ({ex.code} — {ex.nameVi})
            </h3>
            <div className="overflow-x-auto max-h-72 overflow-y-auto">
              <table className="w-full text-xs text-left border-collapse">
                <caption className="sr-only">
                  Bảng tổng hợp chi tiết các buổi tập phục hồi chức năng đã lưu trữ
                </caption>
                <thead className="bg-slate-100 text-slate-700 sticky top-0">
                  <tr>
                    <th scope="col" className="py-2.5 px-3">Ngày</th>
                    <th scope="col" className="py-2.5 px-2.5">Tuần</th>
                    <th scope="col" className="py-2.5 px-2.5">AROM Thực</th>
                    <th scope="col" className="py-2.5 px-2.5">Góc Thô</th>
                    <th scope="col" className="py-2.5 px-2.5">LSI %</th>
                    <th scope="col" className="py-2.5 px-2.5">Nghiêng lưng</th>
                    <th scope="col" className="py-2.5 px-2.5">SPARC</th>
                    <th scope="col" className="py-2.5 px-2.5">Điểm CRS</th>
                    <th scope="col" className="py-2.5 px-3">Mức FMA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[...exSessions].reverse().map((s, idx) => (
                    <tr key={s.id ?? idx} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-medium text-slate-800">{s.dateISO.slice(0, 10)}</td>
                      <td className="py-2 px-2.5">Tuần {s.weekNumber}</td>
                      <td className="py-2 px-2.5 font-bold text-sky-700">{s.trueUncompensatedAromDeg}°</td>
                      <td className="py-2 px-2.5 text-slate-500">{s.rawPeakAngleDeg}°</td>
                      <td className="py-2 px-2.5 font-semibold text-indigo-700">{s.lsiPct}%</td>
                      <td
                        className={`py-2 px-2.5 font-semibold ${
                          s.avgTrunkTiltDeg > ex.thresholds.maxTrunkTiltDeg
                            ? 'text-rose-600'
                            : 'text-emerald-700'
                        }`}
                      >
                        {s.avgTrunkTiltDeg}°
                      </td>
                      <td className="py-2 px-2.5 font-mono">{s.avgSparc}</td>
                      <td className="py-2 px-2.5 font-extrabold text-emerald-700">
                        {s.pillars.crsScore}/100
                      </td>
                      <td className="py-2 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            s.pillars.fmaGrade === 2
                              ? 'bg-emerald-100 text-emerald-800'
                              : s.pillars.fmaGrade === 1
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          Mức {s.pillars.fmaGrade}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
