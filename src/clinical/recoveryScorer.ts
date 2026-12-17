/**
 * 5-Pillar Longitudinal Clinical Recovery Scoring Engine:
 * - Pillar 1 (30%): True Uncompensated AROM & Limb Symmetry Index (LSI %)
 * - Pillar 2 (25%): Compensation-Free Purity Score
 * - Pillar 3 (20%): Movement Smoothness (SPARC + Velocity Peaks)
 * - Pillar 4 (15%): Functional Speed (5xSTS vs 12.0s cutoff) & Hold Stability
 * - Pillar 5 (10%): Endurance & Fatigue Resistance (last-3 / first-3 reps)
 *
 * Outputs:
 * - Composite Clinical Recovery Score (CRS: 0..100)
 * - Simulated Fugl-Meyer Motor Grade (0, 1, 2)
 * - Longitudinal Trend Analysis (EWMA, MCID detection, False Progress detection, Adaptive Target)
 */

import type {
  AffectedSide,
  ExerciseId,
  FivePillarBreakdown,
  FmaGrade,
  LongitudinalInsight,
  RepMetric,
  SessionRecord,
} from '../types/rehab';
import { CLINICAL_EXERCISES } from './exercises';

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function top3Median(values: number[]): number {
  if (values.length === 0) return 0;
  const sortedDesc = [...values].sort((a, b) => b - a);
  return median(sortedDesc.slice(0, Math.min(3, sortedDesc.length)));
}

/**
 * Computes the 5-Pillar Clinical Recovery Score (CRS 0-100) and Fugl-Meyer Grade (0-1-2)
 * for a completed session.
 */
export function scoreSession(params: {
  patientId: string;
  exerciseId: ExerciseId;
  side: AffectedSide;
  weekNumber: number;
  unaffectedBenchmarkDeg: number;
  adaptiveTargetDeg: number;
  repMetrics: RepMetric[];
  fiveRepDurationSec: number;
  dateISO?: string;
  isSimulated?: boolean;
}): SessionRecord {
  const ex = CLINICAL_EXERCISES[params.exerciseId];
  const reps = params.repMetrics;
  const totalReps = reps.length;
  const cleanReps = reps.filter((r) => r.status === 'good').length;

  const rawPeakAngleDeg = Number(top3Median(reps.map((r) => r.rawPeakAngle)).toFixed(1));
  const trueUncompensatedAromDeg = Number(
    top3Median(reps.map((r) => r.uncompensatedPeakAngle)).toFixed(1)
  );

  // Pillar 1 (30%): Limb Symmetry Index (LSI %) against patient's own unaffected benchmark
  const denom = Math.max(15, params.unaffectedBenchmarkDeg || ex.aaosNormalDeg);
  const lsiPct = Number(Math.min(100, (trueUncompensatedAromDeg / denom) * 100).toFixed(1));
  const lsiScore = Math.round(lsiPct);

  // Pillar 2 (25%): Compensation-Free Purity
  const avgCompScore =
    totalReps > 0
      ? Math.round(reps.reduce((s, r) => s + r.compensationScore, 0) / totalReps)
      : 0;
  const avgTrunkTiltDeg =
    totalReps > 0
      ? Number((reps.reduce((s, r) => s + r.maxTrunkTiltDeg, 0) / totalReps).toFixed(1))
      : 0;
  const avgShoulderHikePct =
    totalReps > 0
      ? Number((reps.reduce((s, r) => s + r.maxShoulderHikePct, 0) / totalReps).toFixed(1))
      : 0;

  // Pillar 3 (20%): Movement Smoothness (SPARC + Velocity Peaks)
  const smoothnessScore =
    totalReps > 0
      ? Math.round(reps.reduce((s, r) => s + r.smoothnessScore, 0) / totalReps)
      : 0;
  const avgSparc =
    totalReps > 0
      ? Number((reps.reduce((s, r) => s + r.sparcSmoothness, 0) / totalReps).toFixed(2))
      : -2.0;
  const avgVelocityPeaks =
    totalReps > 0
      ? Number((reps.reduce((s, r) => s + r.velocityPeaks, 0) / totalReps).toFixed(1))
      : 1.0;

  // Pillar 4 (15%): Functional Speed (5xSTS cutoff 12.0s) & Isometric Hold Stability
  const avgHoldStabilityStdDeg =
    totalReps > 0
      ? Number((reps.reduce((s, r) => s + r.holdStabilityStdDeg, 0) / totalReps).toFixed(2))
      : 0;

  let speedHoldScore = 80;
  if (ex.id === 'LE-02' && params.fiveRepDurationSec > 0) {
    // 5xSTS: <= 12.0s = 95-100 pts, 18.0s = 50 pts, >= 24.0s = 20 pts
    const excessSec = Math.max(0, params.fiveRepDurationSec - 11.5);
    speedHoldScore = Math.round(Math.max(15, Math.min(100, 100 - excessSec * 6.5)));
  } else {
    // Isometric hold stability: std <= 1.2° -> 100 pts; std >= 6.0° -> 35 pts
    speedHoldScore = Math.round(
      Math.max(25, Math.min(100, 100 - Math.max(0, avgHoldStabilityStdDeg - 1.2) * 14))
    );
  }

  // Pillar 5 (10%): Endurance & Fatigue Resistance
  let fatigueRatioPct = 100;
  if (totalReps >= 4) {
    const k = Math.min(3, Math.floor(totalReps / 2));
    const firstAvg =
      reps.slice(0, k).reduce((s, r) => s + r.uncompensatedPeakAngle, 0) / k;
    const lastAvg =
      reps.slice(totalReps - k).reduce((s, r) => s + r.uncompensatedPeakAngle, 0) / k;
    if (firstAvg > 1) {
      fatigueRatioPct = Number(Math.min(105, (lastAvg / firstAvg) * 100).toFixed(1));
    }
  }
  const completionRatio = Math.min(1, totalReps / Math.max(1, ex.targetReps));
  const enduranceScore = Math.round(
    Math.min(100, Math.min(100, fatigueRatioPct) * 0.65 + completionRatio * 100 * 0.35)
  );

  // Composite Clinical Recovery Score (CRS: 0..100)
  const crsScore = Math.round(
    0.30 * lsiScore +
      0.25 * avgCompScore +
      0.20 * smoothnessScore +
      0.15 * speedHoldScore +
      0.10 * enduranceScore
  );

  // Fugl-Meyer Equivalent Grade (0 - 1 - 2)
  let fmaGrade: FmaGrade = 0;
  if (lsiPct < 25 || totalReps === 0) {
    fmaGrade = 0;
  } else if (lsiPct >= 85 && avgCompScore >= 85 && smoothnessScore >= 72) {
    fmaGrade = 2;
  } else {
    fmaGrade = 1;
  }

  const pillars: FivePillarBreakdown = {
    lsiScore,
    compensationScore: avgCompScore,
    smoothnessScore,
    speedHoldScore,
    enduranceScore,
    crsScore,
    fmaGrade,
  };

  return {
    patientId: params.patientId,
    dateISO: params.dateISO ?? new Date().toISOString(),
    weekNumber: params.weekNumber,
    exerciseId: params.exerciseId,
    side: params.side,
    totalReps,
    cleanReps,
    rawPeakAngleDeg,
    trueUncompensatedAromDeg,
    unaffectedBenchmarkDeg: Number(denom.toFixed(1)),
    adaptiveTargetDeg: Number(params.adaptiveTargetDeg.toFixed(1)),
    lsiPct,
    avgTrunkTiltDeg,
    avgShoulderHikePct,
    avgSparc,
    avgVelocityPeaks,
    avgHoldStabilityStdDeg,
    fiveRepDurationSec: params.fiveRepDurationSec,
    fatigueRatioPct,
    pillars,
    repMetrics: reps,
    isSimulated: params.isSimulated,
  };
}

/**
 * Evaluates longitudinal recovery across a chronological list of sessions for one exercise.
 * Uses EWMA smoothing, MCID clinical milestones, False Progress (Compensation) detection,
 * Plateau detection, and Progressive Overload Adaptive Target calculation.
 */
export function analyzeLongitudinalTrend(
  sessions: SessionRecord[],
  exerciseId: ExerciseId
): LongitudinalInsight {
  const ex = CLINICAL_EXERCISES[exerciseId];
  const ordered = [...sessions]
    .filter((s) => s.exerciseId === exerciseId)
    .sort((a, b) => a.dateISO.localeCompare(b.dateISO));

  if (ordered.length === 0) {
    return {
      status: 'baseline',
      badgeVi: 'Chưa có buổi tập',
      summaryVi: 'Hãy hoàn thành buổi đo đầu tiên (Baseline) để hệ thống thiết lập lộ trình cá nhân hóa.',
      recommendationVi: 'Thực hiện bước Hiệu chuẩn Bên Lành trước – Bên Liệt sau.',
      aromGainDeg: 0,
      crsGain: 0,
      ewmaCrs: 0,
      nextRecommendedTargetDeg: Math.round(ex.aaosNormalDeg * 0.55),
    };
  }

  const baseline = ordered[0];
  const latest = ordered[ordered.length - 1];

  // Exponentially Weighted Moving Average (EWMA, alpha = 0.45) to filter good-day/bad-day noise
  let ewmaCrs = baseline.pillars.crsScore;
  for (let i = 1; i < ordered.length; i++) {
    ewmaCrs = 0.45 * ordered[i].pillars.crsScore + 0.55 * ewmaCrs;
  }
  ewmaCrs = Number(ewmaCrs.toFixed(1));

  const aromGainDeg = Number(
    (latest.trueUncompensatedAromDeg - baseline.trueUncompensatedAromDeg).toFixed(1)
  );
  const crsGain = Number((ewmaCrs - baseline.pillars.crsScore).toFixed(1));
  const stsTimeDeltaSec =
    ex.id === 'LE-02' && baseline.fiveRepDurationSec > 0 && latest.fiveRepDurationSec > 0
      ? Number((baseline.fiveRepDurationSec - latest.fiveRepDurationSec).toFixed(1))
      : undefined;

  // Next Adaptive Target: if last 2 sessions achieved >= 80% clean reps, advance +5° safely
  const lastTwo = ordered.slice(-2);
  const readyToProgress =
    lastTwo.length >= 2 &&
    lastTwo.every((s) => s.totalReps > 0 && s.cleanReps / s.totalReps >= 0.8 && s.pillars.compensationScore >= 82);

  const ceiling = Math.min(ex.aaosNormalDeg, latest.unaffectedBenchmarkDeg);
  const nextRecommendedTargetDeg = Math.round(
    Math.min(
      ceiling,
      readyToProgress
        ? Math.max(latest.adaptiveTargetDeg, latest.trueUncompensatedAromDeg) + 5
        : Math.max(latest.trueUncompensatedAromDeg + 4, latest.adaptiveTargetDeg)
    )
  );

  if (ordered.length === 1) {
    return {
      status: 'baseline',
      badgeVi: 'Đã thiết lập Mốc nền (Baseline)',
      summaryVi: `Biên độ thực ban đầu đạt ${baseline.trueUncompensatedAromDeg}° (Đối xứng LSI ${baseline.lsiPct}% • Điểm CRS ${baseline.pillars.crsScore}/100).`,
      recommendationVi: `Buổi kế tiếp hệ thống đặt mục tiêu thích ứng là ${nextRecommendedTargetDeg}° (+5° an toàn).`,
      aromGainDeg: 0,
      crsGain: 0,
      ewmaCrs,
      stsTimeDeltaSec,
      nextRecommendedTargetDeg,
    };
  }

  // 1. False Progress / Compensation Alert: raw angle jumped > 10° above true angle & compensation score dropped sharply
  const prev = ordered[ordered.length - 2];
  const rawVsTrueGap = latest.rawPeakAngleDeg - latest.trueUncompensatedAromDeg;
  if (rawVsTrueGap >= 12 && latest.pillars.compensationScore < 72) {
    return {
      status: 'false_progress',
      badgeVi: 'Cảnh báo Bù trừ (Tiến bộ giả)',
      summaryVi: `Góc thô đạt ${latest.rawPeakAngleDeg}° nhưng nghiêng thân bù trừ ${latest.avgTrunkTiltDeg}° — Biên độ thực chỉ là ${latest.trueUncompensatedAromDeg}°.`,
      recommendationVi: `Hạ mục tiêu tạm thời về ${Math.round(latest.trueUncompensatedAromDeg + 2)}° để sửa thẳng trục lưng trước khi tăng biên độ.`,
      aromGainDeg,
      crsGain,
      ewmaCrs,
      stsTimeDeltaSec,
      nextRecommendedTargetDeg: Math.round(latest.trueUncompensatedAromDeg + 2),
    };
  }

  // 2. Clinical MCID Milestone Achieved
  const hitStsMcid =
    ex.id === 'LE-02' && stsTimeDeltaSec !== undefined && stsTimeDeltaSec >= (ex.mcidImprovementSec ?? 3.0);
  const hitAromMcid =
    aromGainDeg >= (ex.mcidImprovementDeg ?? 15) && latest.pillars.compensationScore >= 80;
  const upgradedFma = latest.pillars.fmaGrade > baseline.pillars.fmaGrade;

  if (hitStsMcid || hitAromMcid || upgradedFma) {
    const milestoneDetail = hitStsMcid
      ? `Thời gian 5xSTS giảm ${stsTimeDeltaSec}s (vượt ngưỡng cải thiện lâm sàng MCID ≥ 3.0s).`
      : `Biên độ thực không bù trừ tăng +${aromGainDeg}° và điểm phục hồi CRS đạt ${latest.pillars.crsScore}/100 (FMA Mức ${latest.pillars.fmaGrade}).`;
    return {
      status: 'mcid_achieved',
      badgeVi: 'Đạt Cột Mốc Lâm Sàng (MCID)',
      summaryVi: milestoneDetail,
      recommendationVi: readyToProgress
        ? `Người bệnh đã sẵn sàng nâng ngưỡng mục tiêu lên ${nextRecommendedTargetDeg}° ở buổi tiếp theo.`
        : `Duy trì mục tiêu ${nextRecommendedTargetDeg}° và xuất báo cáo PDF gửi bác sĩ VLTL đánh giá.`,
      aromGainDeg,
      crsGain,
      ewmaCrs,
      stsTimeDeltaSec,
      nextRecommendedTargetDeg,
    };
  }

  // 3. Plateau Detection (>= 4 recent sessions with < 2 CRS gain)
  if (ordered.length >= 4) {
    const recent4 = ordered.slice(-4);
    const spanGain = recent4[3].pillars.crsScore - recent4[0].pillars.crsScore;
    if (spanGain < 2 && latest.pillars.crsScore < 88) {
      return {
        status: 'plateau',
        badgeVi: 'Xu hướng Chững lại (Plateau)',
        summaryVi: `Điểm phục hồi CRS đi ngang trong 4 buổi gần nhất (biến thiên ${spanGain >= 0 ? '+' : ''}${spanGain} điểm).`,
        recommendationVi: 'Nên nghỉ hồi phục 1–2 ngày, kiểm tra mức độ co cứng cơ và tham vấn Kỹ thuật viên VLTL điều chỉnh bài tập.',
        aromGainDeg,
        crsGain,
        ewmaCrs,
        stsTimeDeltaSec,
        nextRecommendedTargetDeg: Math.round(latest.adaptiveTargetDeg),
      };
    }
  }

  // 4. Positive Ongoing Recovery
  const recentDelta = latest.pillars.crsScore - prev.pillars.crsScore;
  return {
    status: 'recovering',
    badgeVi: 'Đang Phục Hồi Tích Cực',
    summaryVi: `Biên độ thực tăng ${aromGainDeg >= 0 ? '+' : ''}${aromGainDeg}° so với Tuần 1; Điểm CRS trung bình trượt đạt ${ewmaCrs}/100 (${recentDelta >= 0 ? '+' : ''}${recentDelta} so với buổi trước).`,
    recommendationVi: readyToProgress
      ? `Hai buổi gần nhất đều đạt chuẩn >80% — Đề xuất tăng mục tiêu thích ứng lên ${nextRecommendedTargetDeg}°.`
      : `Tiếp tục giữ mục tiêu ${nextRecommendedTargetDeg}° và tập trung giảm nghiêng thân xuống dưới ${ex.thresholds.maxTrunkTiltDeg}°.`,
    aromGainDeg,
    crsGain,
    ewmaCrs,
    stsTimeDeltaSec,
    nextRecommendedTargetDeg,
  };
}
