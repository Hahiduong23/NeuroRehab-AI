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
        e.preventDefault();
        dialogRef.current?.close();
        onAccept();
      }}
    >
      <div className="bg-[#13161D] text-[#EEF1F6] rounded-2xl overflow-hidden border border-[#2A303E]">
        <div className="bg-[#0E1015] px-6 py-5 border-b border-[#222733] flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-[#122B20] border border-[#22523D] text-[#6EE7B7]">
            <ShieldCheck className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 id={titleId} className="text-base sm:text-lg font-bold text-white">
              Bảo Mật Cục Bộ &amp; Đồng Ý Thu Dữ Liệu Khung Xương
            </h1>
            <p className="text-xs text-[#8BB8FF] mt-0.5">
              NeuroRehab AI — 100% xử lý trên trình duyệt (MediaPipe 33 điểm + MLP-AE)
            </p>
          </div>
        </div>

        <div className="p-6 space-y-4 text-xs sm:text-sm text-[#B8C0D0] leading-relaxed">
          <div className="flex items-start gap-3 p-4 rounded-xl bg-[#10251C] border border-[#22513C] text-[#D1FAE5]">
            <Lock className="w-5 h-5 text-[#6EE7B7] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-bold text-white">100% KHÔNG lưu video và KHÔNG tải ảnh lên mạng</p>
              <p className="text-xs mt-1 leading-relaxed text-[#A7F3D0]">
                Hình ảnh Webcam chỉ được xử lý tức thời trên trình duyệt để trích xuất 33 tọa độ
                khớp xương 3D. Dữ liệu lưu trong IndexedDB chỉ chứa tọa độ ẩn danh (
                <code className="text-white">S01</code>, <code className="text-white">BN-01</code>),
                hoàn toàn không thể khôi phục khuôn mặt.
              </p>
            </div>
          </div>

          <ul className="space-y-2 list-disc list-inside text-[#A8B0C0]">
            <li>
              <strong className="text-[#EEF1F6]">Mục đích sử dụng:</strong> Hỗ trợ tập phục hồi chức
              năng và thu mẫu nghiên cứu cho môn Thị giác Máy tính.
            </li>
            <li>
              <strong className="text-[#EEF1F6]">An toàn khi tập:</strong> Với 2 bài đứng (
              <code className="text-[#8BB8FF]">LE-02</code>,{' '}
              <code className="text-[#8BB8FF]">LE-03</code>), vui lòng đặt ghế tựa chắc chắn sát
              tường và dừng ngay nếu đau tăng ≥ 7/10.
            </li>
            <li>
              <strong className="text-[#EEF1F6]">Tách biệt dữ liệu:</strong> Kho tập phục hồi (
              <code className="text-[#8BB8FF]">v3</code>) tách hoàn toàn khỏi kho Thu Data (
              <code className="text-[#8BB8FF]">v2</code>).
            </li>
          </ul>

          <div className="flex justify-end pt-3 border-t border-[#222733]">
            <button
              type="button"
              autoFocus
              onClick={() => {
                dialogRef.current?.close();
                onAccept();
              }}
              className="px-6 py-2.5 rounded-xl obs-btn-primary font-bold text-xs sm:text-sm cursor-pointer"
            >
              Tôi đã hiểu &amp; Đồng ý
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
};
