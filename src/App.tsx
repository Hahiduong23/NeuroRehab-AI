import React, { useCallback, useEffect, useState } from 'react';
import { Activity, BarChart3, Compass, Lock, User } from 'lucide-react';
import { CalibrationWizard } from './components/CalibrationWizard';
import { PatientProfileView } from './components/PatientProfileView';
import { RecoveryDashboard } from './components/RecoveryDashboard';
import { TrainingStudio } from './components/TrainingStudio';
import { getOrCreatePatient, getPatientSessions, seedDemoEightWeekData } from './storage/db';
import type { ExerciseId, PatientProfile, SessionRecord } from './types/rehab';

type TabId = 'train' | 'dashboard' | 'calibrate' | 'profile';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('train');
  const [patient, setPatient] = useState<PatientProfile | null>(null);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [focusExerciseId, setFocusExerciseId] = useState<ExerciseId>('UE-01');

  const refreshData = useCallback(async () => {
    const p = await getOrCreatePatient();
    let list = await getPatientSessions(p.id);
    // On very first visit, pre-populate the 8-week longitudinal showcase so charts work immediately
    const seededFlag = localStorage.getItem('neurorehab_initial_seed_v1');
    if (list.length === 0 && !seededFlag) {
      await seedDemoEightWeekData(p.id);
      localStorage.setItem('neurorehab_initial_seed_v1', '1');
      list = await getPatientSessions(p.id);
    }
    setPatient(p);
    setSessions(list);
  }, []);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  useEffect(() => {
    const titles: Record<TabId, string> = {
      train: 'Tập Luyện AI 3D | NeuroRehab AI',
      dashboard: 'Biểu Đồ Phục Hồi 8 Tuần | NeuroRehab AI',
      calibrate: 'Hiệu Chuẩn Bên Lành/Liệt | NeuroRehab AI',
      profile: 'Hồ Sơ Người Bệnh | NeuroRehab AI',
    };
    document.title = titles[activeTab];
  }, [activeTab]);

  if (!patient) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 font-semibold">
        Đang khởi tạo cơ sở dữ liệu phục hồi chức năng cục bộ...
      </div>
    );
  }

  const navItems: { id: TabId; label: string; icon: React.ReactNode }[] = [
    { id: 'train', label: 'Tập Luyện AI 3D', icon: <Activity className="w-4 h-4" aria-hidden="true" /> },
    {
      id: 'dashboard',
      label: `Tiến Triển Phục Hồi (${sessions.length})`,
      icon: <BarChart3 className="w-4 h-4" aria-hidden="true" />,
    },
    { id: 'calibrate', label: 'Hiệu Chuẩn Đôi Bên', icon: <Compass className="w-4 h-4" aria-hidden="true" /> },
    { id: 'profile', label: 'Hồ Sơ Bệnh Nhân', icon: <User className="w-4 h-4" aria-hidden="true" /> },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      {/* Top Semantic Header */}
      <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30 shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="./icon.svg" alt="" className="w-10 h-10 rounded-xl shadow" />
            <div>
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight leading-tight">
                NeuroRehab AI{' '}
                <span className="text-sky-400 font-semibold text-xs sm:text-sm">
                  • Phục Hồi Chức Năng Sau Đột Quỵ
                </span>
              </h1>
              <p className="text-[11px] text-slate-300 flex items-center gap-1.5 mt-0.5">
                <Lock className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                <span>
                  100% Client-Side 3D Pose • Bệnh nhân: <strong className="text-white">{patient.fullName}</strong> (Yếu{' '}
                  {patient.affectedSide === 'right' ? 'bên Phải' : 'bên Trái'})
                </span>
              </p>
            </div>
          </div>

          <nav aria-label="Điều hướng chính" className="flex flex-wrap gap-1.5">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main id="main-content" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'train' && (
          <TrainingStudio
            patient={patient}
            initialExerciseId={focusExerciseId}
            sessionCount={sessions.length}
            onSessionSaved={() => {
              void refreshData();
            }}
            onViewDashboard={(exId) => {
              setFocusExerciseId(exId);
              setActiveTab('dashboard');
            }}
          />
        )}

        {activeTab === 'dashboard' && (
          <RecoveryDashboard
            patient={patient}
            sessions={sessions}
            initialExerciseId={focusExerciseId}
            onDataChanged={refreshData}
          />
        )}

        {activeTab === 'calibrate' && (
          <CalibrationWizard
            patient={patient}
            onUpdated={(updated) => setPatient(updated)}
            onGoToTraining={(exId) => {
              setFocusExerciseId(exId);
              setActiveTab('train');
            }}
          />
        )}

        {activeTab === 'profile' && (
          <PatientProfileView patient={patient} onUpdated={(updated) => setPatient(updated)} />
        )}
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 py-4 px-6 text-center text-xs text-slate-500">
        NeuroRehab AI • Hệ thống hỗ trợ tập luyện & lượng hóa phục hồi chức năng chuẩn Fugl-Meyer &
        5xSTS (Lưu ý: Không thay thế chẩn đoán trực tiếp của Bác sĩ Vật lý trị liệu).
      </footer>
    </div>
  );
};

export default App;
