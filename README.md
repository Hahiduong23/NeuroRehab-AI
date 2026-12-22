# NeuroRehab AI — Hệ Thống Thu Dữ Liệu 33 Điểm Khung Xương & Huấn Luyện Conditional Autoencoder

Ứng dụng Web triển khai trên **GitHub Pages** (`https://hahiduong23.github.io/NeuroRehab-AI/`) hỗ trợ quy trình nghiên cứu Thị giác Máy tính & Học sâu cho bài toán phục hồi chức năng vận động sau đột quỵ.

## Trạng Thái Hiện Tại: Giai Đoạn 1 (Công Cụ Thu Data 6 Động Tác)
*(Bản nguyên mẫu rule-based trước đây đã được lưu dự phòng tại git tag `v1-rule-based`.)*

### 1. Bộ 6 Động Tác Chuẩn Y Khoa (3 Chi Trên + 3 Chi Dưới)
- **Chi trên (Ngồi ghế):** `UE-01` Gập vai ra trước, `UE-02` Dang vai ngang, `UE-03` Gập–Duỗi khuỷu tay.
- **Chi dưới & Thăng bằng:** `LE-01` Ngồi duỗi thẳng gối, `LE-02` Ngồi–Đứng dậy từ ghế (`5xSTS`), `LE-03` Đứng vịn ghế Dang hông.

### 2. Tính Năng Công Cụ Thu Data Trên Web
- **Ảnh minh họa trực quan từng bài & từng lỗi (`public/guides/`):** Giúp tình nguyện viên mới nhìn 1 lần là thực hiện chuẩn tư thế.
- **2-giây Auto-Zeroing Tư Thế Nghỉ:** Tự trừ góc nghiêng màn hình laptop và tư thế ghế tựa.
- **Tự động cắt Rep & Chuẩn hóa `(32 × 16)`:** Lưu kèm 33 điểm mốc 3D thô để có thể tính lại đặc trưng sau này.
- **Duyệt nhanh Giữ/Bỏ** bằng đồ thị góc hoặc bật chế độ tự lưu mẫu đạt chất lượng.
- **Quản lý Hạn mức & Gộp Dữ liệu:** Ma trận 6 bài × 4 tầm cao (`Train ĐÚNG`) + `Test ĐÚNG / SAI`, xuất `.json`/`.csv` và gộp nhiều file từ các tình nguyện viên khác nhau.
- **100% Bảo mật:** Không lưu video, chỉ lưu tọa độ khung xương ẩn danh cục bộ trên trình duyệt (`IndexedDB`).

### 3. Huấn Luyện & So Sánh 3 Mô Hình Học Sâu (`ml/`)
Xem hướng dẫn tại [`ml/README.md`](ml/README.md) để train và so sánh **`MLP-AE`**, **`1D-CNN-AE`**, và **`LSTM-AE`** trên bộ dữ liệu vừa thu.

## Chạy Trên Máy Cá Nhân
```bash
npm install
npm test -- --run
npm run dev
```
