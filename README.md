# NeuroRehab AI — Hệ Thống Web AI Hỗ Trợ & Lượng Hóa Phục Hồi Chức Năng Sau Đột Quỵ

Ứng dụng Web chạy **100% trực tiếp trên trình duyệt (Client-Side Edge AI)**, tối ưu triển khai miễn phí trên **GitHub Pages**, ứng dụng Thị giác máy tính 3D (`MediaPipe Pose Landmarker — 33 điểm mốc 3D worldLandmarks`) để hỗ trợ bệnh nhân sau tai biến/đột quỵ tập phục hồi chức năng chuẩn y khoa tại nhà và lượng hóa tiến triển phục hồi qua nhiều buổi tập.

## Tính Năng Cốt Lõi
1. **7 Bài Tập Chuẩn Y Khoa Quốc Tế (`FMA-UE`, `FMA-LE`, `5xSTS`, `AAOS`):**
   - **Chi trên (Ngồi ghế an toàn):** `UE-01` Gập vai ra trước, `UE-02` Dang vai ngang, `UE-03` Gập–Duỗi khuỷu tay, `UE-04` Vươn tay chạm đích ảo (Điều hợp).
   - **Chi dưới & Thăng bằng:** `LE-01` Ngồi duỗi thẳng gối, `LE-02` Nghiệm pháp 5 lần Ngồi–Đứng (`5xSTS`, ngưỡng chuẩn `12.0s`, `MCID = 3.0s`), `LE-03` Đứng vịn ghế Dang hông kiểm soát khung chậu.
2. **Thị Giác Máy Tính 3D & Phát Hiện Vận Động Bù Trừ:**
   - Bộ lọc khử nhiễu **One-Euro Filter** thời gian thực.
   - Máy trạng thái hữu hạn 4 pha (`REST → CONCENTRIC → HOLD → ECCENTRIC`) với **Ngưỡng mục tiêu thích ứng (`Baseline + 5°`)**.
   - Bắt đồng thời lỗi nghiêng cột sống (`Trunk Tilt`), nhún đai vai (`Shoulder Hiking`), co gấp khuỷu đồng vận, sụp khung chậu (`Trendelenburg`) và lệch tải 2 chân; chỉ ghi nhận **Biên độ thực không bù trừ (True Uncompensated AROM)**.
   - **Trợ lý Giọng nói Tiếng Việt (`Web Speech API`)** & **Hộp kiểm Sàng lọc An toàn `Red-Flag`** trước buổi tập.
3. **Mô Hình 5 Trụ Cột Lượng Hóa Phục Hồi Dọc (`CRS 0–100` & `FMA 0–1–2`):**
   - Tự chuẩn hóa **Bên Lành trước → Bên Liệt sau** (`Limb Symmetry Index — LSI %`).
   - 5 Trụ cột: Đối xứng `LSI` (`30%`), Tinh khiết Không bù trừ (`25%`), Độ mượt thần kinh-cơ `SPARC` & Đỉnh vận tốc (`20%`), Tốc độ `5xSTS` & Độ vững giữ đỉnh (`15%`), Sức bền cuối buổi (`10%`).
   - Theo dõi dài hạn với trung bình trượt `EWMA`, phát hiện cột mốc lâm sàng `MCID`, chặn "tiến bộ giả do bù trừ", lưu trữ cục bộ `IndexedDB (Dexie.js)` và **Xuất Báo cáo PDF gửi Bác sĩ VLTL**.

## Chạy Thử Trên Máy Cá Nhân
```bash
cd Stroke_Rehab_Web
npm install
npm run dev
```

## Chạy Kiểm Thử Tự Động & Đóng Gói Production
```bash
npm test -- --run
npm run build
```

## Triển Khai Tự Động Lên GitHub Pages
Dự án đã tích hợp sẵn workflow tại `.github/workflows/deploy.yml` với `base: './'`:
1. Tạo repository mới trên GitHub và đẩy thư mục `Stroke_Rehab_Web` lên nhánh `main`.
2. Vào **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. GitHub Actions sẽ tự động chạy unit test, build bản tĩnh và xuất bản trang web lên `https://<username>.github.io/<repo>/`.
