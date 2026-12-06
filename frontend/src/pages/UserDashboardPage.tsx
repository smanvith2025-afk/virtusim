import { useEffect, useMemo, useState } from 'react';
import { Copy, FolderOpen, Play, Plus, RefreshCw, Star, Trash2 } from 'lucide-react';
import { api, ApiError } from '../api/rest';
import type { ExperimentSummary, UserDashboardData } from '../api/types';
import { PAGES } from '../app/pages';
import { navigate } from '../app/router';
import { Panel } from '../components/ui/Panel';
import { useAuth } from '../state/authStore';
import { engineStore } from '../state/engineStore';

export function UserDashboardPage() {
  const user = useAuth((s) => s.user);
  const [data, setData] = useState<UserDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [domainFilter, setDomainFilter] = useState('all');
  const [busyId, setBusyId] = useState<number | null>(null);

  const loadDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDashboard();
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      loadDashboard();
    } else {
      setLoading(false);
    }
  }, [user?.id]);

  const favouriteSet = useMemo(() => new Set(data?.preferences?.favouriteLabs ?? []), [data]);

  const filteredExperiments = useMemo(() => {
    const list = data?.experiments ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((exp) => {
      if (domainFilter !== 'all' && (exp.domain || 'scheduler') !== domainFilter) return false;
      if (!q) return true;
      return (
        exp.name.toLowerCase().includes(q) ||
        (exp.description ?? '').toLowerCase().includes(q) ||
        exp.scheduler.toLowerCase().includes(q)
      );
    });
  }, [data, search, domainFilter]);

  const toggleFavourite = async (labId: string) => {
    if (!data) return;
    const next = new Set(data.preferences.favouriteLabs);
    if (next.has(labId)) next.delete(labId);
    else next.add(labId);
    const updated = Array.from(next);
    try {
      const res = await api.updateUserPreferences({ favouriteLabs: updated });
      setData({ ...data, preferences: res.preferences });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  const handleReopen = async (exp: ExperimentSummary) => {
    setBusyId(exp.id);
    setError(null);
    try {
      const res = await api.reopenExperiment(exp.id);
      engineStore.applySnapshot(res.state);
      navigate('/labs/command-center');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleDuplicate = async (exp: ExperimentSummary) => {
    setBusyId(exp.id);
    setError(null);
    try {
      await api.duplicateExperiment(exp.id, { name: `${exp.name}-copy-${Date.now() % 1000}` });
      await loadDashboard();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (exp: ExperimentSummary) => {
    setBusyId(exp.id);
    setError(null);
    try {
      await api.deleteExperiment(exp.id);
      await loadDashboard();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  if (!user) {
    return (
      <div style={{ padding: 24 }}>
        <Panel title="Personal Workspace Dashboard" tag={<span className="tag amber">Authentication Required</span>}>
          <p className="dim">Sign in to access your isolated simulation engine, saved experiments, and favourites.</p>
          <button type="button" className="btn primary" onClick={() => navigate('/login')}>
            Sign In
          </button>
        </Panel>
      </div>
    );
  }

  return (
    <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 19 }}>Welcome back, {user.fullName}</h2>
          <div className="faint" style={{ fontSize: 12 }}>
            Isolated User Workspace · {user.email} · Persisted in SQLite WAL
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={loadDashboard} disabled={loading}>
            <RefreshCw size={13} /> Refresh
          </button>
          <button type="button" className="btn primary" onClick={() => navigate('/labs/command-center')}>
            <Plus size={13} /> New Simulation
          </button>
        </div>
      </div>

      {error && (
        <div style={{ padding: 10, borderRadius: 6, border: '1px solid var(--red)', color: 'var(--red)', fontSize: 13 }}>
          {error}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
        <Panel title="Saved Experiments">
          <div className="mono" style={{ fontSize: 26, fontWeight: 700, color: 'var(--cyan)' }}>
            {data?.stats.totalExperiments ?? 0}
          </div>
        </Panel>
        <Panel title="Completed Runs">
          <div className="mono" style={{ fontSize: 26, fontWeight: 700, color: 'var(--green)' }}>
            {data?.stats.completedExperiments ?? 0}
          </div>
        </Panel>
        <Panel title="Total Executions">
          <div className="mono" style={{ fontSize: 26, fontWeight: 700 }}>
            {data?.stats.totalRuns ?? 0}
          </div>
        </Panel>
        <Panel title="Favourite Labs">
          <div className="mono" style={{ fontSize: 26, fontWeight: 700, color: '#f59e0b' }}>
            {favouriteSet.size}
          </div>
        </Panel>
      </div>

      <Panel title="Virtualization Laboratories" tag={<span className="tag">Pin favourites to your workspace</span>}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
          {PAGES.filter((p) => p.id !== 'analytics' && p.id !== 'history').map((lab) => {
            const fav = favouriteSet.has(lab.id);
            return (
              <div
                key={lab.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: '10px 12px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  background: fav ? 'rgba(6, 182, 212, 0.06)' : 'transparent',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{lab.shortLabel}</div>
                  <div className="faint mono" style={{ fontSize: 10 }}>
                    {lab.code}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className="btn-xs"
                    aria-label={`Toggle favourite ${lab.shortLabel}`}
                    onClick={() => toggleFavourite(lab.id)}
                    style={{ color: fav ? '#f59e0b' : undefined }}
                    title={fav ? 'Remove from favourites' : 'Add to favourites'}
                  >
                    <Star size={12} fill={fav ? '#f59e0b' : 'none'} />
                  </button>
                  <button type="button" className="btn-xs" onClick={() => navigate(lab.path)} title="Open Lab">
                    <Play size={11} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </Panel>

      <Panel
        title="My Experiment Repository"
        flush
        meta={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              type="text"
              placeholder="Search experiments..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                padding: '4px 8px',
                borderRadius: 4,
                border: '1px solid var(--border)',
                background: 'var(--bg)',
                color: 'var(--text-1)',
                fontSize: 12,
              }}
            />
            <select
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value)}
              style={{
                padding: '4px 8px',
                borderRadius: 4,
                border: '1px solid var(--border)',
                background: 'var(--bg)',
                color: 'var(--text-1)',
                fontSize: 12,
              }}
            >
              <option value="all">All domains</option>
              <option value="scheduler">Scheduler</option>
              <option value="memory">Memory</option>
              <option value="paging">Paging</option>
              <option value="migration">Migration</option>
              <option value="storage">Storage</option>
              <option value="network">Network</option>
              <option value="security">Security</option>
            </select>
          </div>
        }
      >
        {filteredExperiments.length === 0 ? (
          <div className="empty-row">No experiments match your filter yet. Run a simulation in any lab and click Save!</div>
        ) : (
          <table className="grid">
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Domain</th>
                <th>Scheduler</th>
                <th className="num">Ver</th>
                <th className="num">Seed</th>
                <th>Status</th>
                <th>Created</th>
                <th className="num">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredExperiments.map((exp) => (
                <tr key={exp.id}>
                  <td className="mono faint">#{exp.id}</td>
                  <td>
                    <div className="mono" style={{ fontWeight: 600 }}>
                      {exp.name}
                    </div>
                    {exp.description && (
                      <div className="faint" style={{ fontSize: 11 }}>
                        {exp.description}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className="tag">{exp.domain || 'scheduler'}</span>
                  </td>
                  <td>
                    <span className="tag cyan">{exp.scheduler}</span>
                  </td>
                  <td className="num mono">v{exp.versionNumber ?? 1}</td>
                  <td className="num mono">{exp.seed}</td>
                  <td className="mono dim">{exp.status}</td>
                  <td className="mono dim">{exp.createdAt}</td>
                  <td className="num">
                    <span style={{ display: 'inline-flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn-xs"
                        disabled={busyId === exp.id}
                        onClick={() => handleReopen(exp)}
                        title="Load this experiment into live workspace"
                      >
                        <FolderOpen size={11} /> Reopen
                      </button>
                      <button
                        type="button"
                        className="btn-xs"
                        disabled={busyId === exp.id}
                        onClick={() => handleDuplicate(exp)}
                        title="Duplicate experiment"
                      >
                        <Copy size={11} /> Duplicate
                      </button>
                      <button
                        type="button"
                        className="btn-xs"
                        onClick={() => navigate('/labs/experiments')}
                        title="Open Experiment History & Runs"
                      >
                        History
                      </button>
                      <button
                        type="button"
                        className="btn-xs danger"
                        disabled={busyId === exp.id}
                        onClick={() => handleDelete(exp)}
                        title="Delete experiment"
                      >
                        <Trash2 size={11} />
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
