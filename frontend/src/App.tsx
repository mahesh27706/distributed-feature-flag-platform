import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Layout } from './components/Layout';
import { LoadingState } from './components/ui';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { AuthPage } from './pages/AuthPage';
import { FlagDetailPage } from './pages/FlagDetailPage';
import { FlagsPage } from './pages/FlagsPage';
import { GroupsPage } from './pages/GroupsPage';
import { OrgInsightsPage } from './pages/OrgInsightsPage';
import { ProjectInsightsPage } from './pages/ProjectInsightsPage';
import { SdkKeysWebhooksPage } from './pages/SdkKeysWebhooksPage';
import { TeamAuditPage } from './pages/TeamAuditPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: 1
    }
  }
});

export function AppRoutes() {
  const { user, authLoading } = useWorkspace();

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <LoadingState label="Restoring session..." />
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Navigate to="/org/insights" replace />} />
        <Route path="/org/insights" element={<OrgInsightsPage />} />
        <Route path="/projects/insights" element={<ProjectInsightsPage />} />
        <Route path="/flags" element={<FlagsPage />} />
        <Route path="/flags/:flagId" element={<FlagDetailPage />} />
        <Route path="/groups" element={<GroupsPage />} />
        <Route path="/sdk-keys" element={<SdkKeysWebhooksPage />} />
        <Route path="/team-audit" element={<TeamAuditPage />} />
        <Route path="*" element={<Navigate to="/org/insights" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <WorkspaceProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </WorkspaceProvider>
    </QueryClientProvider>
  );
}

export default App;
