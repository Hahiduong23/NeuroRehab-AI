/**
 * Standardized Clinical Post-Stroke Rehabilitation Exercise Catalog.
 * Aligned with:
 * - Fugl-Meyer Assessment (FMA-UE & FMA-LE, University of Gothenburg Protocol)
 * - Five Times Sit-to-Stand Test (5xSTS, Mong et al. 2010 — 12.0s cutoff, 3.0s MCID)
 * - AAOS Active Range of Motion (AROM) Normative Reference Values
 */

import type { ExerciseDefinition, ExerciseId } from '../types/rehab';

export const CLINICAL_EXERCISES: Record<ExerciseId, ExerciseDefinition> = {
  'UE-01': {
    id: 'UE-01',
    code: 'UE-01',
    nameVi: 'Gập vai ra trước (Ngồi ghế)',
    nameEn: 'Seated Shoulder Flexion',
    category: 'upper',
    clinicalRef: 'FMA-UE Mục A.III (0°–90°) & A.IV (90°–180°) • Chuẩn AAOS: 180°',
    postureVi: 'Ngồi thẳng lưng trên ghế có tựa, hai bàn chân đặt phẳng trên sàn. Nâng thẳng cánh tay bên liệt ra phía trước, giữ khuỷu tay duỗi thẳng và không ngả người ra sau.',
    cameraSetupVi: 'Đặt camera góc nghiêng 45°–60° ngang tầm ngực, thấy trọn từ đỉnh đầu đến hông và cánh tay.',
    targetReps: 8,
    holdSeconds: 2.0,
    aaosNormalDeg: 165,
    restAngleDeg: 18,
    direction: 'increasing',
    primaryJointLabelVi: 'Góc gập vai (Hông–Vai–Khuỷu)',
    safetyNotesVi: [
      'Dừng ngay nếu cảm thấy đau nhói vùng khớp vai (nguy cơ bán trật khớp vai).',
      'Không cố rướn ngả lưng ra sau để nâng tay cao hơn biên độ an toàn.',
    ],
    thresholds: {
      maxTrunkTiltDeg: 9.0,
      maxShoulderHikePct: 7.5,
      maxElbowSynergyDeg: 32.0,
      maxPelvicDropDeg: 10.0,
      maxWeightShiftPct: 15.0,
    },
    mcidImprovementDeg: 15,
  },

  'UE-02': {
    id: 'UE-02',
    code: 'UE-02',
    nameVi: 'Dang vai ngang (Ngồi ghế)',
    nameEn: 'Seated Shoulder Abduction',
    category: 'upper',
    clinicalRef: 'FMA-UE Mục A.IV (0°–90°, khuỷu duỗi) • Chuẩn AAOS: 160°–180°',
    postureVi: 'Ngồi chính diện camera, lưng tựa thẳng. Từ từ dang thẳng cánh tay bên liệt sang ngang đạt ngang vai (90°), giữ hai vai cân bằng và không nghiêng người sang bên lành.',
    cameraSetupVi: 'Đặt camera chính diện (0°) ngang tầm vai, cách người tập khoảng 1.5–2 mét.',
    targetReps: 8,
    holdSeconds: 2.0,
    aaosNormalDeg: 155,
    restAngleDeg: 15,
    direction: 'increasing',
    primaryJointLabelVi: 'Góc dang vai ngang (Hông–Vai–Khuỷu)',
    safetyNotesVi: [
      'Giữ lòng bàn tay hướng xuống hoặc hướng ra trước, tránh nhún vai lên sát tai.',
      'Nếu xuất hiện co gấp khuỷu đồng vận, hạ thấp biên độ và tập chậm lại.',
    ],
    thresholds: {
      maxTrunkTiltDeg: 8.5,
      maxShoulderHikePct: 7.0,
      maxElbowSynergyDeg: 32.0,
      maxPelvicDropDeg: 10.0,
      maxWeightShiftPct: 15.0,
    },
    mcidImprovementDeg: 15,
  },

  'UE-03': {
    id: 'UE-03',
    code: 'UE-03',
    nameVi: 'Gập – Duỗi khuỷu tay chủ động',
    nameEn: 'Seated Elbow Flexion & Extension',
    category: 'upper',
    clinicalRef: 'FMA-UE Mục A.II & A.III • Chuẩn AAOS: Gập 140°–150° / Duỗi 0°',
    postureVi: 'Ngồi thẳng, khép nhẹ cánh tay trên sát sườn. Từ từ gập cẳng tay hướng về phía vai, giữ 2 giây rồi duỗi thẳng tối đa có kiểm soát.',
    cameraSetupVi: 'Đặt camera góc nghiêng 45° về phía bên tay đang tập để nhìn rõ vai–khuỷu–cổ tay.',
    targetReps: 10,
    holdSeconds: 1.5,
    aaosNormalDeg: 135, // Excursion from 170° straight to 35° flexed = 135°
    restAngleDeg: 165,
    direction: 'decreasing',
    primaryJointLabelVi: 'Biên độ gập khuỷu (Vai–Khuỷu–Cổ tay)',
    safetyNotesVi: [
      'Giữ khuỷu tay ổn định gần thân, không văng khuỷu ra ngang để mượn lực vai.',
      'Chú trọng pha duỗi thẳng chậm nhằm phá mẫu co cứng gấp chi trên sau đột quỵ.',
    ],
    thresholds: {
      maxTrunkTiltDeg: 9.0,
      maxShoulderHikePct: 8.0,
      maxElbowSynergyDeg: 180.0, // Not applicable for elbow flexion itself
      maxPelvicDropDeg: 10.0,
      maxWeightShiftPct: 15.0,
    },
    mcidImprovementDeg: 15,
  },

  'UE-04': {
    id: 'UE-04',
    code: 'UE-04',
    nameVi: 'Vươn tay chạm đích ảo (Điều hợp)',
    nameEn: 'Seated Forward Reach-to-Target',
    category: 'upper',
    clinicalRef: 'FMA-UE Mục D (Điều hợp & Tốc độ) • Tách bù trừ cúi thân (Levin et al.)',
    postureVi: 'Ngồi thẳng lưng tựa ghế. Vươn thẳng cánh tay bên liệt ra trước chạm vào vòng tròn mục tiêu màu xanh trên màn hình mà KHÔNG cúi gập thân mình về phía trước.',
    cameraSetupVi: 'Đặt camera góc nghiêng 45°–60° để thấy rõ độ duỗi tay và trục cột sống.',
    targetReps: 5,
    holdSeconds: 1.5,
    aaosNormalDeg: 110,
    restAngleDeg: 20,
    direction: 'increasing',
    primaryJointLabelVi: 'Góc vươn tay tới đích (Vai–Khuỷu–Thân)',
    safetyNotesVi: [
      'Bài tập chuyên biệt đánh giá độ mượt thần kinh-cơ (SPARC) và kiểm soát cúi thân bù trừ.',
      'Giữ lưng tiếp xúc nhẹ vào tựa ghế trong suốt quá trình vươn tay.',
    ],
    thresholds: {
      maxTrunkTiltDeg: 8.0,
      maxShoulderHikePct: 8.0,
      maxElbowSynergyDeg: 35.0,
      maxPelvicDropDeg: 10.0,
      maxWeightShiftPct: 15.0,
    },
    mcidImprovementDeg: 12,
  },

  'LE-01': {
    id: 'LE-01',
    code: 'LE-01',
    nameVi: 'Ngồi duỗi thẳng khớp gối',
    nameEn: 'Seated Knee Extension',
    category: 'lower',
    clinicalRef: 'FMA-LE Mục E.II / E.III • Chuẩn AAOS: Duỗi gối 0° (góc khớp 180°)',
    postureVi: 'Ngồi chắc chắn trên ghế tựa, đùi đặt hoàn toàn trên mặt ghế. Từ từ đá thẳng cẳng chân bên liệt lên gần song song mặt sàn, giữ 2 giây rồi hạ chậm xuống.',
    cameraSetupVi: 'Đặt camera ngang tầm đầu gối góc nghiêng 60°–90° thấy trọn hông, gối và cổ chân.',
    targetReps: 10,
    holdSeconds: 2.0,
    aaosNormalDeg: 175,
    restAngleDeg: 92,
    direction: 'increasing',
    primaryJointLabelVi: 'Góc duỗi gối (Hông–Gối–Cổ chân)',
    safetyNotesVi: [
      'Bài tập an toàn tuyệt đối cho người bệnh chưa tự đứng vững.',
      'Không ngả ngửa lưng ra sau để bẩy chân lên.',
    ],
    thresholds: {
      maxTrunkTiltDeg: 12.0,
      maxShoulderHikePct: 12.0,
      maxElbowSynergyDeg: 180.0,
      maxPelvicDropDeg: 10.0,
      maxWeightShiftPct: 15.0,
    },
    mcidImprovementDeg: 12,
  },

  'LE-02': {
    id: 'LE-02',
    code: 'LE-02',
    nameVi: 'Nghiệm pháp 5 lần Ngồi – Đứng (5xSTS)',
    nameEn: 'Five Times Sit-to-Stand Test (5xSTS)',
    category: 'lower',
    clinicalRef: 'Mong et al. (2010): Ngưỡng đột quỵ 12.0s • MCID Lâm sàng: giảm ≥ 3.0s',
    postureVi: 'Dùng ghế chắc chắn không bánh xe cao 43–45 cm đặt sát tường. Khoanh tay trước ngực (tay liệt có thể thả lỏng hoặc đeo đai). Đứng thẳng dậy hoàn toàn và ngồi xuống 5 lần liên tiếp, phân bổ lực đều hai chân.',
    cameraSetupVi: 'Đặt camera chính diện hoặc nghiêng 30°, thấy toàn thân từ đầu tới hai bàn chân.',
    targetReps: 5,
    holdSeconds: 0.4,
    aaosNormalDeg: 174,
    restAngleDeg: 95,
    direction: 'increasing',
    primaryJointLabelVi: 'Góc duỗi gối–hông khi đứng thẳng',
    safetyNotesVi: [
      'Bắt buộc đặt lưng ghế tựa sát vào tường chống trượt; có người nhà đứng cạnh hỗ trợ nếu thăng bằng còn yếu.',
      'Nếu chóng mặt hoặc không thể tự đứng không dùng tay chống, dừng bài tập ngay.',
    ],
    thresholds: {
      maxTrunkTiltDeg: 28.0, // Forward momentum flexion during stand-up is normal up to ~28°
      maxShoulderHikePct: 14.0,
      maxElbowSynergyDeg: 180.0,
      maxPelvicDropDeg: 10.0,
      maxWeightShiftPct: 10.0, // Clinical Bilateral Symmetry threshold (>10% = asymmetric)
    },
    clinicalCutoffSec: 12.0,
    mcidImprovementSec: 3.0,
  },

  'LE-03': {
    id: 'LE-03',
    code: 'LE-03',
    nameVi: 'Đứng vịn ghế Dang hông kiểm soát chậu',
    nameEn: 'Supported Standing Hip Abduction',
    category: 'lower',
    clinicalRef: 'FMA-LE Mục E.IV & Kiểm soát khung chậu • Chuẩn AAOS Dang hông: 40°',
    postureVi: 'Đứng thẳng cạnh ghế chắc chắn, dùng tay bên lành vịn chặt lưng ghế. Từ từ dang thẳng chân bên liệt sang ngang đạt 30°–40°, giữ khung chậu ngang bằng (không sụp hông, không nghiêng người).',
    cameraSetupVi: 'Đặt camera chính diện (0°) cách 2 mét thấy toàn thân từ vai tới hai cổ chân.',
    targetReps: 8,
    holdSeconds: 1.5,
    aaosNormalDeg: 40,
    restAngleDeg: 6,
    direction: 'increasing',
    primaryJointLabelVi: 'Góc dang khớp hông (Trục thân–Hông–Gối)',
    safetyNotesVi: [
      'Luôn vịn chắc tay bên lành vào lưng ghế cố định hoặc thanh vịn.',
      'Chân trụ bên lành giữ thẳng gối vừa phải, không khóa cứng quá mức.',
    ],
    thresholds: {
      maxTrunkTiltDeg: 9.0,
      maxShoulderHikePct: 10.0,
      maxElbowSynergyDeg: 180.0,
      maxPelvicDropDeg: 8.0, // Trendelenburg sign threshold
      maxWeightShiftPct: 15.0,
    },
    mcidImprovementDeg: 8,
  },
};

export const EXERCISE_LIST: ExerciseDefinition[] = Object.values(CLINICAL_EXERCISES);
