import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, AlertTriangle, Database, RefreshCw, ShieldAlert, ShieldCheck, Trash2, Users } from 'lucide-react';
import { api, ApiError } from '../api/rest';
import type {
  AdminAuditLogRecord,
  AdminFeedbackRecord,
  AdminOverviewData,
  AdminSystemHealth,
  AuthUser,
  ExperimentRunRecord,
  ExperimentSummary,
  ExperimentVersionRecord,
} from '../api/types';
import { navigate } from '../app/router';
import { Panel } from '../components/ui/Panel';
import { useAuth } from '../state/authStore';

type AdminTab = 'overview' | 'users' | 'experiments' | 'analytics' | 'audit' | 'system';

export function AdminDashboardPage() {
  const user = useAuth((s) => s.user);
  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [userQuery, setUserQuery] = useState('');
  const [experiments, setExperiments] = useState<ExperimentSummary[]>([]);
  const [expFilters, setExpFilters] = useState({ userId: '', domain: '', status: '', date: '' });
  const [inspectedExp, setInspectedExp] = useState<{
    experiment: ExperimentSummary;
    runs: ExperimentRunRecord[];
    versions: ExperimentVersionRecord[];
  } | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRecord[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [feedback, setFeedback] = useState<AdminFeedbackRecord[]>([]);
  const [systemHealth, setSystemHealth] = useState<AdminSystemHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, us, ex, au, fb, sys] = await Promise.all([
        api.adminOverview(),
        api.adminUsers(userQuery),
        api.adminExperiments(expFilters),
        api.adminAuditLogs(actionFilter, 200),
        api.adminFeedback(),
        api.adminSystem(),
      ]);
      setOverview(ov);
      setUsers(us.users);
      setExperiments(ex.experiments);
      setAuditLogs(au.auditLogs);
      setFeedback(fb.feedback);
      setSystemHealth(sys);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === 'SUPER_ADMIN') {
      loadAll();
    }
  }, [user?.id, user?.role]);

  if (!user || user.role !== 'SUPER_ADMIN') {
    return (
      <div style={{ padding: 24, maxWidth: 560, margin: '40px auto' }}>
        <Panel title="403 Forbidden — Restricted Console" tag={<span className="tag red">SUPER_ADMIN Only</span>}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <ShieldAlert size={24} color="var(--red)" />
            <p style={{ margin: 0 }}>
              This platform administration console is strictly restricted to the bootstrapped Super Admin account.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn primary" onClick={() => navigate(user ? '/dashboard' : '/login')}>
              {user ? 'Return to My Dashboard' : 'Sign In'}
            </button>
          </div>
        </Panel>
      </div>
    );
  }

  const handleToggleUserStatus = async (target: AuthUser) => {
    const nextStatus = target.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    setError(null);
    try {
      await api.adminSetUserStatus(target.id, nextStatus);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  const handleInspectExp = async (id: number) => {
    setError(null);
    try {
      const detail = await api.adminGetExperiment(id);
      setInspectedExp(detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  const handleDeleteExp = async (id: number) => {
    setError(null);
    try {
      await api.adminDeleteExperiment(id);
      if (inspectedExp?.experiment.id === id) setInspectedExp(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  return (
    <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 19, display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={18} color="var(--cyan)" /> VIRTUSIM Super Admin Platform Console
          </h2>
          <div className="faint" style={{ fontSize: 12 }}>
            Signed in as {user.email} · Server {overview?.runtime.version ?? '-'} · Schema v{overview?.runtime.schemaVersion ?? '-'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn" onClick={loadAll} disabled={loading}>
            <RefreshCw size={13} /> Refresh Telemetry
          </button>
        </div>
      </div>

      {error && (
        <div style={{ padding: 10, borderRadius: 6, border: '1px solid var(--red)', color: 'var(--red)', fontSize: 13 }}>
          {error}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {(
          [
            ['overview', 'Platform Overview'],
            ['users', `Users (${users.length})`],
            ['experiments', `Experiments (${experiments.length})`],
            ['analytics', 'Domain Analytics'],
            ['audit', `Security & Audit Logs (${auditLogs.length})`],
            ['system', 'System Health & Feedback'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" className={tab === id ? 'btn primary' : 'btn'} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 12 }}>
            <Panel title="Total Users">
              <div className="mono" style={{ fontSize: 24, fontWeight: 700, color: 'var(--cyan)' }}>
                {overview?.analytics.totalUsers ?? 0}
              </div>
              <div className="faint" style={{ fontSize: 11 }}>
                {overview?.analytics.activeUsers ?? 0} active · {overview?.analytics.suspendedUsers ?? 0} suspended
              </div>
            </Panel>
            <Panel title="All Experiments">
              <div className="mono" style={{ fontSize: 24, fontWeight: 700 }}>
                {overview?.analytics.totalExperiments ?? 0}
              </div>
              <div className="faint" style={{ fontSize: 11 }}>
                {overview?.analytics.completedExperiments ?? 0} completed
              </div>
            </Panel>
            <Panel title="Execution Runs">
              <div className="mono" style={{ fontSize: 24, fontWeight: 700, color: 'var(--green)' }}>
                {overview?.analytics.totalRuns ?? 0}
              </div>
            </Panel>
            <Panel title="Live Sessions">
              <div className="mono" style={{ fontSize: 24, fontWeight: 700 }}>
                {overview?.runtime.activeWorkspaces ?? 0}
              </div>
              <div className="faint" style={{ fontSize: 11 }}>
                {overview?.runtime.activeWsConnections ?? 0} open WebSockets
              </div>
            </Panel>
            <Panel title="Audit Events">
              <div className="mono" style={{ fontSize: 24, fontWeight: 700 }}>
                {overview?.analytics.auditEventCount ?? 0}
              </div>
            </Panel>
            <Panel title="Security Denials">
              <div className="mono" style={{ fontSize: 24, fontWeight: 700, color: 'var(--red)' }}>
                {overview?.analytics.securityDeniedCount ?? 0}
              </div>
            </Panel>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 1fr) minmax(360px, 1.5fr)', gap: 16 }}>
            <Panel title="Experiments by Domain">
              {(overview?.analytics.domainUsage ?? []).length === 0 ? (
                <div className="empty-row">No domain usage recorded yet.</div>
              ) : (
                <div style={{ width: '100%', height: 220 }}>
                  <ResponsiveContainer>
                    <BarChart data={overview?.analytics.domainUsage ?? []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                      <XAxis dataKey="domain" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>

            <Panel title="Recent Platform Security & Audit Trail" flush>
              <table className="grid">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Resource</th>
                    <th>IP</th>
                  </tr>
                </thead>
                <tbody>
                  {(overview?.recentAuditLogs ?? []).map((a) => (
                    <tr key={a.id}>
                      <td className="mono faint">{a.createdAt}</td>
                      <td className="mono">{a.actorEmail || '-'}</td>
                      <td>
                        <span className="tag">{a.action}</span>
                      </td>
                      <td className="mono dim">
                        {a.resourceType}:{a.resourceId}
                      </td>
                      <td className="mono faint">{a.ipAddress}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          </div>
        </>
      )}

      {tab === 'users' && (
        <Panel
          title="Registered Users"
          flush
          meta={
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                placeholder="Filter by name or email..."
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                style={{
                  padding: '4px 8px',
                  borderRadius: 4,
                  border: '1px solid var(--border)',
                  background: 'var(--bg)',
                  color: 'var(--text-1)',
                  fontSize: 12,
                }}
              />
              <button type="button" className="btn-xs" onClick={loadAll}>
                Search
              </button>
            </div>
          }
        >
          <table className="grid">
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th className="num">Experiments</th>
                <th>Last Login</th>
                <th className="num">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="mono faint">#{u.id}</td>
                  <td>{u.fullName}</td>
                  <td className="mono">{u.email}</td>
                  <td>
                    <span className={u.role === 'SUPER_ADMIN' ? 'tag cyan' : 'tag'}>{u.role}</span>
                  </td>
                  <td>
                    <span className={u.status === 'ACTIVE' ? 'tag green' : 'tag red'}>{u.status}</span>
                  </td>
                  <td className="num mono">{u.experimentCount ?? 0}</td>
                  <td className="mono dim">{u.lastLoginAt || 'Never'}</td>
                  <td className="num">
                    {u.id !== user.id ? (
                      <button
                        type="button"
                        className={u.status === 'ACTIVE' ? 'btn-xs danger' : 'btn-xs'}
                        onClick={() => handleToggleUserStatus(u)}
                      >
                        <Users size={11} /> {u.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                      </button>
                    ) : (
                      <span className="faint" style={{ fontSize: 11 }}>
                        Current Admin
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      {tab === 'experiments' && (
        <>
          <Panel
            title="Platform Experiment Repository"
            flush
            meta={
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <input
                  type="text"
                  placeholder="User ID"
                  value={expFilters.userId}
                  onChange={(e) => setExpFilters({ ...expFilters, userId: e.target.value })}
                  style={{ width: 70, padding: '3px 6px', fontSize: 12, background: 'var(--bg)', color: 'var(--text-1)', border: '1px solid var(--border)', borderRadius: 4 }}
                />
                <input
                  type="text"
                  placeholder="Domain"
                  value={expFilters.domain}
                  onChange={(e) => setExpFilters({ ...expFilters, domain: e.target.value })}
                  style={{ width: 100, padding: '3px 6px', fontSize: 12, background: 'var(--bg)', color: 'var(--text-1)', border: '1px solid var(--border)', borderRadius: 4 }}
                />
                <input
                  type="text"
                  placeholder="Date YYYY-MM-DD"
                  value={expFilters.date}
                  onChange={(e) => setExpFilters({ ...expFilters, date: e.target.value })}
                  style={{ width: 120, padding: '3px 6px', fontSize: 12, background: 'var(--bg)', color: 'var(--text-1)', border: '1px solid var(--border)', borderRadius: 4 }}
                />
                <button type="button" className="btn-xs" onClick={loadAll}>
                  Apply Filters
                </button>
              </div>
            }
          >
            <table className="grid">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Owner</th>
                  <th>Name</th>
                  <th>Domain</th>
                  <th>Scheduler</th>
                  <th className="num">Seed</th>
                  <th>Status</th>
                  <th className="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {experiments.map((e) => (
                  <tr key={e.id}>
                    <td className="mono faint">#{e.id}</td>
                    <td className="mono dim">{e.ownerEmail || `uid:${e.ownerUserId ?? 'anon'}`}</td>
                    <td className="mono">{e.name}</td>
                    <td>
                      <span className="tag">{e.domain || 'scheduler'}</span>
                    </td>
                    <td>
                      <span className="tag cyan">{e.scheduler}</span>
                    </td>
                    <td className="num mono">{e.seed}</td>
                    <td className="mono dim">{e.status}</td>
                    <td className="num">
                      <span style={{ display: 'inline-flex', gap: 6 }}>
                        <button type="button" className="btn-xs" onClick={() => handleInspectExp(e.id)}>
                          Inspect
                        </button>
                        <button type="button" className="btn-xs danger" onClick={() => handleDeleteExp(e.id)}>
                          <Trash2 size={11} />
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>

          {inspectedExp && (
            <Panel
              title={`Admin Inspector: #${inspectedExp.experiment.id} (${inspectedExp.experiment.name})`}
              meta={
                <button type="button" className="btn-xs" onClick={() => setInspectedExp(null)}>
                  Close
                </button>
              }
            >
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
                <div>
                  <div className="faint" style={{ fontSize: 11, marginBottom: 4 }}>
                    RUN HISTORY ({inspectedExp.runs.length})
                  </div>
                  {inspectedExp.runs.map((r) => (
                    <div key={r.id} className="mono" style={{ fontSize: 11, padding: '4px 0', borderBottom: '1px solid var(--border)' }}>
                      Run #{r.runNumber} · {r.algorithm} · seed={r.seed} · digest={r.digest}
                    </div>
                  ))}
                </div>
                <div>
                  <div className="faint" style={{ fontSize: 11, marginBottom: 4 }}>
                    CONFIG VERSIONS ({inspectedExp.versions.length})
                  </div>
                  {inspectedExp.versions.map((v) => (
                    <div key={v.id} className="mono" style={{ fontSize: 11, padding: '4px 0', borderBottom: '1px solid var(--border)' }}>
                      v{v.versionNumber} · {v.notes} · {v.createdAt}
                    </div>
                  ))}
                </div>
              </div>
            </Panel>
          )}
        </>
      )}

      {tab === 'analytics' && (
        <Panel title="Domain Execution Breakdown">
          <table className="grid">
            <thead>
              <tr>
                <th>Domain</th>
                <th className="num">Experiments</th>
              </tr>
            </thead>
            <tbody>
              {(overview?.analytics.domainUsage ?? []).map((d) => (
                <tr key={d.domain}>
                  <td className="mono">{d.domain}</td>
                  <td className="num mono">{d.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      {tab === 'audit' && (
        <Panel
          title="Platform Security & Administration Audit Logs"
          flush
          meta={
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                placeholder="Filter by action..."
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                style={{ padding: '4px 8px', fontSize: 12, background: 'var(--bg)', color: 'var(--text-1)', border: '1px solid var(--border)', borderRadius: 4 }}
              />
              <button type="button" className="btn-xs" onClick={loadAll}>
                Filter
              </button>
            </div>
          }
        >
          <table className="grid">
            <thead>
              <tr>
                <th>ID</th>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Target</th>
                <th>Action</th>
                <th>Resource</th>
                <th>IP Address</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.map((a) => (
                <tr key={a.id}>
                  <td className="mono faint">#{a.id}</td>
                  <td className="mono faint">{a.createdAt}</td>
                  <td className="mono">{a.actorEmail || '-'}</td>
                  <td className="mono dim">{a.targetEmail || '-'}</td>
                  <td>
                    <span className="tag">{a.action}</span>
                  </td>
                  <td className="mono dim">
                    {a.resourceType}:{a.resourceId}
                  </td>
                  <td className="mono faint">{a.ipAddress}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      {tab === 'system' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
          <Panel title="Engine & SQLite Storage Health" tag={<span className="tag green">WAL Active</span>}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }} className="mono">
              <div>
                <Activity size={13} /> Engine Version: {systemHealth?.version ?? '-'}
              </div>
              <div>Schema Version: v{systemHealth?.schemaVersion ?? 0}</div>
              <div>
                <Database size={13} /> DB Size: {((systemHealth?.databaseSizeBytes ?? 0) / 1024).toFixed(1)} KiB
              </div>
              <div style={{ wordBreak: 'break-all' }}>DB Path: {systemHealth?.databasePath ?? '-'}</div>
              <div>Active Workspaces: {systemHealth?.activeWorkspaces ?? 0}</div>
              <div>Active WebSockets: {systemHealth?.activeWsConnections ?? 0}</div>
              <div>Uptime: {systemHealth?.uptimeSeconds ?? 0}s</div>
            </div>
          </Panel>

          <Panel title={`User Feedback & Bug Reports (${feedback.length})`} flush>
            {feedback.length === 0 ? (
              <div className="empty-row">No user feedback reports submitted yet.</div>
            ) : (
              <table className="grid">
                <thead>
                  <tr>
                    <th>Cat</th>
                    <th>Domain</th>
                    <th>Title</th>
                    <th>Submitted</th>
                  </tr>
                </thead>
                <tbody>
                  {feedback.map((f) => (
                    <tr key={f.id}>
                      <td>
                        <span className="tag">
                          <AlertTriangle size={10} /> {f.category}
                        </span>
                      </td>
                      <td className="mono">{f.domain}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{f.title}</div>
                        <div className="faint" style={{ fontSize: 11 }}>
                          {f.description}
                        </div>
                      </td>
                      <td className="mono faint">{f.createdAt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
