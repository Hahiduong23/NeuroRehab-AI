# Huấn Luyện & Đánh Giá 3 Mô Hình Conditional Autoencoder (`ml/`)

Thư mục này dùng cho **Giai đoạn 2** của dự án **NeuroRehab AI**: nhận các file `.json` xuất từ **Công cụ Thu Data trên Web** và huấn luyện so sánh 3 kiến trúc Học sâu:
1. **`MLP-AE`** (Dense Autoencoder)
2. **`1D-CNN-AE`** (Temporal 1D Convolutional Autoencoder)
3. **`LSTM-AE`** (Recurrent Sequence Autoencoder)

## Cách chạy nhanh (trên máy Mac hoặc Google Colab)
1. Copy tất cả các file `.json` đã thu từ các tình nguyện viên (`S01`, `S02`...) vào thư mục `ml/data/`.
2. Cài đặt thư viện (nếu chưa có):
   ```bash
   pip install torch scikit-learn numpy matplotlib
   ```
3. Chạy huấn luyện và xuất bảng so sánh (`MSE`, `MAE`, `ROC-AUC`, `Accuracy`, `Precision`, `Recall`, `F1-Score`, `Confusion Matrix`, `Joint Localization Accuracy`):
   ```bash
   python ml/train_compare_autoencoders.py --data_dir ml/data --out_dir ml/outputs --epochs 120
   ```
4. Kết quả lưu trong `ml/outputs/`:
   - `benchmark_report.json`: Toàn bộ chỉ số so sánh 3 mô hình.
   - `model_comparison.png`: Đồ thị Validation Loss & Đường cong ROC-AUC nộp báo cáo.
   - `rehab_autoencoder_mlp.json` & các file `.pt`: Trọng số đã huấn luyện sẵn sàng tích hợp lên Web ở Giai đoạn 3.
