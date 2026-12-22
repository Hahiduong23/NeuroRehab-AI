import React, { useEffect, useId, useRef } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';

interface ConsentNoticeModalProps {
  open: boolean;
  onAccept: () => void;
}

export const ConsentNoticeModal: React.FC<ConsentNoticeModalProps> = ({ open, onAccept }) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="rehab-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        // Allow Esc to accept/dismiss cleanly on first-time notice
        e.preventDefault();
        dialogRef.current?.close();
        onAccept();
      }}
    >
      <div className="bg-white rounded-2xl overflow-hidden border border-slate-200">
        <div className="bg-slate-900 text-white px-6 py-5 flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-300">
            <ShieldCheck className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 id={titleId} className="text-lg font-bold">
              Thông Báo Bảo Mật & Đồng Ý Thu Dữ Liệu Khung Xương
            </h1>
            <p className="text-xs text-sky-300 mt-0.5">
              NeuroRehab AI — Công cụ thu mẫu huấn luyện Conditional Temporal Autoencoder
            </p>
          </div>
        </div>

        <div className="p-6 space-y-4 text-sm text-slate-700 leading-relaxed">
          <div className="flex items-start gap-3 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950">
            <Lock className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-bold">100% KHÔNG lưu video và KHÔNG tải hình ảnh lên mạng</p>
              <p className="text-xs mt-1 leading-relaxed">
                Hình ảnh từ Webcam chỉ được xử lý tức thời trên trình duyệt để trích xuất 33 tọa độ
                khớp xương 3D. Dữ liệu lưu trong máy chỉ chứa các con số tọa độ + mã ẩn danh (ví dụ{' '}
                <code>S01</code>, <code>S02</code>), hoàn toàn không thể khôi phục khuôn mặt.
              </p>
            </div>
          </div>

          <ul className="space-y-2 list-disc list-inside text-slate-700">
            <li>
              <strong>Mục đích sử dụng:</strong> Huấn luyện và đánh giá 3 mô hình Học sâu Autoencoder
              cho dự án nghiên cứu môn Thị giác Máy tính.
            </li>
            <li>
              <strong>Tự nguyện & An toàn:</strong> Với 2 bài tập đứng (<code>LE-02</code>,{' '}
              <code>LE-03</code>), vui lòng đặt ghế chắc chắn sát tường và không gắng sức quá biên độ
              thoải mái.
            </li>
            <li>
              <strong>Quyền kiểm soát dữ liệu:</strong> Toàn bộ mẫu lưu cục bộ trên trình duyệt này;
              tình nguyện viên tự chủ động bấm <strong>Xuất file JSON</strong> để gửi gộp dữ liệu.
            </li>
          </ul>

          <div className="flex justify-end pt-3 border-t border-slate-100">
            <button
              type="button"
              autoFocus
              onClick={() => {
                dialogRef.current?.close();
                onAccept();
              }}
              className="px-6 py-2.5 rounded-xl bg-sky-600 text-white font-bold text-sm hover:bg-sky-700 shadow-sm cursor-pointer"
            >
              Tôi đã hiểu & Đồng ý tham gia thu mẫu
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
};
