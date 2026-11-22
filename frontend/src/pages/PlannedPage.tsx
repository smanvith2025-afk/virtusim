import { useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import type { PageDef } from '../app/pages';
import { Link } from '../app/router';
import { LabTransitionModal } from '../components/sequence/LabTransitionModal';
import { getLabTransitionByPath } from '../components/sequence/labTransitions';
import { LabSchematic } from '../components/site/LabSchematic';
import { Panel } from '../components/ui/Panel';
import { useEngine } from '../state/engineStore';

const STATUS_COLOR = { implemented: 'var(--st-ok)', partial: 'var(--cyan)', planned: 'var(--text-faint)' } as const;

/** Shown for laboratories whose engine modules are not implemented yet.
 *  Module status comes from the engine's /health endpoint, not from the UI. */
export function PlannedPage({ page }: { page: PageDef }) {
  const health = useEngine((s) => s.health);
  const [replayIntro, setReplayIntro] = useState(false);
  const relevant = new Set(page.modules);
  const labConfig = getLabTransitionByPath(page.path);

  return (
    <div className="stack planned-page">
      <div className="lab-banner">
        <div className="lab-banner-title">
          <div>
            <h1>
              {page.code} · {page.label}
            </h1>
            <div className="lab-banner-sub">{page.category}</div>
          </div>
        </div>
        <div className="lab-banner-controls">
          <span className="tag planned">Planned · {page.milestone}</span>
          <button
            type="button"
            className="btn-xs"
            onClick={() => setReplayIntro(true)}
            title={`Replay ${labConfig.introTitle} Introduction`}
          >
            <RotateCcw size={11} /> Replay Lab Intro
          </button>
          <Link to="/labs" className="btn-xs">
            <ArrowLeft size={11} /> Back to Catalogue
          </Link>
        </div>
      </div>

      <AnimatePresence>
        {replayIntro && (
          <LabTransitionModal
            key={`replay-${labConfig.id}`}
            labId={labConfig.id}
            onComplete={() => setReplayIntro(false)}
          />
        )}
      </AnimatePresence>

      <Panel title="Architectural Specification" tag={<span className="tag planned">planned · {page.milestone}</span>}>
        <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 16, alignItems: 'center' }}>
          <div style={{ border: '1px solid var(--line-strong)', borderRadius: 'var(--r-sm)', overflow: 'hidden' }}>
            <LabSchematic id={page.id} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p style={{ margin: 0, color: 'var(--text)', fontSize: 13 }}>{page.summary}</p>
            <ul className="lab-card-highlights" style={{ marginTop: 2 }}>
              {page.highlights.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
            <p className="dim" style={{ margin: '4px 0 0', fontSize: 12 }}>
              This laboratory is scheduled for milestone <span className="mono">{page.milestone}</span>. VIRTUSIM never
              displays placeholder or synthetic mock data as simulation engine output.
            </p>
          </div>
        </div>
      </Panel>

      <Panel title="Engine Module Readiness Registry" flush meta={<span>source: GET /api/v1/health</span>}>
        {!health ? (
          <div className="empty-row">Engine offline — module status unavailable.</div>
        ) : (
          <div className="module-list">
            {health.modules.map((m) => (
              <div key={m.name} style={{ background: relevant.has(m.name) ? 'var(--panel-2)' : undefined }}>
                <span className="state" style={{ color: STATUS_COLOR[m.status] }}>
                  <i style={{ background: STATUS_COLOR[m.status] }} />
                </span>
                <span className="mono">{m.name}</span>
                <span className="tag">{m.status === 'implemented' ? m.milestone : `${m.status} · ${m.milestone}`}</span>
                <span className="note">{m.note}</span>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
