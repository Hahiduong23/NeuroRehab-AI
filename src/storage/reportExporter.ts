/**
 * Clinical Report Exporter (JSON Backup/Restore + PDF Clinical Progress Report for Physiotherapists).
 * Note: Uses ASCII-safe Vietnamese transliteration fallback inside jsPDF standard fonts
 * so downloaded PDFs render cleanly on every OS without font corruption.
 */

import { jsPDF } from 'jspdf';
import { CLINICAL_EXERCISES } from '../clinical/exercises';
import { analyzeLongitudinalTrend } from '../clinical/recoveryScorer';
import type { ExerciseId, PatientProfile, SessionRecord } from '../types/rehab';

function removeVietnameseTones(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/°/g, ' deg')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/→/g, '->')
    .replace(/–|—/g, '-');
}

export function exportProfileJson(patient: PatientProfile, sessions: SessionRecord[]): void {
  const payload = {
    schemaVersion: '1.0',
    exportedAtISO: new Date().toISOString(),
    patient,
    sessions,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `NeuroRehab_HoSo_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportClinicalPdfReport(
  patient: PatientProfile,
  sessions: SessionRecord[],
  focusExerciseId: ExerciseId
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  let y = 16;

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('BAO CAO TIEN TRIEN PHUC HOI CHUC NANG SAU DOT QUY', 14, 13);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(56, 189, 248);
  doc.text(
    `NeuroRehab AI (Client-Side 3D Kinematics)  |  Ngay xuat: ${new Date().toLocaleDateString('vi-VN')}`,
    14,
    21
  );

  // Patient Info Box
  y = 35;
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(14, y, pageW - 28, 25, 3, 3, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Benh nhan: ${removeVietnameseTones(patient.fullName)}`, 18, y + 7);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `Tuoi: ${patient.age}  |  Gioi tinh: ${removeVietnameseTones(patient.gender)}  |  Ben yeu/liet: ${
      patient.affectedSide === 'right' ? 'BEN PHAI (Right Hemiparesis)' : 'BEN TRAI (Left Hemiparesis)'
    }`,
    18,
    y + 14
  );
  doc.text(
    `Ngay khoi phat: ${patient.strokeOnsetDate}  |  Tong so buoi tap da luu: ${sessions.length}`,
    18,
    y + 20.5
  );

  // Focus Exercise Longitudinal Analysis
  y = 67;
  const ex = CLINICAL_EXERCISES[focusExerciseId];
  const exSessions = sessions
    .filter((s) => s.exerciseId === focusExerciseId)
    .sort((a, b) => a.dateISO.localeCompare(b.dateISO));
  const trend = analyzeLongitudinalTrend(sessions, focusExerciseId);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(2, 132, 199);
  doc.text(
    `1. TONG HOP BAI TAP: ${ex.code} - ${removeVietnameseTones(ex.nameVi)}`,
    14,
    y
  );
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.setTextColor(71, 85, 105);
  doc.text(`Tham chieu y khoa: ${removeVietnameseTones(ex.clinicalRef)}`, 14, y);
  y += 7;

  // Clinical Insight Box
  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(16, 185, 129);
  doc.roundedRect(14, y, pageW - 28, 22, 2.5, 2.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(6, 95, 70);
  doc.text(`Trang thai tien trien: ${removeVietnameseTones(trend.badgeVi)}`, 18, y + 6.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  const summaryLines = doc.splitTextToSize(removeVietnameseTones(trend.summaryVi), pageW - 36);
  doc.text(summaryLines, 18, y + 12.5);
  const recLines = doc.splitTextToSize(
    `Khuyen nghi: ${removeVietnameseTones(trend.recommendationVi)}`,
    pageW - 36
  );
  doc.text(recLines, 18, y + 18);

  y += 30;

  // Baseline vs Latest Comparison Table
  if (exSessions.length > 0) {
    const first = exSessions[0];
    const last = exSessions[exSessions.length - 1];

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text('2. SO SANH MOC NEN (BASELINE) VA BUOI GAN NHAT (5 TRU COT DONG HOC)', 14, y);
    y += 5;

    const rows = [
      ['Chi so Lam sang', 'Buoi dau (Baseline)', 'Buoi gan nhat', 'Muc thay doi'],
      [
        'Bien do thuc khong bu tru (True AROM)',
        `${first.trueUncompensatedAromDeg} deg`,
        `${last.trueUncompensatedAromDeg} deg`,
        `${trend.aromGainDeg >= 0 ? '+' : ''}${trend.aromGainDeg} deg`,
      ],
      [
        'Chi so Doi xung Ben Liet / Ben Lanh (LSI)',
        `${first.lsiPct}%`,
        `${last.lsiPct}%`,
        `${(last.lsiPct - first.lsiPct >= 0 ? '+' : '')}${(last.lsiPct - first.lsiPct).toFixed(1)}%`,
      ],
      [
        'Goc nghieng than bu tru trung binh',
        `${first.avgTrunkTiltDeg} deg`,
        `${last.avgTrunkTiltDeg} deg`,
        `${(last.avgTrunkTiltDeg - first.avgTrunkTiltDeg).toFixed(1)} deg`,
      ],
      [
        'Do muot than kinh-co (SPARC)',
        `${first.avgSparc}`,
        `${last.avgSparc}`,
        `${(last.avgSparc - first.avgSparc >= 0 ? '+' : '')}${(last.avgSparc - first.avgSparc).toFixed(2)}`,
      ],
      [
        'Diem Phuc hoi Tong hop (CRS 0-100)',
        `${first.pillars.crsScore}/100`,
        `${last.pillars.crsScore}/100`,
        `${last.pillars.crsScore - first.pillars.crsScore >= 0 ? '+' : ''}${last.pillars.crsScore - first.pillars.crsScore} pts`,
      ],
      [
        'Muc quy chieu Fugl-Meyer (0 - 1 - 2)',
        `Muc ${first.pillars.fmaGrade}`,
        `Muc ${last.pillars.fmaGrade}`,
        last.pillars.fmaGrade > first.pillars.fmaGrade ? 'Thang hang!' : 'Duy tri',
      ],
    ];

    if (focusExerciseId === 'LE-02') {
      rows.push([
        'Thoi gian nghiem phap 5xSTS (Chuan <= 12s)',
        `${first.fiveRepDurationSec}s`,
        `${last.fiveRepDurationSec}s`,
        `${(last.fiveRepDurationSec - first.fiveRepDurationSec).toFixed(1)}s`,
      ]);
    }

    const colX = [14, 96, 132, 166];
    rows.forEach((row, rIdx) => {
      if (rIdx === 0) {
        doc.setFillColor(15, 23, 42);
        doc.rect(14, y, pageW - 28, 7.5, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'bold');
      } else {
        doc.setFillColor(rIdx % 2 === 0 ? 248 : 255, rIdx % 2 === 0 ? 250 : 255, rIdx % 2 === 0 ? 252 : 255);
        doc.rect(14, y, pageW - 28, 7, 'F');
        doc.setTextColor(30, 41, 59);
        doc.setFont('helvetica', 'normal');
      }
      doc.setFontSize(8.8);
      row.forEach((cell, cIdx) => {
        doc.text(cell, colX[cIdx] + 2, y + 5);
      });
      y += rIdx === 0 ? 7.5 : 7;
    });

    // Recent Sessions Log
    y += 10;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text('3. LICHSU 10 BUOI TAP GAN NHAT', 14, y);
    y += 5;

    const recent = exSessions.slice(-10).reverse();
    const logHeaders = ['Ngay', 'Tuan', 'AROM Thuc', 'LSI %', 'Nghieng lung', 'SPARC', 'CRS', 'FMA'];
    const lx = [14, 42, 58, 84, 104, 132, 154, 174];
    doc.setFillColor(2, 132, 199);
    doc.rect(14, y, pageW - 28, 7, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(8.5);
    logHeaders.forEach((h, i) => doc.text(h, lx[i] + 1.5, y + 4.8));
    y += 7;

    doc.setFont('helvetica', 'normal');
    recent.forEach((s, idx) => {
      if (y > 270) {
        doc.addPage();
        y = 18;
      }
      doc.setFillColor(idx % 2 === 0 ? 248 : 255, idx % 2 === 0 ? 250 : 255, idx % 2 === 0 ? 252 : 255);
      doc.rect(14, y, pageW - 28, 6.5, 'F');
      doc.setTextColor(30, 41, 59);
      const vals = [
        s.dateISO.slice(0, 10),
        `T${s.weekNumber}`,
        `${s.trueUncompensatedAromDeg} deg`,
        `${s.lsiPct}%`,
        `${s.avgTrunkTiltDeg} deg`,
        `${s.avgSparc}`,
        `${s.pillars.crsScore}`,
        `M${s.pillars.fmaGrade}`,
      ];
      vals.forEach((v, i) => doc.text(v, lx[i] + 1.5, y + 4.5));
      y += 6.5;
    });
  }

  // Disclaimer Footer
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Luu y y khoa: Bao cao duoc tao tu he thong phan tich dong hoc 3D ho tro tap luyen tai nha, dung de tham khao cung Bac si / Ky thuat vien VLTL.',
    14,
    287
  );

  doc.save(`BaoCao_PHCN_${focusExerciseId}_${new Date().toISOString().slice(0, 10)}.pdf`);
}
