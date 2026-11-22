import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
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
import { PlannedPage } from './pages/PlannedPage';
import { SchedulerLab } from './pages/SchedulerLab';
import { SecurityCenterLab } from './pages/SecurityCenterLab';
import { VmMigrationLab } from './pages/VmMigrationLab';
import { VmWorkloadManager } from './pages/VmWorkloadManager';
import { engineStore, startEngineLink, useEngine } from './state/engineStore';

const INTRO_SESSION_KEY = 'virtusim_intro_completed_v1';

export function App() {
  const { pathname } = useLocation();
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [labModal, setLabModal] = useState<LabTransitionId | null>(null);
  const snapshot = useEngine((s) => s.snapshot);

  // Show the 4-stage Launch Sequence (Screens 1 -> 2 -> 3 -> 4) on initial entry at '/'
  const [showIntro, setShowIntro] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (window.location.pathname !== '/' && window.location.pathname !== '') return false;
    return sessionStorage.getItem(INTRO_SESSION_KEY) !== '1';
  });

  useEffect(() => startEngineLink(), []);

  const handleCompleteIntro = () => {
    sessionStorage.setItem(INTRO_SESSION_KEY, '1');
    setShowIntro(false);
  };

  const handleReplayIntro = () => {
    sessionStorage.removeItem(INTRO_SESSION_KEY);
    navigate('/');
    setShowIntro(true);
  };

  // Determine top-level view key for smooth screen transitions (320ms fade/transform)
  const isHomeRoute = pathname === '/' || pathname === '' || pathname === '/command-center';
  const topViewKey =
    showIntro && (pathname === '/' || pathname === '')
      ? 'launch-sequence'
      : isHomeRoute
      ? 'main-hub'
      : pathname === '/labs'
      ? 'lab-selection'
      : pathname === '/labs/cpu-virtualization'
      ? 'cpu-virt-workspace'
      : pathname === '/documentation'
      ? 'hub-docs'
      : pathname === '/settings'
      ? 'hub-settings'
      : 'engineering-shell';

  const matchedPage = findPageByPath(pathname) ?? PAGES[0]!;
  const page: PageId = matchedPage.id;

  const handleNavigate = (nextId: PageId) => {
    const target = PAGES.find((p) => p.id === nextId);
    if (target) {
      navigate(target.path);
    }
  };

  const renderPage = () => {
    if (matchedPage.milestone) return <PlannedPage page={matchedPage} />;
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
      case 'migration':
        return (
          <VmMigrationLab
            snapshot={snapshot}
            onSnapshot={engineStore.applySnapshot}
            onError={(msg) => (msg ? engineStore.reportError('CLIENT', msg) : engineStore.clearError())}
            onReplayTransition={() => setLabModal('migration')}
          />
        );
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
        <Sidebar page={page} onNavigate={handleNavigate} />
        <StatusBar />
        <main className="main">
          <AnimatePresence mode="wait">
            <motion.div
              key={page}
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
          style={{ width: '100vw', height: '100vh', overflow: 'hidden' }}
        >
          {renderTopView()}
        </motion.div>
      </AnimatePresence>
      {labModal && (
        <LabTransitionModal
          labId={labModal}
          onComplete={() => setLabModal(null)}
        />
      )}
    </>
  );
}
