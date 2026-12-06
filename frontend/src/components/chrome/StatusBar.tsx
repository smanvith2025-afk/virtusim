import { useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { FastForward, Menu, Moon, Pause, Play, RotateCcw, Sparkles, StepForward, Sun } from 'lucide-react';
import { api } from '../../api/rest';
import { navigate, useLocation } from '../../app/router';
import { authStore, useAuth } from '../../state/authStore';
import { engineStore, useEngine } from '../../state/engineStore';
import { fmtMs } from '../../lib/format';
import { STATE_COLOR } from '../../theme/stateColors';
import { toggleThemeMode, useThemeMode } from '../../theme/themeMode';
import { LabTransitionModal } from '../sequence/LabTransitionModal';
import { getLabTransitionByPath } from '../sequence/labTransitions';

const LINK_COLOR = {
  online: STATE_COLOR.ok,
  connecting: STATE_COLOR.overloaded,
  reconnecting: STATE_COLOR.overloaded,
  offline: STATE_COLOR.error,
};

export function StatusBar({ onOpenMobileNav }: { onOpenMobileNav?: () => void }) {
  const { pathname } = useLocation();
  const themeMode = useThemeMode();
  const [replayLabIntro, setReplayLabIntro] = useState(false);
  const activeLabConfig = getLabTransitionByPath(pathname);
  const link = useEngine((s) => s.link);
  const linkDetail = useEngine((s) => s.linkDetail);
  const snap = useEngine((s) => s.snapshot);
  const authUser = useAuth((s) => s.user);
  const busy = useEngine((s) => s.busy);
  const dash = '—';
  const runState = snap ? (snap.run.state ?? snap.run.mode) : dash;
  const isRunning = runState === 'running';
  const simColor =
    runState === 'running'
      ? STATE_COLOR.executing
      : runState === 'paused'
      ? STATE_COLOR.overloaded
      : STATE_COLOR.idle;
  const q = snap?.config.schedulerConfig?.quantumTicks ?? 4;
  const disabled = busy || link !== 'online' || !snap;

  return (
    <header className="statusbar">
      {onOpenMobileNav && (
        <button
          type="button"
          className="mobile-menu-btn"
          onClick={onOpenMobileNav}
          aria-label="Open navigation menu"
          title="Open Navigation Menu"
        >
          <Menu size={16} />
        </button>
      )}

      <span
        className="badge-sim"
        title="Pure deterministic software simulation. No real hardware or hypervisor extensions (VT-x / AMD-V / KVM) are invoked."
      >
        SIMULATED · C++17
      </span>

      <div className="sb-cell" title={linkDetail}>
        <span className="k">Link</span>
        <span className="v">
          <i className="link-dot" style={{ background: LINK_COLOR[link], color: LINK_COLOR[link] }} />
          {link}
        </span>
      </div>

      <div className="sb-cell">
        <span className="k">State</span>
        <span className="v" style={{ color: simColor }}>
          <i className="link-dot" style={{ background: simColor, color: simColor }} />
          {runState}
        </span>
      </div>

      <div className="sb-cell">
        <span className="k">Tick</span>
        <span className="v" style={{ color: 'var(--brand)' }}>
          {snap ? `t${snap.clock.tick.toLocaleString('en-US')}` : dash}
        </span>
      </div>

      <div className="sb-cell">
        <span className="k">Sim Time</span>
        <span className="v">{snap ? fmtMs(snap.clock.timeUs) : dash}</span>
      </div>

      <div className="sb-cell">
        <span className="k">Seed</span>
        <span className="v">{snap ? snap.config.seed : dash}</span>
      </div>

      <div className="sb-cell">
        <span className="k">Scheduler</span>
        <span className="v" style={{ color: 'var(--brand)' }}>
          {snap
            ? `${snap.config.scheduler}${snap.config.scheduler === 'RoundRobin' ? ` (q=${q})` : ''}`
            : dash}
        </span>
      </div>

      <div className="sb-cell">
        <span className="k">Ctx Sw</span>
        <span className="v">{snap?.metrics ? snap.metrics.totalContextSwitches : dash}</span>
      </div>

      <div className="sb-spacer" />

      <div className="sb-actions" aria-label="Simulation transport and display">
        <button
          type="button"
          className="btn-xs primary"
          disabled={disabled}
          onClick={() => engineStore.exec(() => api.step(1))}
          title="Advance 1 logical tick"
        >
          <StepForward size={11} /> +1t
        </button>
        <button
          type="button"
          className="btn-xs"
          disabled={disabled}
          onClick={() => engineStore.exec(() => api.step(10))}
          title="Advance 10 logical ticks"
        >
          <FastForward size={11} /> +10t
        </button>
        {!isRunning ? (
          <button
            type="button"
            className="btn-xs primary"
            disabled={disabled}
            onClick={() => engineStore.exec(() => api.simulationControl(runState === 'paused' ? 'resume' : 'start'))}
            title="Start or resume continuous simulation stepping"
          >
            <Play size={11} /> {runState === 'paused' ? 'Resume' : 'Run'}
          </button>
        ) : (
          <button
            type="button"
            className="btn-xs"
            disabled={disabled}
            onClick={() => engineStore.exec(() => api.simulationControl('pause'))}
            title="Pause simulation"
          >
            <Pause size={11} /> Pause
          </button>
        )}
        <button
          type="button"
          className="btn-xs"
          disabled={disabled}
          onClick={() => engineStore.exec(() => api.loadPreset('default-lab', snap?.config.seed))}
          title="Load Dual-Host Contention Laboratory Preset"
        >
          <Sparkles size={11} /> Load Lab
        </button>
        <button
          type="button"
          className="btn-xs"
          onClick={() => setReplayLabIntro(true)}
          title={`Replay ${activeLabConfig.introTitle} Introduction`}
        >
          <RotateCcw size={11} /> Lab Intro
        </button>
        <button
          type="button"
          className="btn-xs"
          onClick={toggleThemeMode}
          aria-label={`Switch to ${themeMode === 'light' ? 'dark' : 'light'} theme`}
          title={`Switch to ${themeMode === 'light' ? 'Charcoal Dark' : 'Warm Off-White Light'} Theme`}
        >
          {themeMode === 'light' ? <Moon size={12} /> : <Sun size={12} />}
          <span>{themeMode === 'light' ? 'Dark' : 'Light'}</span>
        </button>

        {authUser ? (
          <>
            <button
              type="button"
              className="btn-xs"
              onClick={() => navigate(authUser.role === 'SUPER_ADMIN' ? '/admin' : '/dashboard')}
              title={`${authUser.email} (${authUser.role})`}
            >
              <span>{authUser.fullName}</span>
            </button>
            <button
              type="button"
              className="btn-xs"
              onClick={async () => {
                await authStore.logout();
                navigate('/login');
              }}
            >
              <span>Sign Out</span>
            </button>
          </>
        ) : (
          <button type="button" className="btn-xs" onClick={() => navigate('/login')}>
            <span>Sign In</span>
          </button>
        )}
      </div>

      <AnimatePresence>
        {replayLabIntro && (
          <LabTransitionModal
            key={`sb-replay-${activeLabConfig.id}`}
            labId={activeLabConfig.id}
            onComplete={() => setReplayLabIntro(false)}
          />
        )}
      </AnimatePresence>

      <div className="sb-cell" title="FNV-1a 64-bit state digest. Identical seed + command stream guarantees an identical digest.">
        <span className="k">Digest · #{snap?.lastSeq ?? 0}</span>
        <span className="v">{snap ? snap.digest : dash}</span>
      </div>
    </header>
  );
}
