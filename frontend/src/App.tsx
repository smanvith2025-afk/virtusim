import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, X } from 'lucide-react';
import { PAGES, findPageByPath, type PageId } from './app/pages';
import { navigate, useLocation } from './app/router';
import { Inspector } from './components/chrome/Inspector';
import { Sidebar } from './components/chrome/Sidebar';
import { StatusBar } from './components/chrome/StatusBar';
import { LabTransitionModal } from './components/sequence/LabTransitionModal';
import type { LabTransitionId } from './components/sequence/labTransitions';
import { LaunchSequence } from './components/sequence/LaunchSequence';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { CommandCenter } from './pages/CommandCenter';
import { CpuVirtualizationLabWorkspace } from './pages/CpuVirtualizationLabWorkspace';
import { ExperimentsPage } from './pages/ExperimentsPage';
import { HostExplorerLab } from './pages/HostExplorerLab';
import { DocumentationHubPage, SettingsHubPage } from './pages/HubInfoPages';
import { LabSelectionScreen } from './pages/LabSelectionScreen';
import { MainHubCommandCenter } from './pages/MainHubCommandCenter';
import { MemoryVirtualizationLab } from './pages/MemoryVirtualizationLab';
import { NetworkLab } from './pages/NetworkLab';
import { PagingMemoryLab } from './pages/PagingMemoryLab';
import { SchedulerLab } from './pages/SchedulerLab';
import { SecurityCenterLab } from './pages/SecurityCenterLab';
import { StorageIoLab } from './pages/StorageIoLab';
import { VmMigrationLab } from './pages/VmMigrationLab';
import { VmWorkloadManager } from './pages/VmWorkloadManager';
import { AuthPage, ProfilePage } from './pages/AuthPages';
import { UserDashboardPage } from './pages/UserDashboardPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { authStore, useAuth } from './state/authStore';
import { engineStore, useEngine } from './state/engineStore';

const INTRO_SESSION_KEY = 'virtusim_intro_completed_v1';

export function App() {
  const { pathname } = useLocation();
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [labModal, setLabModal] = useState<LabTransitionId | null>(null);
  const snapshot = useEngine((s) => s.snapshot);
  const lastError = useEngine((s) => s.lastError);
  const authUser = useAuth((s) => s.user);
  const authRequired = useAuth((s) => s.authRequired);
  const authChecked = useAuth((s) => s.authChecked);

  // Show the 5-scene Launch Sequence on initial entry at '/'
  const [showIntro, setShowIntro] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (window.location.pathname !== '/' && window.location.pathname !== '') return false;
    return sessionStorage.getItem(INTRO_SESSION_KEY) !== '1';
  });

  useEffect(() => {
    void authStore.initAuth();
  }, []);

  const handleCompleteIntro = () => {
    sessionStorage.setItem(INTRO_SESSION_KEY, '1');
    setShowIntro(false);
  };

  const handleReplayIntro = () => {
    sessionStorage.removeItem(INTRO_SESSION_KEY);
    navigate('/');
    setShowIntro(true);
  };

  const cleanPath =
    pathname && pathname !== '/' && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname || '/';

  // Determine top-level view key matching original VIRTUSIM architecture (320ms transitions)
  const isHomeRoute = cleanPath === '/' || cleanPath === '' || cleanPath === '/overview' || cleanPath === '/command-center';
  const topViewKey =
    cleanPath === '/login'
      ? 'auth-login'
      : cleanPath === '/signup'
      ? 'auth-signup'
      : cleanPath === '/forgot-password'
      ? 'auth-forgot'
      : cleanPath === '/reset-password'
      ? 'auth-reset'
      : showIntro && (cleanPath === '/' || cleanPath === '' || cleanPath === '/overview')
      ? 'launch-sequence'
      : isHomeRoute
      ? 'main-hub'
      : cleanPath === '/labs'
      ? 'lab-selection'
      : authChecked && authRequired && !authUser && cleanPath !== '/documentation' && cleanPath !== '/settings'
      ? 'auth-login'
      : cleanPath === '/labs/cpu-virtualization'
      ? 'cpu-virt-workspace'
      : cleanPath === '/documentation'
      ? 'hub-docs'
      : cleanPath === '/settings'
      ? 'hub-settings'
      : cleanPath === '/dashboard'
      ? 'user-dashboard'
      : cleanPath === '/profile'
      ? 'user-profile'
      : cleanPath === '/admin'
      ? 'admin-console'
      : 'engineering-shell';

  const matchedPage = findPageByPath(cleanPath) ?? PAGES[0]!;
  const page: PageId = matchedPage.id;

  const handleNavigate = (nextId: PageId) => {
    const target = PAGES.find((p) => p.id === nextId);
    if (target) {
      navigate(target.path);
    }
  };

  const renderPage = () => {
    if (topViewKey === 'user-dashboard') return <UserDashboardPage />;
    if (topViewKey === 'user-profile') return <ProfilePage />;
    if (topViewKey === 'admin-console') return <AdminDashboardPage />;
    switch (page) {
      case 'command':
        return <CommandCenter />;
      case 'cpu3d':
        return <HostExplorerLab />;
      case 'vms':
        return <VmWorkloadManager />;
      case 'scheduler':
        return <SchedulerLab />;
      case 'analytics':
        return <AnalyticsPage />;
      case 'history':
        return <ExperimentsPage />;
      case 'memory':
        return (
          <MemoryVirtualizationLab
            snapshot={snapshot}
            onSnapshot={engineStore.applySnapshot}
            onError={(msg) => (msg ? engineStore.reportError('CLIENT', msg) : engineStore.clearError())}
            onReplayTransition={() => setLabModal('memory')}
          />
        );
      case 'paging':
        return <PagingMemoryLab />;
      case 'migration':
        return (
          <VmMigrationLab
            snapshot={snapshot}
            onSnapshot={engineStore.applySnapshot}
            onError={(msg) => (msg ? engineStore.reportError('CLIENT', msg) : engineStore.clearError())}
            onReplayTransition={() => setLabModal('migration')}
          />
        );
      case 'storage':
        return <StorageIoLab />;
      case 'network':
        return <NetworkLab />;
      case 'security':
        return (
          <SecurityCenterLab
            snapshot={snapshot}
            onSnapshot={engineStore.applySnapshot}
            onError={(msg) => (msg ? engineStore.reportError('CLIENT', msg) : engineStore.clearError())}
            onReplayTransition={() => setLabModal('security')}
          />
        );
      default:
        return <CommandCenter />;
    }
  };

  const renderTopView = () => {
    if (topViewKey === 'auth-login') return <AuthPage mode="login" />;
    if (topViewKey === 'auth-signup') return <AuthPage mode="signup" />;
    if (topViewKey === 'auth-forgot') return <AuthPage mode="forgot" />;
    if (topViewKey === 'auth-reset') return <AuthPage mode="reset" />;
    if (topViewKey === 'launch-sequence') {
      return <LaunchSequence onComplete={handleCompleteIntro} />;
    }
    if (topViewKey === 'main-hub') {
      return <MainHubCommandCenter onReplayIntro={handleReplayIntro} />;
    }
    if (topViewKey === 'lab-selection') {
      return <LabSelectionScreen onReplayIntro={handleReplayIntro} />;
    }
    if (topViewKey === 'cpu-virt-workspace') {
      return <CpuVirtualizationLabWorkspace />;
    }
    if (topViewKey === 'hub-docs') {
      return <DocumentationHubPage onReplayIntro={handleReplayIntro} />;
    }
    if (topViewKey === 'hub-settings') {
      return <SettingsHubPage onReplayIntro={handleReplayIntro} />;
    }
    return (
      <div className="shell">
        <Sidebar
          page={page}
          onNavigate={handleNavigate}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
          onReplayIntro={handleReplayIntro}
        />
        <StatusBar onOpenMobileNav={() => setMobileNavOpen(true)} />
        <main className="main">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${topViewKey}-${page}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            >
              {renderPage()}
            </motion.div>
          </AnimatePresence>
        </main>
        <Inspector open={inspectorOpen} onToggle={() => setInspectorOpen((o) => !o)} />
      </div>
    );
  };

  return (
    <>
      <AnimatePresence mode="wait">
        <motion.div
          key={topViewKey}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          style={{ width: '100%', minHeight: '100vh' }}
        >
          {renderTopView()}
        </motion.div>
      </AnimatePresence>
      <AnimatePresence>
        {lastError && (
          <motion.div
            key={`err-${lastError.at}`}
            role="alert"
            data-testid="global-error-banner"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
            style={{
              position: 'fixed',
              top: 14,
              right: 16,
              zIndex: 9999,
              maxWidth: 460,
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 10,
              background: 'var(--panel, #181c29)',
              border: '1px solid var(--st-error, #b84a4a)',
              boxShadow: '0 10px 28px rgba(0, 0, 0, 0.35)',
              color: 'var(--text, #eef2f6)',
              fontSize: 12.5,
            }}
          >
            <AlertTriangle size={15} style={{ color: 'var(--st-error, #b84a4a)', flexShrink: 0, marginTop: 1 }} />
            <div style={{ flex: 1, lineHeight: 1.4 }}>
              <strong className="mono" style={{ fontSize: 11, color: 'var(--st-error, #b84a4a)', marginRight: 6 }}>
                [{lastError.code}]
              </strong>
              <span>{lastError.message}</span>
            </div>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => engineStore.clearError()}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-dim, #9b97a4)',
                cursor: 'pointer',
                padding: 2,
                display: 'inline-flex',
              }}
            >
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {labModal && (
          <LabTransitionModal
            key={`global-modal-${labModal}`}
            labId={labModal}
            onComplete={() => setLabModal(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
