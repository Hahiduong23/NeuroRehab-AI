/**
 * Refined 6 Clinical Post-Stroke Rehabilitation Exercises (UE-04 removed).
 * Balanced 3 Upper-Limb (seated) + 3 Lower-Limb/Balance exercises with visual pose guides
 * and volunteer recording instructions for all 4 amplitude levels + TEST error modes.
 */

import type { ExerciseId, ExerciseSpec, WrongErrorType } from '../types/dataset';

export const EXERCISE_SPECS: Record<ExerciseId, ExerciseSpec> = {
  'UE-01': {
    id: 'UE-01',
    index: 0,
    code: 'UE-01',
    nameVi: 'Gập vai ra trước (Ngồi ghế)',
    nameEn: 'Seated Shoulder Flexion',
    category: 'upper',
    guideImage: './guides/ue-01.jpg',
    cameraPlacementVi: 'Đặt laptop góc nghiêng 45°–60° ngang tầm ngực, cách người khoảng 1.5–1.8m thấy từ đầu đến hông.',
    startPostureVi: 'Ngồi thẳng lưng tựa nhẹ ghế, hai chân đặt phẳng trên sàn, cánh tay thả lỏng dọc thân.',
    correctCueVi: 'Giữ lưng thẳng và khuỷu tay duỗi thẳng, nâng tay chậm rãi ra trước tới tầm mục tiêu, giữ yên 1–2 giây rồi hạ chậm xuống.',
    wrongGuides: {
      trunk_lean: {
        titleVi: 'Lỗi: Ngả / ưỡn lưng bù trừ',
        cueVi: 'Cố tình ngả thân người ra sau hoặc nghiêng lưng sang bên khi nâng tay lên.',
      },
      joint_comp: {
        titleVi: 'Lỗi: Nhún vai / Gập khuỷu đồng vận',
        cueVi: 'Nhún mỏm vai lên sát tai và/hoặc co gập khuỷu tay lại thay vì duỗi thẳng khi nâng.',
      },
      uncontrolled: {
        titleVi: 'Lỗi: Vung quá nhanh / Buông rơi',
        cueVi: 'Giơ tay thật nhanh (< 1 giây), không giữ ở đỉnh và thả tay rơi tự do xuống.',
      },
    },
    primaryJointLabelVi: 'Góc gập vai',
    typicalRestDeg: 18,
    startDeltaDeg: 16,
    returnDeltaDeg: 10,
    minValidExcursionDeg: 24,
    levels: [
      { level: 1, labelVi: 'Tầm 1 (Thấp)', targetAngleDeg: 60, hintVi: 'Nâng tay thấp ngang bụng/ngực (~60°), giữ lưng thẳng.' },
      { level: 2, labelVi: 'Tầm 2 (Vừa)', targetAngleDeg: 90, hintVi: 'Nâng tay ngang vai song song mặt sàn (~90°).' },
      { level: 3, labelVi: 'Tầm 3 (Khá)', targetAngleDeg: 120, hintVi: 'Nâng tay cao quá vai một chút (~120°), không ưỡn lưng.' },
      { level: 4, labelVi: 'Tầm 4 (Cao)', targetAngleDeg: 150, hintVi: 'Nâng tay thẳng lên gần sát đầu (~150°), trục lưng giữ nguyên.' },
    ],
  },

  'UE-02': {
    id: 'UE-02',
    index: 1,
    code: 'UE-02',
    nameVi: 'Dang vai ngang (Ngồi ghế)',
    nameEn: 'Seated Shoulder Abduction',
    category: 'upper',
    guideImage: './guides/ue-02.jpg',
    cameraPlacementVi: 'Đặt laptop chính diện (0°) ngang tầm vai, cách khoảng 1.6–2m để thấy trọn sải tay sang ngang.',
    startPostureVi: 'Ngồi chính diện camera, giữ thẳng cột sống và hai vai ngang bằng, tay thả dọc thân.',
    correctCueVi: 'Dang thẳng cánh tay sang ngang êm ái tới góc mục tiêu (không nghiêng người sang bên đối diện), giữ 1–2 giây rồi hạ chậm.',
    wrongGuides: {
      trunk_lean: {
        titleVi: 'Lỗi: Nghiêng người sang bên lành',
        cueVi: 'Nghiêng hẳn thân người sang phía đối diện để bẩy cánh tay lên cao hơn.',
      },
      joint_comp: {
        titleVi: 'Lỗi: Nhún vai sát tai / Co khuỷu',
        cueVi: 'Rút vai lên cao sát tai và co gập khuỷu tay khi dang ngang.',
      },
      uncontrolled: {
        titleVi: 'Lỗi: Vung tay giật cục / Rơi nhanh',
        cueVi: 'Vung mạnh cánh tay lên rất nhanh, giật cục và thả rơi xuống ngay.',
      },
    },
    primaryJointLabelVi: 'Góc dang vai',
    typicalRestDeg: 16,
    startDeltaDeg: 15,
    returnDeltaDeg: 10,
    minValidExcursionDeg: 22,
    levels: [
      { level: 1, labelVi: 'Tầm 1 (Thấp)', targetAngleDeg: 45, hintVi: 'Dang nhẹ tay ra khỏi thân khoảng 45°, lưng giữ thẳng.' },
      { level: 2, labelVi: 'Tầm 2 (Vừa)', targetAngleDeg: 75, hintVi: 'Dang tay gần ngang vai (~75°), giữ vai không nhún.' },
      { level: 3, labelVi: 'Tầm 3 (Khá)', targetAngleDeg: 100, hintVi: 'Dang tay ngang vai ~95°–100°, khuỷu duỗi thẳng.' },
      { level: 4, labelVi: 'Tầm 4 (Cao)', targetAngleDeg: 125, hintVi: 'Dang tay cao quá vai (~125°), thân trên không nghiêng.' },
    ],
  },

  'UE-03': {
    id: 'UE-03',
    index: 2,
    code: 'UE-03',
    nameVi: 'Gập – Duỗi khuỷu tay chủ động',
    nameEn: 'Seated Elbow Flexion & Extension',
    category: 'upper',
    guideImage: './guides/ue-03.jpg',
    cameraPlacementVi: 'Xoay ghế nghiêng ngang 60°–90° (hướng mặt bên của tay đang tập về phía camera) để thấy rõ hình chữ V của Vai – Khuỷu – Cổ tay, tránh bị che chồng theo chiều sâu.',
    startPostureVi: 'Ngồi thẳng, khép nhẹ cánh tay trên sát sườn, cẳng tay duỗi thẳng thoải mái xuống dưới (góc gập ~0°–15°).',
    correctCueVi: 'Giữ bắp tay sát thân, chỉ gập cẳng tay hướng lên vai tới tầm mục tiêu, giữ 1–2 giây rồi duỗi thẳng chậm rãi.',
    wrongGuides: {
      trunk_lean: {
        titleVi: 'Lỗi: Cúi đầu / gập thân đón tay',
        cueVi: 'Cúi gập đầu và thân trên xuống gần bàn tay thay vì dùng cơ tay gập lên.',
      },
      joint_comp: {
        titleVi: 'Lỗi: Văng khuỷu ra xa / Đưa vai lên',
        cueVi: 'Đưa khuỷu tay văng mạnh ra phía trước hoặc sang ngang, mượn lực vai để nâng cẳng tay.',
      },
      uncontrolled: {
        titleVi: 'Lỗi: Giật nhanh / Thả rơi cẳng tay',
        cueVi: 'Gập bật thật nhanh lên rồi thả cẳng tay rơi tự do xuống không hãm.',
      },
    },
    primaryJointLabelVi: 'Biên độ gập khuỷu',
    typicalRestDeg: 14,
    startDeltaDeg: 14,
    returnDeltaDeg: 8,
    minValidExcursionDeg: 20,
    levels: [
      { level: 1, labelVi: 'Tầm 1 (Thấp)', targetAngleDeg: 45, hintVi: 'Gập nhẹ cẳng tay khoảng 45° rồi duỗi thẳng lại.' },
      { level: 2, labelVi: 'Tầm 2 (Vừa)', targetAngleDeg: 75, hintVi: 'Gập cẳng tay gần vuông góc (~75°–80°), khuỷu giữ sát sườn.' },
      { level: 3, labelVi: 'Tầm 3 (Khá)', targetAngleDeg: 100, hintVi: 'Gập qua vuông góc (~100°), giữ bắp tay & vai yên.' },
      { level: 4, labelVi: 'Tầm 4 (Cao)', targetAngleDeg: 125, hintVi: 'Gập sâu hết cỡ bàn tay gần chạm vai (~125°) rồi duỗi thẳng chậm.' },
    ],
  },

  'LE-01': {
    id: 'LE-01',
    index: 3,
    code: 'LE-01',
    nameVi: 'Ngồi duỗi thẳng khớp gối',
    nameEn: 'Seated Knee Extension',
    category: 'lower',
    guideImage: './guides/le-01.jpg',
    cameraPlacementVi: 'Đặt laptop thấp ngang ghế, góc nghiêng 60°–90° thấy rõ Hông – Gối – Cổ chân.',
    startPostureVi: 'Ngồi chắc trên ghế tựa, đùi đặt trọn trên mặt ghế, gối gập tự nhiên ~90°.',
    correctCueVi: 'Giữ lưng thẳng tựa nhẹ ghế, từ từ đá thẳng cẳng chân lên tầm mục tiêu, giữ 1–2 giây rồi hạ chậm xuống.',
    wrongGuides: {
      trunk_lean: {
        titleVi: 'Lỗi: Ngả ngửa lưng ra sau bẩy chân',
        cueVi: 'Ngả mạnh thân người ra sau ghế để lấy đà nâng cẳng chân lên.',
      },
      joint_comp: {
        titleVi: 'Lỗi: Nhấc hẳn đùi / Nghiêng hông',
        cueVi: 'Nhấc hổng đùi lên khỏi mặt ghế hoặc vặn nghiêng hông sang một bên.',
      },
      uncontrolled: {
        titleVi: 'Lỗi: Đá hất nhanh / Rơi chân mạnh',
        cueVi: 'Đá chân lên thật nhanh rồi thả rơi tự do chạm sàn.',
      },
    },
    primaryJointLabelVi: 'Góc duỗi gối',
    typicalRestDeg: 92,
    startDeltaDeg: 14,
    returnDeltaDeg: 9,
    minValidExcursionDeg: 20,
    levels: [
      { level: 1, labelVi: 'Tầm 1 (Thấp)', targetAngleDeg: 115, hintVi: 'Đá nhẹ cẳng chân mở góc gối tới ~115°.' },
      { level: 2, labelVi: 'Tầm 2 (Vừa)', targetAngleDeg: 135, hintVi: 'Mở gối tới ~135°, giữ đùi áp mặt ghế.' },
      { level: 3, labelVi: 'Tầm 3 (Khá)', targetAngleDeg: 155, hintVi: 'Duỗi gần thẳng chân (~155°), lưng không ngả sau.' },
      { level: 4, labelVi: 'Tầm 4 (Cao)', targetAngleDeg: 172, hintVi: 'Duỗi thẳng gần hoàn toàn (~172°), giữ tĩnh 2 giây.' },
    ],
  },

  'LE-02': {
    id: 'LE-02',
    index: 4,
    code: 'LE-02',
    nameVi: 'Ngồi – Đứng dậy từ ghế (5xSTS)',
    nameEn: 'Sit-to-Stand Exercise',
    category: 'lower',
    guideImage: './guides/le-02.jpg',
    cameraPlacementVi: 'Đặt camera góc nghiêng 30°–45° (tránh chính diện 0°), cách khoảng 2.2m thấy trọn từ đầu tới hai bàn chân để đo góc mở khớp gối chuẩn nhất.',
    startPostureVi: 'Ngồi trên ghế chắc chắn không bánh xe đặt sát tường, hai bàn chân đặt rộng bằng vai, khoanh tay trước ngực.',
    correctCueVi: 'Hơi đổ nhẹ thân người về trước lấy trọng tâm tự nhiên (15°–25° là bình thường), đứng lên đều lực hai chân tới tầm mục tiêu rồi ngồi xuống êm ái.',
    wrongGuides: {
      trunk_lean: {
        titleVi: 'Lỗi: Cúi gập sâu / Đung đưa lấy đà',
        cueVi: 'Gập thân trên chúi sâu quá mức ra trước hoặc đung đưa thân để bật dậy.',
      },
      joint_comp: {
        titleVi: 'Lỗi: Dồn tải lệch sang 1 chân',
        cueVi: 'Đẩy trọng tâm hông lệch hẳn sang một bên chân khi đứng dậy.',
      },
      uncontrolled: {
        titleVi: 'Lỗi: Bật vội / Ngồi phịch xuống ghế',
        cueVi: 'Đứng bật vội vàng rồi thả người rơi phịch xuống ghế không kiểm soát.',
      },
    },
    safetyWarningVi: 'An toàn: Đặt lưng ghế sát tường chống trượt; không dùng ghế xoay có bánh xe.',
    primaryJointLabelVi: 'Góc duỗi gối đứng',
    typicalRestDeg: 95,
    startDeltaDeg: 12,
    returnDeltaDeg: 8,
    minValidExcursionDeg: 18,
    levels: [
      { level: 1, labelVi: 'Tầm 1 (Nhấc nhẹ)', targetAngleDeg: 118, hintVi: 'Nhấc hông khỏi mặt ghế mở gối ~118° rồi ngồi lại êm.' },
      { level: 2, labelVi: 'Tầm 2 (Nửa đứng)', targetAngleDeg: 136, hintVi: 'Đứng lên khoảng nửa chiều cao (~136°), lực đều 2 chân.' },
      { level: 3, labelVi: 'Tầm 3 (Gần thẳng)', targetAngleDeg: 152, hintVi: 'Đứng gần thẳng (~152°, gối còn hơi chùng nhẹ), giữ cân tâm hông.' },
      { level: 4, labelVi: 'Tầm 4 (Đứng thẳng)', targetAngleDeg: 166, hintVi: 'Đứng thẳng hoàn toàn (~165°–170° trên MediaPipe 3D) rồi ngồi xuống chậm rãi.' },
    ],
  },

  'LE-03': {
    id: 'LE-03',
    index: 5,
    code: 'LE-03',
    nameVi: 'Đứng vịn ghế Dang hông',
    nameEn: 'Supported Standing Hip Abduction',
    category: 'lower',
    guideImage: './guides/le-03.jpg',
    cameraPlacementVi: 'Đặt camera chính diện (0°), cách khoảng 2.2m thấy trọn từ vai đến hai bàn chân.',
    startPostureVi: 'Đứng thẳng bên cạnh ghế chắc chắn, tay bên còn lại vịn chắc vào lưng ghế để giữ thăng bằng.',
    correctCueVi: 'Giữ thân thẳng và khung chậu ngang bằng, dang thẳng chân tập sang ngang tới tầm mục tiêu, giữ 1–2 giây rồi khép chậm.',
    wrongGuides: {
      trunk_lean: {
        titleVi: 'Lỗi: Nghiêng hẳn thân về phía ghế',
        cueVi: 'Nghiêng mạnh cột sống về phía tay vịn ghế để nhấc chân cao hơn.',
      },
      joint_comp: {
        titleVi: 'Lỗi: Sụp / Xoay khung chậu',
        cueVi: 'Nâng hếch hông bên chân dang hoặc xoay mũi chân hướng ra ngoài quá mức.',
      },
      uncontrolled: {
        titleVi: 'Lỗi: Vung chân nhanh / Đập chân xuống',
        cueVi: 'Vung hất chân ra ngang rất nhanh rồi thả rơi đập mạnh xuống sàn.',
      },
    },
    safetyWarningVi: 'An toàn: Luôn vịn chắc tay vào lưng ghế cố định; tập gần tường hoặc có người đứng cạnh hỗ trợ.',
    primaryJointLabelVi: 'Góc dang hông',
    typicalRestDeg: 5,
    startDeltaDeg: 7,
    returnDeltaDeg: 4,
    minValidExcursionDeg: 10,
    levels: [
      { level: 1, labelVi: 'Tầm 1 (Thấp)', targetAngleDeg: 15, hintVi: 'Dang nhẹ chân ra ngoài ~15°, thân trên giữ thẳng.' },
      { level: 2, labelVi: 'Tầm 2 (Vừa)', targetAngleDeg: 22, hintVi: 'Dang chân ~22°, khung chậu giữ ngang.' },
      { level: 3, labelVi: 'Tầm 3 (Khá)', targetAngleDeg: 30, hintVi: 'Dang chân ~30°, không nghiêng người về phía ghế.' },
      { level: 4, labelVi: 'Tầm 4 (Cao)', targetAngleDeg: 38, hintVi: 'Dang tối đa ~38°–40° êm ái rồi khép chậm.' },
    ],
  },
};

export const EXERCISE_LIST: ExerciseSpec[] = Object.values(EXERCISE_SPECS);

export const ERROR_TYPE_LABELS: Record<WrongErrorType, string> = {
  none: 'Đúng kỹ thuật',
  trunk_lean: 'Bù trừ thân mình (Nghiêng/ngả/cúi)',
  joint_comp: 'Bù trừ khớp lân cận (Nhún vai/Co khuỷu/Lệch hông)',
  uncontrolled: 'Mất kiểm soát nhịp (Quá nhanh/Giật/Buông rơi)',
};

/** Recommended quotas per volunteer */
export const TRAIN_REPS_PER_LEVEL = 4; // 4 reps x 4 levels = 16 reps per exercise -> 96 reps/volunteer
export const TEST_REPS_PER_CLASS = 5;  // 5 correct + 5 wrong per exercise = 60 test reps total
