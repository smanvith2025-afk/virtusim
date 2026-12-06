import { useState, type FormEvent } from 'react';
import { ArrowLeft, KeyRound, Lock, Mail, MessageSquarePlus, ShieldCheck, UserCheck, UserPlus } from 'lucide-react';
import { api, ApiError } from '../api/rest';
import { Link, navigate } from '../app/router';
import { authStore, useAuth } from '../state/authStore';
import { Panel } from '../components/ui/Panel';

export function AuthPage({ mode }: { mode: 'login' | 'signup' | 'forgot' | 'reset' }) {
  const loading = useAuth((s) => s.loading);
  const storeError = useAuth((s) => s.error);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetToken, setResetToken] = useState(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('token') ?? '' : '',
  );
  const [localError, setLocalError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [devToken, setDevToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const errMsg = localError || storeError;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setInfoMsg(null);
    setDevToken(null);
    authStore.clearError();

    if (mode === 'login') {
      const r = await authStore.login(email, password);
      if (r.ok && r.user) {
        navigate(r.user.role === 'SUPER_ADMIN' ? '/admin' : '/dashboard');
      }
      return;
    }

    if (mode === 'signup') {
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match');
        return;
      }
      const r = await authStore.signup(fullName, email, password, confirmPassword);
      if (r.ok) {
        navigate('/dashboard');
      }
      return;
    }

    if (mode === 'forgot') {
      setSubmitting(true);
      try {
        const res = await api.authForgotPassword(email);
        setInfoMsg(res.message || 'If the email is registered, a password reset link has been issued.');
        if (res.devResetToken) setDevToken(res.devResetToken);
      } catch (err) {
        setLocalError(err instanceof ApiError ? err.message : String(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'reset') {
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match');
        return;
      }
      setSubmitting(true);
      try {
        const res = await api.authResetPassword({ token: resetToken.trim(), newPassword: password, confirmPassword });
        setInfoMsg(res.message || 'Password updated cleanly. You may now sign in.');
      } catch (err) {
        setLocalError(err instanceof ApiError ? err.message : String(err));
      } finally {
        setSubmitting(false);
      }
    }
  };

  return (
    <div style={{ maxWidth: 460, margin: '48px auto', padding: '0 20px' }}>
      <div style={{ marginBottom: 16 }}>
        <Link to="/" className="btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <ArrowLeft size={14} /> Back to VIRTUSIM Hub
        </Link>
      </div>

      <Panel
        title={
          mode === 'login'
            ? 'Sign In to VIRTUSIM'
            : mode === 'signup'
              ? 'Create Researcher Account'
              : mode === 'forgot'
                ? 'Password Recovery'
                : 'Complete Password Reset'
        }
        tag={<span className="tag cyan">Argon2id + HttpOnly</span>}
      >
        <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {errMsg && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 6,
                border: '1px solid var(--red)',
                background: 'rgba(239,68,68,0.08)',
                color: 'var(--red)',
                fontSize: 13,
              }}
            >
              {errMsg}
            </div>
          )}

          {infoMsg && (
            <div
              role="status"
              style={{
                padding: '10px 12px',
                borderRadius: 6,
                border: '1px solid var(--green)',
                background: 'rgba(16,185,129,0.08)',
                color: 'var(--green)',
                fontSize: 13,
              }}
            >
              <div>{infoMsg}</div>
              {devToken && (
                <div style={{ marginTop: 8 }}>
                  <div className="faint" style={{ fontSize: 11 }}>
                    Local dev reset token preview:
                  </div>
                  <code className="mono" style={{ fontSize: 11, wordBreak: 'break-all' }}>
                    {devToken}
                  </code>
                  <div style={{ marginTop: 6 }}>
                    <button
                      type="button"
                      className="btn-xs"
                      onClick={() => navigate(`/reset-password?token=${encodeURIComponent(devToken)}`)}
                    >
                      Continue to Reset Form
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {mode === 'signup' && (
            <label className="field">
              <span>Full Name</span>
              <input
                type="text"
                required
                minLength={2}
                placeholder="Ada Lovelace"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </label>
          )}

          {(mode === 'login' || mode === 'signup' || mode === 'forgot') && (
            <label className="field">
              <span>Email Address</span>
              <input
                type="email"
                required
                placeholder="researcher@university.edu"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          )}

          {mode === 'reset' && (
            <label className="field">
              <span>Reset Token</span>
              <input
                type="text"
                required
                placeholder="Paste reset token"
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
              />
            </label>
          )}

          {(mode === 'login' || mode === 'signup' || mode === 'reset') && (
            <label className="field">
              <span>{mode === 'reset' ? 'New Password (min 8 chars)' : 'Password'}</span>
              <input
                type="password"
                required
                minLength={mode === 'login' ? 1 : 8}
                placeholder="••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}

          {(mode === 'signup' || mode === 'reset') && (
            <label className="field">
              <span>Confirm Password</span>
              <input
                type="password"
                required
                minLength={8}
                placeholder="••••••••••••"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </label>
          )}

          <button type="submit" className="btn primary" disabled={loading || submitting} style={{ justifyContent: 'center' }}>
            {mode === 'login' && (
              <>
                <Lock size={14} /> {loading ? 'Signing in...' : 'Sign In'}
              </>
            )}
            {mode === 'signup' && (
              <>
                <UserPlus size={14} /> {loading ? 'Creating Account...' : 'Create Account'}
              </>
            )}
            {mode === 'forgot' && (
              <>
                <Mail size={14} /> {submitting ? 'Requesting...' : 'Send Reset Instructions'}
              </>
            )}
            {mode === 'reset' && (
              <>
                <KeyRound size={14} /> {submitting ? 'Resetting...' : 'Reset Password'}
              </>
            )}
          </button>

          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: 12, marginTop: 4 }}>
            {mode === 'login' ? (
              <>
                <Link to="/signup">Need an account? Sign up</Link>
                <Link to="/forgot-password">Forgot password?</Link>
              </>
            ) : (
              <>
                <Link to="/login">Already registered? Sign in</Link>
                {mode === 'forgot' && <Link to="/reset-password">Have a reset token?</Link>}
              </>
            )}
          </div>
        </form>
      </Panel>
    </div>
  );
}

export function ProfilePage() {
  const user = useAuth((s) => s.user);
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fbCategory, setFbCategory] = useState('bug');
  const [fbDomain, setFbDomain] = useState('scheduler');
  const [fbTitle, setFbTitle] = useState('');
  const [fbDesc, setFbDesc] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!user) {
    return (
      <div style={{ padding: 24 }}>
        <Panel title="Account Profile" tag={<span className="tag amber">Sign in required</span>}>
          <p className="dim">Please sign in to manage your profile and credentials.</p>
          <button type="button" className="btn primary" onClick={() => navigate('/login')}>
            Go to Sign In
          </button>
        </Panel>
      </div>
    );
  }

  const handleProfileSave = async (e: FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await api.authUpdateProfile(fullName);
      authStore.setUser(res.user);
      setStatusMsg('Profile updated.');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : String(err));
    }
  };

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setErrorMsg(null);
    if (newPassword !== confirmPassword) {
      setErrorMsg('New passwords do not match');
      return;
    }
    try {
      const res = await api.authChangePassword({ currentPassword, newPassword, confirmPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setStatusMsg(res.message || 'Password updated; other sessions revoked.');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : String(err));
    }
  };

  const handleFeedback = async (e: FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      await api.submitFeedback({
        category: fbCategory,
        domain: fbDomain,
        title: fbTitle,
        description: fbDesc,
        repro: { route: window.location.pathname, userAgent: navigator.userAgent },
      });
      setFbTitle('');
      setFbDesc('');
      setStatusMsg('Feedback recorded for the platform team.');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : String(err));
    }
  };

  return (
    <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18 }}>Account Profile & Security</h2>
          <div className="faint" style={{ fontSize: 12 }}>
            {user.email} · Role: <strong>{user.role}</strong> · Status: <strong>{user.status}</strong>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn" onClick={() => navigate('/dashboard')}>
            My Dashboard
          </button>
          {user.role === 'SUPER_ADMIN' && (
            <button type="button" className="btn primary" onClick={() => navigate('/admin')}>
              <ShieldCheck size={14} /> Super Admin Console
            </button>
          )}
        </div>
      </div>

      {statusMsg && (
        <div style={{ padding: 10, borderRadius: 6, border: '1px solid var(--green)', color: 'var(--green)', fontSize: 13 }}>
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div style={{ padding: 10, borderRadius: 6, border: '1px solid var(--red)', color: 'var(--red)', fontSize: 13 }}>
          {errorMsg}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <Panel title="Identity Details" tag={<span className="tag cyan">{user.role}</span>}>
          <form onSubmit={handleProfileSave} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="field">
              <span>Full Name</span>
              <input type="text" required minLength={2} value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </label>
            <label className="field">
              <span>Email</span>
              <input type="email" disabled value={user.email} />
            </label>
            <button type="submit" className="btn primary">
              <UserCheck size={14} /> Update Profile
            </button>
          </form>
        </Panel>

        <Panel title="Change Password" tag={<span className="tag">Revokes other sessions</span>}>
          <form onSubmit={handlePasswordChange} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="field">
              <span>Current Password</span>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </label>
            <label className="field">
              <span>New Password (min 8 chars)</span>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </label>
            <label className="field">
              <span>Confirm New Password</span>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </label>
            <button type="submit" className="btn primary">
              <KeyRound size={14} /> Update Password
            </button>
          </form>
        </Panel>
      </div>

      <Panel title="Submit Lab Feedback or Bug Report" tag={<span className="tag">Tracked in Admin Console</span>}>
        <form onSubmit={handleFeedback} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <label className="field">
            <span>Category</span>
            <select value={fbCategory} onChange={(e) => setFbCategory(e.target.value)}>
              <option value="bug">Bug Report</option>
              <option value="accuracy">Simulation Accuracy</option>
              <option value="feature">Feature Request</option>
            </select>
          </label>
          <label className="field">
            <span>Lab Domain</span>
            <select value={fbDomain} onChange={(e) => setFbDomain(e.target.value)}>
              <option value="scheduler">CPU Scheduling</option>
              <option value="memory">Memory & EPT</option>
              <option value="paging">Paging & Reclamation</option>
              <option value="migration">Live Migration</option>
              <option value="storage">Storage I/O</option>
              <option value="network">Virtual Networking</option>
              <option value="security">Security & Isolation</option>
              <option value="general">Platform / UI</option>
            </select>
          </label>
          <label className="field" style={{ gridColumn: '1 / -1' }}>
            <span>Title</span>
            <input type="text" required value={fbTitle} onChange={(e) => setFbTitle(e.target.value)} placeholder="Concise summary" />
          </label>
          <label className="field" style={{ gridColumn: '1 / -1' }}>
            <span>Description</span>
            <textarea
              required
              rows={3}
              value={fbDesc}
              onChange={(e) => setFbDesc(e.target.value)}
              placeholder="Expected behavior, observed output, and seed/parameters..."
              style={{
                background: 'var(--bg)',
                color: 'var(--text-1)',
                border: '1px solid var(--border)',
                borderRadius: 6,
                padding: 8,
                fontFamily: 'inherit',
              }}
            />
          </label>
          <div style={{ gridColumn: '1 / -1' }}>
            <button type="submit" className="btn primary">
              <MessageSquarePlus size={14} /> Submit Feedback
            </button>
          </div>
        </form>
      </Panel>
    </div>
  );
}
