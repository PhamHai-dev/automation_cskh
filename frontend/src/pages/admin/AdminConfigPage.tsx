import React from 'react';
import { useNavigate } from 'react-router-dom';
import { PageContainer } from '../../components/common/PageContainer';
import { PageHeader } from '../../components/common/PageHeader';
import { Button } from '../../components/ui/Button';
import { AutoAttendanceConfigCard } from './components/AutoAttendanceConfigCard';
import { GoogleServiceAccountCard } from './components/GoogleServiceAccountCard';
import { HandoverSettingsCard } from '../../features/shift-handovers/HandoverSettingsCard';
import { ArrowLeft, CalendarCheck, KeyRound, ChevronRight, Moon } from 'lucide-react';

const handoverSettingsTitle = 'Cộng tác viên trực ca tối';

interface ConfigEntry {
  key: string;
  title: string;
  description: string;
  path: string;
  icon: React.ReactNode;
  iconWrap: string;
  border: string;
  hoverBorder: string;
}

export const AdminConfigPage: React.FC = () => {
  const navigate = useNavigate();

  const entries: ConfigEntry[] = [
    {
      key: 'auto-attendance',
      title: 'Điểm danh tự động',
      description:
        'Cấu hình chu kỳ tự động điểm danh học viên dựa trên giờ vào lớp, số phút trễ cho phép và chạy quét ngay.',
      path: '/settings/config/auto-attendance',
      icon: <CalendarCheck className="w-6 h-6 text-blue-600" />,
      iconWrap: 'bg-blue-50 border-blue-100',
      border: 'border-blue-200/80',
      hoverBorder: 'hover:border-blue-400',
    },
    {
      key: 'google-service-account',
      title: 'Google Service Account',
      description: 'Quản lý khóa JSON dùng chung cho Đồng bộ và Sao lưu Google Sheets.',
      path: '/settings/config/google-service-account',
      icon: <KeyRound className="w-6 h-6 text-indigo-600" />,
      iconWrap: 'bg-indigo-50 border-indigo-100',
      border: 'border-indigo-200/80',
      hoverBorder: 'hover:border-indigo-400',
    },
    {
      key: 'shift-handovers',
      title: handoverSettingsTitle,
      description: 'Chọn tài khoản trực và đặt giờ bắt đầu, kết thúc ca hằng ngày.',
      path: '/settings/config/shift-handovers',
      icon: <Moon className="w-6 h-6 text-indigo-600" />,
      iconWrap: 'bg-indigo-50 border-indigo-100',
      border: 'border-indigo-200/80',
      hoverBorder: 'hover:border-indigo-400',
    },
  ];

  return (
    <PageContainer>
      <PageHeader title="Cấu hình hệ thống" />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-4xl">
        {entries.map((entry) => (
          <button
            key={entry.key}
            type="button"
            onClick={() => navigate(entry.path)}
            className={`group text-left bg-surface rounded-2xl border ${entry.border} ${entry.hoverBorder} p-5 shadow-soft transition-all hover:shadow-md focus:outline-none focus:ring-2 focus:ring-primary/30`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 shadow-xs ${entry.iconWrap}`}
              >
                {entry.icon}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-extrabold text-text-primary flex items-center gap-1.5">
                  {entry.title}
                  <ChevronRight className="w-4 h-4 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-600" />
                </h3>
                <p className="text-xs text-text-secondary mt-1.5 leading-relaxed">{entry.description}</p>
              </div>
            </div>
          </button>
        ))}
      </div>
    </PageContainer>
  );
};

export const AutoAttendanceConfigPage: React.FC = () => {
  const navigate = useNavigate();
  return (
    <PageContainer>
      <PageHeader
        title="Điểm danh tự động"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/settings/config')}
            leftIcon={<ArrowLeft className="w-4 h-4" />}
          >
            Quay lại cấu hình
          </Button>
        }
      />
      <AutoAttendanceConfigCard />
    </PageContainer>
  );
};

export const GoogleServiceAccountConfigPage: React.FC = () => {
  const navigate = useNavigate();
  return (
    <PageContainer>
      <PageHeader
        title="Google Service Account"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/settings/config')}
            leftIcon={<ArrowLeft className="w-4 h-4" />}
          >
            Quay lại cấu hình
          </Button>
        }
      />
      <GoogleServiceAccountCard />
    </PageContainer>
  );
};

export const HandoverConfigPage: React.FC = () => {
  const navigate = useNavigate();
  return (
    <PageContainer>
      <PageHeader
        title={handoverSettingsTitle}
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/settings/config')}
            leftIcon={<ArrowLeft className="w-4 h-4" />}
          >
            Quay lại cấu hình
          </Button>
        }
      />
      <HandoverSettingsCard />
    </PageContainer>
  );
};

