import React from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { PageContainer } from '../../../components/common/PageContainer';
import { GoogleSheetSyncPanel } from '../components/GoogleSheetSyncPanel';

export const DataSyncPage: React.FC = () => {
  const [params] = useSearchParams();
  const tab = params.get('tab');
  if (tab === 'connection' || tab === 'mapping') return <Navigate to="/data-sync" replace />;

  return (
    <PageContainer>
      <GoogleSheetSyncPanel />
    </PageContainer>
  );
};
