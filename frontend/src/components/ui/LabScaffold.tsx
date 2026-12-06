import type { ReactNode } from 'react';
import { AlertTriangle, BookOpen, Compass, HelpCircle, Info, Sliders, Wrench } from 'lucide-react';
import { navigate } from '../../app/router';
import { findPageByPath } from '../../app/pages';

export type EduSectionTab = 'lab' | 'concepts' | 'advanced';

export function DomainBreadcrumb({ label, code }: { label: string; code?: string }) {
  return (
    <div className="breadcrumb-row">
      <button type="button" className="breadcrumb-link" onClick={() => navigate('/')}>
        Overview
      </button>
      <span aria-hidden>/</span>
      <button type="button" className="breadcrumb-link" onClick={() => navigate('/labs')}>
        Laboratories
      </button>
      <span aria-hidden>/</span>
      <span className="breadcrumb-current">{label}</span>
      {code && <span className="vs-pill vs-pill-violet" style={{ marginLeft: 4 }}>{code}</span>}
    </div>
  );
}

interface LabPageHeaderProps {
  title: string;
  code: string;
  subtitle: string;
  badge?: string;
  actions?: ReactNode;
  activeTab?: EduSectionTab;
  onTabChange?: (tab: EduSectionTab) => void;
  showTabs?: boolean;
}

export function LabPageHeader({
  title,
  code,
  subtitle,
  badge = 'PURE SIMULATION',
  actions,
  activeTab,
  onTabChange,
  showTabs = false,
}: LabPageHeaderProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <DomainBreadcrumb label={title} code={code} />
      <div className="lab-banner">
        <div>
          <div className="lab-banner-title">
            <h1>{title}</h1>
            <span className="vs-pill vs-pill-amber">{badge}</span>
          </div>
          <p className="lab-banner-sub">{subtitle}</p>
        </div>
        <div className="lab-banner-controls">
          {showTabs && activeTab && onTabChange && (
            <div className="edu-tabs" role="tablist" aria-label={`${title} sections`}>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'lab'}
                className={`edu-tab ${activeTab === 'lab' ? 'active' : ''}`}
                onClick={() => onTabChange('lab')}
              >
                <Compass size={14} /> Interactive Lab
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'concepts'}
                className={`edu-tab ${activeTab === 'concepts' ? 'active' : ''}`}
                onClick={() => onTabChange('concepts')}
              >
                <BookOpen size={14} /> Concepts &amp; Guide
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'advanced'}
                className={`edu-tab ${activeTab === 'advanced' ? 'active' : ''}`}
                onClick={() => onTabChange('advanced')}
              >
                <Sliders size={14} /> Advanced &amp; Logs
              </button>
            </div>
          )}
          {actions}
        </div>
      </div>
    </div>
  );
}

export interface ConceptCardItem {
  badge: string;
  title: string;
  body: string;
}

export function ConceptSectionGrid({
  items,
  title = 'How It Works & Key Concepts',
  subtitle = 'Structured conceptual walkthrough tied directly to the live C++17 simulation mechanics.',
}: {
  items: ConceptCardItem[];
  title?: string;
  subtitle?: string;
}) {
  return (
    <div className="vs-card" style={{ padding: 22, gap: 16 }}>
      <div>
        <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>{title}</div>
        <div style={{ fontSize: 13, color: 'var(--text-dim)', marginTop: 4 }}>{subtitle}</div>
      </div>
      <div className="edu-concept-grid">
        {items.map((item) => (
          <div className="edu-concept-card" key={item.title}>
            <span className="edu-step-badge">{item.badge}</span>
            <h3>{item.title}</h3>
            <p>{item.body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function EngineOfflineNotice({ link, detail }: { link: string; detail?: string }) {
  const page = findPageByPath(typeof window !== 'undefined' ? window.location.pathname : '/');
  return (
    <div className="vs-card" style={{ padding: 24, gap: 12, borderLeft: '4px solid var(--st-overloaded)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <AlertTriangle size={18} style={{ color: 'var(--st-overloaded)' }} />
        <h3 style={{ fontSize: 16 }}>
          {link === 'connecting' || link === 'reconnecting'
            ? 'Connecting to C++17 Simulation Engine...'
            : 'C++17 Simulation Engine Offline'}
        </h3>
        <span className="vs-pill vs-pill-amber" style={{ marginLeft: 'auto' }}>
          {link.toUpperCase()}
        </span>
      </div>
      <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-dim)', lineHeight: 1.6 }}>
        VIRTUSIM never fabricates live telemetry when disconnected from the deterministic C++ engine. Ensure{' '}
        <code>virtusim_server</code> is running on <code>127.0.0.1:18080</code>{detail ? ` (${detail})` : ''}.
      </p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 12, color: 'var(--text-faint)' }}>
        <Wrench size={14} /> Active Domain: {page?.label ?? 'Overview'} · Start backend server or use Overview educational guides while offline.
      </div>
    </div>
  );
}

export function ParamHint({
  label,
  hint,
  unit,
}: {
  label: string;
  hint: string;
  unit?: string;
}) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
      <span>{label}</span>
      {unit && <span className="faint mono" style={{ fontSize: 10 }}>({unit})</span>}
      <span
        title={hint}
        aria-label={hint}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          color: 'var(--cyan)',
          cursor: 'help',
          opacity: 0.85,
        }}
      >
        <HelpCircle size={12} />
      </span>
    </span>
  );
}

export function InsightBanner({
  title,
  summary,
  tone = 'info',
  badges,
}: {
  title: string;
  summary: string;
  tone?: 'info' | 'good' | 'warn';
  badges?: string[];
}) {
  const border =
    tone === 'good'
      ? 'var(--st-running)'
      : tone === 'warn'
        ? 'var(--st-overloaded)'
        : 'var(--cyan)';
  return (
    <div
      className="vs-card"
      style={{
        padding: '12px 16px',
        borderLeft: `4px solid ${border}`,
        gap: 6,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: 'var(--text)' }}>
          <Info size={14} style={{ color: border }} />
          <span>{title}</span>
        </div>
        {badges && badges.length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {badges.map((b) => (
              <span key={b} className="vs-pill vs-pill-cyan">
                {b}
              </span>
            ))}
          </div>
        )}
      </div>
      <div style={{ fontSize: 12.5, color: 'var(--text-dim)', lineHeight: 1.5 }}>{summary}</div>
    </div>
  );
}
