import React, { useState } from 'react';
import { CheckCircle2, Shield, UserCheck } from 'lucide-react';
import { savePatientProfile } from '../storage/db';
import type { AffectedSide, PatientProfile } from '../types/rehab';

interface PatientProfileViewProps {
  patient: PatientProfile;
  onUpdated: (profile: PatientProfile) => void;
}

export const PatientProfileView: React.FC<PatientProfileViewProps> = ({
  patient,
  onUpdated,
}) => {
  const [fullName, setFullName] = useState(patient.fullName);
  const [age, setAge] = useState(patient.age);
  const [gender, setGender] = useState<'Nam' | 'Nữ'>(patient.gender);
  const [affectedSide, setAffectedSide] = useState<AffectedSide>(patient.affectedSide);
  const [strokeOnsetDate, setStrokeOnsetDate] = useState(patient.strokeOnsetDate);
  const [clinicalNote, setClinicalNote] = useState(patient.clinicalNote);
  const [saved, setSaved] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated: PatientProfile = {
      ...patient,
      fullName: fullName.trim() || patient.fullName,
      age,
      gender,
      affectedSide,
      strokeOnsetDate,
      clinicalNote,
    };
    await savePatientProfile(updated);
    onUpdated(updated);
    setSaved(true);
    setTimeout(() => setSaved(false), 3500);
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
          <div className="p-2.5 rounded-xl bg-sky-100 text-sky-700">
            <UserCheck className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Hồ Sơ Người Bệnh Phục Hồi Chức Năng</h2>
            <p className="text-xs text-slate-500">
              Lưu cục bộ trong IndexedDB trình duyệt — dùng để cá nhân hóa bên liệt và xuất báo cáo PDF cho Bác sĩ.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="patient-name" className="block text-sm font-bold text-slate-700 mb-1">
                Họ và tên người bệnh
              </label>
              <input
                id="patient-name"
                type="text"
                required
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="patient-age" className="block text-sm font-bold text-slate-700 mb-1">
                  Tuổi
                </label>
                <input
                  id="patient-age"
                  type="number"
                  min={18}
                  max={105}
                  required
                  value={age}
                  onChange={(e) => setAge(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
                />
              </div>
              <div>
                <label htmlFor="patient-gender" className="block text-sm font-bold text-slate-700 mb-1">
                  Giới tính
                </label>
                <select
                  id="patient-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value as 'Nam' | 'Nữ')}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 bg-white"
                >
                  <option value="Nam">Nam</option>
                  <option value="Nữ">Nữ</option>
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="affected-side" className="block text-sm font-bold text-slate-700 mb-1">
                Bên cơ thể bị yếu / liệt (Hemiparesis)
              </label>
              <select
                id="affected-side"
                value={affectedSide}
                onChange={(e) => setAffectedSide(e.target.value as AffectedSide)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold text-slate-900 bg-white"
              >
                <option value="right">Bên Phải (Yếu nửa người phải)</option>
                <option value="left">Bên Trái (Yếu nửa người trái)</option>
              </select>
            </div>

            <div>
              <label htmlFor="onset-date" className="block text-sm font-bold text-slate-700 mb-1">
                Ngày khởi phát tai biến / đột quỵ
              </label>
              <input
                id="onset-date"
                type="date"
                value={strokeOnsetDate}
                onChange={(e) => setStrokeOnsetDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="clinical-note" className="block text-sm font-bold text-slate-700 mb-1">
              Ghi chú lâm sàng / Khuyến nghị của Bác sĩ
            </label>
            <textarea
              id="clinical-note"
              rows={3}
              value={clinicalNote}
              onChange={(e) => setClinicalNote(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
            />
          </div>

          {saved && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-sm font-semibold"
            >
              <CheckCircle2 className="w-5 h-5 text-emerald-600" aria-hidden="true" />
              <span>Đã cập nhật hồ sơ người bệnh thành công!</span>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="px-6 py-2.5 rounded-xl bg-sky-600 text-white font-bold text-sm hover:bg-sky-700 cursor-pointer shadow-sm"
            >
              Lưu Thông Tin Hồ Sơ
            </button>
          </div>
        </form>
      </div>

      <div className="bg-slate-900 text-slate-100 rounded-2xl p-5 flex items-start gap-3.5 text-sm">
        <Shield className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="font-bold text-white">Cam kết Bảo mật Dữ liệu Y tế 100% Cục bộ</p>
          <p className="text-slate-300 mt-1 leading-relaxed text-xs">
            Ứng dụng chạy hoàn toàn trên trình duyệt người dùng (Static Web trên GitHub Pages). Mọi
            luồng hình ảnh Webcam được xử lý ngay trên RAM thông qua WebAssembly/WebGL và bị hủy tức
            thời sau từng khung hình. Hồ sơ & biểu đồ phục hồi chỉ lưu trong IndexedDB trên chính
            thiết bị này.
          </p>
        </div>
      </div>
    </div>
  );
};
