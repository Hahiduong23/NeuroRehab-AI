import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';

interface SafetyCheckModalProps {
  open: boolean;
  exerciseName: string;
  onConfirmSafe: () => void;
  onCancel: () => void;
}

const RED_FLAG_ITEMS = [
  {
    id: 'bp',
    text: 'Huyết áp nghỉ hiện tại vượt quá 180/110 mmHg hoặc đang đau đầu dữ dội.',
  },
  {
    id: 'dizzy',
    text: 'Đang cảm thấy chóng mặt, choáng váng, hoa mắt hoặc mất thăng bằng đột ngột.',
  },
  {
    id: 'chest',
    text: 'Đau tức ngực, tim đập loạn nhịp hoặc khó thở ngay cả khi nghỉ ngơi.',
  },
  {
    id: 'shoulder_pain',
    text: 'Đau nhói vùng khớp vai bên liệt (nghi bán trật khớp vai) hoặc đau sưng khớp cấp tính.',
  },
];

export const SafetyCheckModal: React.FC<SafetyCheckModalProps> = ({
  open,
  exerciseName,
  onConfirmSafe,
  onCancel,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const [checkedFlags, setCheckedFlags] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setCheckedFlags({});
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const hasRedFlag = Object.values(checkedFlags).some(Boolean);

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = '';
    }
    onCancel();
  };

  return (
    <dialog
      ref={dialogRef}
      className="rehab-dialog"
      aria-labelledby={titleId}
      onClose={handleClose}
    >
      <div className="bg-white rounded-2xl overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="bg-slate-900 text-white px-6 py-5 flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-400">
            <ShieldAlert className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 id={titleId} className="text-lg font-bold tracking-tight">
              Sàng Lọc An Toàn Trước Buổi Tập (Red-Flag Check)
            </h1>
            <p className="text-sm text-sky-300 mt-0.5">Bài tập dự kiến: {exerciseName}</p>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          <p className="text-slate-700 text-sm leading-relaxed">
            Để đảm bảo an toàn y khoa cho người bệnh sau tai biến/đột quỵ, vui lòng kiểm tra xem bạn
            có đang gặp <strong>bất kỳ dấu hiệu nào dưới đây</strong> hay không (tích chọn nếu CÓ):
          </p>

          <div className="space-y-3">
            {RED_FLAG_ITEMS.map((item) => {
              const inputId = `redflag-${item.id}`;
              const checked = Boolean(checkedFlags[item.id]);
              return (
                <div
                  key={item.id}
                  className={`flex items-start gap-3 p-3.5 rounded-xl border transition-colors ${
                    checked
                      ? 'bg-rose-50 border-rose-400 text-rose-950'
                      : 'bg-slate-50 border-slate-200 text-slate-800 hover:border-slate-300'
                  }`}
                >
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setCheckedFlags((prev) => ({ ...prev, [item.id]: e.target.checked }))
                    }
                    className="mt-0.5 w-5 h-5 accent-rose-600 rounded cursor-pointer shrink-0"
                  />
                  <label htmlFor={inputId} className="text-sm font-medium leading-snug cursor-pointer">
                    {item.text}
                  </label>
                </div>
              );
            })}
          </div>

          {hasRedFlag ? (
            <div
              role="alert"
              className="flex items-start gap-3 p-4 rounded-xl bg-rose-50 border-2 border-rose-500 text-rose-900"
            >
              <AlertTriangle className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-sm">
                <p className="font-bold">Khuyến cáo TẠM DỪNG tập luyện!</p>
                <p className="mt-1 leading-relaxed">
                  Bạn đang có dấu hiệu cảnh báo y khoa (Red-Flag). Hãy nghỉ ngơi ở tư thế thoải mái,
                  thông báo cho người nhà và liên hệ Bác sĩ / Kỹ thuật viên Vật lý trị liệu trước khi
                  tiếp tục vận động.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>Không có dấu hiệu nguy hiểm. Chuẩn bị ghế chắc chắn và không gian thoáng trước khi tập.</span>
            </div>
          )}

          {/* Footer actions */}
          <div className="flex flex-wrap justify-end gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-semibold text-sm hover:bg-slate-100 transition-colors cursor-pointer"
            >
              Đóng / Để sau
            </button>
            <button
              type="button"
              autoFocus
              disabled={hasRedFlag}
              onClick={() => {
                dialogRef.current?.close();
                onConfirmSafe();
              }}
              className={`px-5 py-2.5 rounded-xl font-bold text-sm transition-colors ${
                hasRedFlag
                  ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  : 'bg-sky-600 text-white hover:bg-sky-700 cursor-pointer shadow-sm'
              }`}
            >
              Tôi hoàn toàn ổn định — Bắt đầu buổi tập
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
};
