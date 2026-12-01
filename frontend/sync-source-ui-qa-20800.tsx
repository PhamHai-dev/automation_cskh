
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ToastProvider } from './src/components/ui/Toast';
import { AuthProvider } from './src/contexts/AuthContext';
import { apiClient } from './src/api/client';
import { importsApi } from './src/features/imports/api/imports.api';
import { GoogleSheetSyncPanel } from './src/features/imports/components/GoogleSheetSyncPanel';
import { SyncConfigModal } from './src/features/imports/components/SyncConfigModal';
import './src/styles/globals.css';

const base = { program_type: 'JLPT', source_type: 'GOOGLE_SHEET', enabled: true, code: 'JLPT', id: 1, name: 'Hồ sơ JLPT kiểm thử', header_row: 2, flow_type: 'STUDENT_MASTER', sheet_name: 'Data JLPT_Inhouse', setting_sheet_name: 'Setting', local_file_path: 'docs/data/File nguồn tổng JLPT.xlsx', spreadsheet_url: 'https://docs.google.com/spreadsheets/d/inactive-link/edit' };
const log = { ...base, id: 2, code: 'NKHT_FIXTURE', name: 'NKHT kiểm thử', flow_type: 'JLPT_LEARNING_LOG', sheet_name: 'NKHT N4', sync_year: 2027, source_type: 'GOOGLE_SHEET', spreadsheet_url: 'https://docs.google.com/spreadsheets/d/fixture-nkht/edit' };
const teacher = { ...base, id: 3, code: 'TEACHER_KAIWA', name: 'GV Kaiwa kiểm thử', flow_type: 'TEACHER_ATTENDANCE', program_type: 'KAIWA', sheet_name: '2026 スケジュール' };
const report = { ...base, id: 4, code: 'REPORT_JLPT', name: 'Báo cáo kiểm thử', flow_type: 'STUDY_REPORT', sheet_name: 'Chuyên cần HV' };
const care = { ...base, id: 5, code: 'JLPT_CARE', name: 'Nội dung chăm sóc JLPT', flow_type: 'JLPT_CARE' };
const role = new URLSearchParams(location.search).get('role') || 'ADMIN';
localStorage.setItem('accessToken', 'fixture');
apiClient.defaults.adapter = async config => ({ data: { id: 1, name: 'Fixture', roles: [role] }, status: 200, statusText: 'OK', headers: {}, config });
importsApi.getSheetSyncConfigs = () => new Promise((resolve, reject) => setTimeout(() => location.search.includes('error=1') ? reject(new Error('fixture')) : resolve({configs: [base, care, log, teacher, report]}), 500));
importsApi.updateSheetSyncConfig = async (_code, payload) => { window.fixturePayload = payload; return { ...base, ...payload }; };
const mode = new URLSearchParams(location.search).get('mode');
const editingConfig = mode === 'care' ? care : mode === 'log' ? log : mode === 'teacher' ? teacher : base;
createRoot(document.getElementById('root')).render(
  <BrowserRouter future={{v7_startTransition: true, v7_relativeSplatPath: true}}>
    <AuthProvider><ToastProvider>
      {mode ? <SyncConfigModal isOpen onClose={() => {}} isAdmin editingConfig={editingConfig} onSaved={() => {}} /> : <GoogleSheetSyncPanel />}
    </ToastProvider></AuthProvider>
  </BrowserRouter>
);