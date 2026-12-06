// Live Multi-User Authentication, Engine/WS Isolation, IDOR, RBAC & Restart Persistence E2E
// Usage:
//   node tests/e2e/multiuser_auth_isolation.mjs --phase pre  --api http://127.0.0.1:18086 --ui http://127.0.0.1:5174 --admin-email ... --admin-pass ...
//   node tests/e2e/multiuser_auth_isolation.mjs --phase post --api http://127.0.0.1:18086 --ui http://127.0.0.1:5174
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function arg(name, def) {
  const idx = process.argv.indexOf(name);
  return idx !== -1 && idx + 1 < process.argv.length ? process.argv[idx + 1] : def;
}

const PHASE = arg('--phase', 'pre');
const API = arg('--api', 'http://127.0.0.1:18086').replace(/\/$/, '');
const UI = arg('--ui', 'http://127.0.0.1:5174').replace(/\/$/, '');
const ADMIN_EMAIL = arg('--admin-email', 'superadmin@virtusim.local');
const ADMIN_PASS = arg('--admin-pass', 'SuperAdmin!Test2026');
const STATE_FILE = path.join(os.tmpdir(), 'virtusim-e2e-multiuser-state.json');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const CDP_PORT = 9249;

let passed = 0;
let failed = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(cond, name, detail = '') {
  if (cond) {
    console.log(`  PASS  ${name}`);
    passed++;
  } else {
    console.error(`  FAIL  ${name}${detail ? ` :: ${detail}` : ''}`);
    failed++;
  }
}

class UserClient {
  constructor(label) {
    this.label = label;
    this.cookie = '';
    this.csrfToken = '';
  }

  async req(method, p, body, { sendCsrf = true } = {}) {
    const headers = {};
    if (this.cookie) headers['Cookie'] = this.cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && sendCsrf && this.csrfToken) headers['X-CSRF-Token'] = this.csrfToken;

    const res = await fetch(`${API}${p}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const m = setCookie.match(/virtusim_session=([^;]+)/);
      if (m) {
        this.cookie = m[1] ? `virtusim_session=${m[1]}` : '';
      }
      if (/Max-Age=0/i.test(setCookie)) this.cookie = '';
    }
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    if (json && typeof json.csrfToken === 'string') this.csrfToken = json.csrfToken;
    return { status: res.status, json, headers: res.headers, rawSetCookie: setCookie };
  }
}

function assertNoSecretLeak(obj, label) {
  const s = JSON.stringify(obj ?? {});
  const leaked = /passwordHash|password_hash|rawSessionToken|tokenHash|token_hash|\$argon2id\$/i.test(s);
  check(!leaked, `Zero secret/hash leak in ${label}`);
}

class CdpSession {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.exceptions = [];
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.exceptions.push(msg.params?.exceptionDetails?.text ?? 'JS exception');
      }
    });
  }
  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }
  async evalIn(sessionId, expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sessionId);
    return r?.result?.value;
  }
  close() {
    this.ws.close();
  }
}

async function runBrowserChecks(aliceCreds, bobCreds) {
  if (!existsSync(CHROME)) {
    console.log('  SKIP  Chrome executable missing for browser checks');
    return;
  }
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'vs-mu-cdp-'));
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu-sandbox',
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'ignore'] },
  );

  try {
    let browserWsUrl = null;
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
        const j = await r.json();
        browserWsUrl = j.webSocketDebuggerUrl;
        break;
      } catch {
        await sleep(200);
      }
    }
    check(Boolean(browserWsUrl), 'CDP: Chrome DevTools Protocol connected cleanly');
    const cdp = new CdpSession(browserWsUrl);
    await cdp.connect();

    const ctxA = (await cdp.send('Target.createBrowserContext')).browserContextId;
    const ctxB = (await cdp.send('Target.createBrowserContext')).browserContextId;
    const tgtA = (await cdp.send('Target.createTarget', { url: `${UI}/login`, browserContextId: ctxA })).targetId;
    const tgtB = (await cdp.send('Target.createTarget', { url: `${UI}/login`, browserContextId: ctxB })).targetId;

    const sessA = (await cdp.send('Target.attachToTarget', { targetId: tgtA, flatten: true })).sessionId;
    const sessB = (await cdp.send('Target.attachToTarget', { targetId: tgtB, flatten: true })).sessionId;
    await cdp.send('Runtime.enable', {}, sessA);
    await cdp.send('Runtime.enable', {}, sessB);
    await sleep(1400);

    const loginInTab = async (sessionId, email, password) => {
      return cdp.evalIn(
        sessionId,
        `(async () => {
          let emailInp = null, passInp = null, btn = null;
          for (let i = 0; i < 50; i++) {
            emailInp = document.querySelector('input[type="email"]');
            passInp = document.querySelector('input[type="password"]');
            btn = document.querySelector('button[type="submit"]');
            if (emailInp && passInp && btn && !btn.disabled) break;
            await new Promise(r => setTimeout(r, 150));
          }
          if (!emailInp || !passInp || !btn) return { ok: false, reason: 'missing form inputs' };
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(emailInp, ${JSON.stringify(email)});
          emailInp.dispatchEvent(new Event('input', { bubbles: true }));
          setter.call(passInp, ${JSON.stringify(password)});
          passInp.dispatchEvent(new Event('input', { bubbles: true }));
          btn.click();
          for (let i = 0; i < 30; i++) {
            await new Promise(r => setTimeout(r, 150));
            if (location.pathname !== '/login') return { ok: true, path: location.pathname, text: document.body.innerText.slice(0, 300) };
          }
          return { ok: false, reason: 'stayed on login', text: document.body.innerText.slice(0, 300) };
        })()`,
      );
    };

    const resA = await loginInTab(sessA, aliceCreds.email, aliceCreds.password);
    const resB = await loginInTab(sessB, bobCreds.email, bobCreds.password);
    check(resA?.ok && resA.path === '/dashboard', 'Browser Context A: Alice logs in via /login & lands on /dashboard', JSON.stringify(resA));
    check(resB?.ok && resB.path === '/dashboard', 'Browser Context B: Bob logs in via /login & lands on /dashboard', JSON.stringify(resB));

    // Confirm Bob stays isolated on /labs/command-center and sees 403 Forbidden on /admin
    const adminBlock = await cdp.evalIn(
      sessB,
      `(async () => {
        history.pushState({}, '', '/admin');
        window.dispatchEvent(new Event('virtusim:route-change'));
        await new Promise(r => setTimeout(r, 400));
        return document.body.innerText;
      })()`,
    );
    check(/403 Forbidden/i.test(adminBlock ?? ''), 'Browser Context B: Regular USER blocked from /admin UI cleanly');

    // Navigate Alice to Admin sign-in after testing Profile page
    const profRes = await cdp.evalIn(
      sessA,
      `(async () => {
        history.pushState({}, '', '/profile');
        window.dispatchEvent(new Event('virtusim:route-change'));
        for (let i = 0; i < 20; i++) {
          await new Promise(r => setTimeout(r, 100));
          const t = document.querySelector('main')?.innerText || document.body.innerText;
          if (/Account Profile/i.test(t)) return t;
        }
        return document.querySelector('main')?.innerText || document.body.innerText;
      })()`,
    );
    check(/Account Profile/i.test(profRes ?? ''), 'Browser Context A: /profile renders cleanly', (profRes ?? '').slice(0, 200));

    // Super Admin browser console check in Context A
    const adminUi = await cdp.evalIn(
      sessA,
      `(async () => {
        const btns = Array.from(document.querySelectorAll('button'));
        const out = btns.find(b => /Sign Out/i.test(b.textContent || ''));
        if (out) out.click();
        await new Promise(r => setTimeout(r, 400));
        history.pushState({}, '', '/login');
        window.dispatchEvent(new Event('virtusim:route-change'));
        await new Promise(r => setTimeout(r, 400));
        const emailInp = document.querySelector('input[type="email"]');
        const passInp = document.querySelector('input[type="password"]');
        const sub = document.querySelector('button[type="submit"]');
        if (!emailInp || !passInp || !sub) return 'missing admin login form';
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(emailInp, ${JSON.stringify(ADMIN_EMAIL)});
        emailInp.dispatchEvent(new Event('input', { bubbles: true }));
        setter.call(passInp, ${JSON.stringify(ADMIN_PASS)});
        passInp.dispatchEvent(new Event('input', { bubbles: true }));
        sub.click();
        for (let i = 0; i < 25; i++) {
          await new Promise(r => setTimeout(r, 150));
          if (location.pathname === '/admin') break;
        }
        await new Promise(r => setTimeout(r, 600));
        const mainText = document.querySelector('main')?.innerText || document.body.innerText;
        return { path: location.pathname, text: mainText.slice(0, 800) };
      })()`,
    );
    check(
      adminUi?.path === '/admin' && /VIRTUSIM Super Admin Platform Console/i.test(adminUi.text ?? ''),
      'Browser Context A: SUPER_ADMIN logs in and views live /admin console',
      JSON.stringify(adminUi),
    );
    check(cdp.exceptions.length === 0, 'Browser CDP: zero uncaught JS exceptions across multi-user flows', JSON.stringify(cdp.exceptions));

    cdp.close();
  } finally {
    chrome.kill('SIGKILL');
    await sleep(300);
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup lock
    }
  }
}

async function runPrePhase() {
  console.log(`\n=== VIRTUSIM Multi-User Auth, Isolation & Admin E2E (PRE-RESTART @ ${API}) ===\n`);

  const anon = new UserClient('anon');
  const alice = new UserClient('alice');
  const bob = new UserClient('bob');
  const admin = new UserClient('admin');

  const aliceEmail = `alice-${Date.now()}@virtusim.test`;
  const alicePass = 'AliceStrong!2026';
  const aliceNewPass = 'AliceReset!2026';
  const bobEmail = `bob-${Date.now()}@virtusim.test`;
  const bobPass = 'BobStrong!2026';

  // 1. Health & Unauthenticated Rejection
  const h = await anon.req('GET', '/api/v1/health');
  check(h.status === 200 && h.json.authRequired === true, 'Auth mode active: health.authRequired === true');
  check((await anon.req('GET', '/api/v1/state')).status === 401, 'Unauthenticated GET /api/v1/state rejected (401)');
  check((await anon.req('GET', '/api/v1/dashboard')).status === 401, 'Unauthenticated GET /api/v1/dashboard rejected (401)');
  check((await anon.req('GET', '/api/v1/admin/overview')).status === 401, 'Unauthenticated GET /api/v1/admin/overview rejected (401)');

  let wsRejected = false;
  await new Promise((resolve) => {
    const ws = new WebSocket(API.replace(/^http/, 'ws') + '/ws');
    ws.addEventListener('error', () => { wsRejected = true; resolve(); }, { once: true });
    ws.addEventListener('close', () => resolve(), { once: true });
    setTimeout(resolve, 1500);
  });
  check(wsRejected, 'Unauthenticated /ws WebSocket handshake strictly rejected');

  // 2. Signup, Cookie Flags, Duplicate Rejection & Zero Secret Leaks
  const sA = await alice.req('POST', '/api/v1/auth/signup', {
    fullName: 'Alice Researcher',
    email: aliceEmail,
    password: alicePass,
    confirmPassword: alicePass,
  });
  check(sA.status === 201 && sA.json.user.role === 'USER', 'Alice signed up with USER role');
  check(/HttpOnly/i.test(sA.rawSetCookie ?? '') && /SameSite=Lax/i.test(sA.rawSetCookie ?? ''), 'Session cookie sets HttpOnly and SameSite=Lax');
  assertNoSecretLeak(sA.json, 'signup response');

  const dup = await anon.req('POST', '/api/v1/auth/signup', {
    fullName: 'Alice Dup',
    email: aliceEmail,
    password: alicePass,
    confirmPassword: alicePass,
  });
  check(dup.status === 409, 'Duplicate email signup rejected (409)');

  const sB = await bob.req('POST', '/api/v1/auth/signup', {
    fullName: 'Bob Student',
    email: bobEmail,
    password: bobPass,
    confirmPassword: bobPass,
  });
  check(sB.status === 201 && sB.json.user.role === 'USER', 'Bob signed up cleanly');

  // 3. CSRF Enforcement on Mutating Routes
  const noCsrf = await alice.req('POST', '/api/v1/simulation/preset', { preset: 'contention-lab' }, { sendCsrf: false });
  check(noCsrf.status === 403 && noCsrf.json.error?.code === 'CSRF_INVALID', 'Mutating request without X-CSRF-Token blocked (403 CSRF_INVALID)');

  // 4. Two-User Engine Isolation Over HTTP + Persistence
  check((await alice.req('POST', '/api/v1/simulation/preset', { preset: 'contention-lab', seed: 77 })).status === 200, 'Alice loads contention-lab preset');
  check((await alice.req('POST', '/api/v1/simulation/step', { ticks: 10 })).status === 200, 'Alice advances clock to tick 10');
  const bobState = await bob.req('GET', '/api/v1/state');
  check(bobState.status === 200 && bobState.json.clock.tick === 0 && bobState.json.hosts.length === 0,
    'Engine Isolation: Bob stays at tick 0 with 0 hosts while Alice is at tick 10');

  const savedA = await alice.req('POST', '/api/v1/experiments', {
    name: 'alice-persisted-exp',
    description: 'Pre-restart verification run',
    domain: 'scheduler',
  });
  check(savedA.status === 201, 'Alice saves experiment');
  const expId = savedA.json.experiment.id;

  // Non-destructive rerun + explicit version snapshot + user preferences
  const rerunA = await alice.req('POST', `/api/v1/experiments/${expId}/rerun`, {
    algorithm: 'RoundRobin',
    quantumTicks: 2,
    ticks: 15,
    applyToLive: false,
    saveToDb: true,
  });
  check(rerunA.status === 200 && (await alice.req('GET', `/api/v1/experiments/${expId}/runs`)).json.runs.length === 2,
    'Non-destructive rerun adds Run #2 while preserving Run #1');
  check((await alice.req('POST', `/api/v1/experiments/${expId}/versions`, { notes: 'v2 checkpoint' })).status === 201,
    'Alice saves Experiment Version #2');
  check((await alice.req('PUT', '/api/v1/user/preferences', { favouriteLabs: ['scheduler', 'memory'] })).status === 200,
    'Alice saves favouriteLabs preferences');

  // 5. Cross-User IDOR Blocking
  check((await bob.req('GET', '/api/v1/experiments')).json.experiments.length === 0, 'Bob experiment list excludes Alice experiments');
  check((await bob.req('GET', `/api/v1/experiments/${expId}`)).status === 403, 'IDOR: Bob blocked from reading Alice experiment (403)');
  check((await bob.req('PATCH', `/api/v1/experiments/${expId}/metadata`, { name: 'pwn' })).status === 403, 'IDOR: Bob blocked from modifying Alice experiment metadata (403)');
  check((await bob.req('POST', `/api/v1/experiments/${expId}/duplicate`, {})).status === 403, 'IDOR: Bob blocked from duplicating Alice experiment (403)');
  check((await bob.req('POST', `/api/v1/experiments/${expId}/reopen`, {})).status === 403, 'IDOR: Bob blocked from reopening Alice experiment (403)');
  check((await bob.req('POST', `/api/v1/experiments/${expId}/rerun`, {})).status === 403, 'IDOR: Bob blocked from rerunning Alice experiment (403)');
  check((await bob.req('DELETE', `/api/v1/experiments/${expId}`)).status === 403, 'IDOR: Bob blocked from deleting Alice experiment (403)');

  // 6. RBAC: Regular USER Blocked From /admin/*
  check((await alice.req('GET', '/api/v1/admin/overview')).status === 403, 'RBAC: USER blocked from /api/v1/admin/overview (403)');
  check((await alice.req('GET', '/api/v1/admin/users')).status === 403, 'RBAC: USER blocked from /api/v1/admin/users (403)');

  // 7. Password Reset Single-Use Flow
  const forgot = await alice.req('POST', '/api/v1/auth/password/forgot', { email: aliceEmail });
  check(forgot.status === 200 && Boolean(forgot.json.devResetToken), 'Forgot password issues devResetToken in dev-preview mode');
  const reset = await alice.req('POST', '/api/v1/auth/password/reset', {
    token: forgot.json.devResetToken,
    newPassword: aliceNewPass,
    confirmPassword: aliceNewPass,
  });
  check(reset.status === 200, 'Password reset completes cleanly');
  check((await alice.req('GET', '/api/v1/auth/me')).status === 401, 'Prior Alice session invalidated on password reset');
  const reuse = await anon.req('POST', '/api/v1/auth/password/reset', {
    token: forgot.json.devResetToken,
    newPassword: 'AnotherPassword!1',
    confirmPassword: 'AnotherPassword!1',
  });
  check(reuse.status !== 200, 'Reset token is single-use and rejected on replay');
  const reLogin = await alice.req('POST', '/api/v1/auth/login', { email: aliceEmail, password: aliceNewPass });
  check(reLogin.status === 200, 'Alice logs in with new password');

  // 8. Browser CDP Multi-Context SPA + WS + RBAC + Admin Console
  await runBrowserChecks({ email: aliceEmail, password: aliceNewPass }, { email: bobEmail, password: bobPass });

  // 9. Super Admin Console API + User Suspension + Audit Trail + No Password Leaks
  const admLogin = await admin.req('POST', '/api/v1/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASS });
  check(admLogin.status === 200 && admLogin.json.user.role === 'SUPER_ADMIN', 'Super Admin logged in cleanly');
  const admOv = await admin.req('GET', '/api/v1/admin/overview');
  check(admOv.status === 200 && admOv.json.analytics.totalUsers >= 3 && admOv.json.analytics.totalExperiments >= 1,
    'Super Admin overview reports platform users and experiments');
  const admUsers = await admin.req('GET', '/api/v1/admin/users');
  assertNoSecretLeak(admUsers.json, '/admin/users response');

  const bobUserId = sB.json.user.id;
  const susp = await admin.req('PATCH', `/api/v1/admin/users/${bobUserId}/status`, { status: 'SUSPENDED' });
  check(susp.status === 200 && susp.json.user.status === 'SUSPENDED', 'Super Admin suspends Bob');
  check((await bob.req('GET', '/api/v1/state')).status === 401, 'Suspended Bob session immediately revoked (401)');
  check((await bob.req('POST', '/api/v1/auth/login', { email: bobEmail, password: bobPass })).status === 403, 'Suspended Bob blocked from login (403)');
  const react = await admin.req('PATCH', `/api/v1/admin/users/${bobUserId}/status`, { status: 'ACTIVE' });
  check(react.status === 200 && react.json.user.status === 'ACTIVE', 'Super Admin reactivates Bob');

  const logs = await admin.req('GET', '/api/v1/admin/audit-logs?action=ADMIN_USER_STATUS_CHANGED');
  check(logs.status === 200 && logs.json.auditLogs.length >= 2, 'Audit log captures Super Admin user suspension & reactivation');

  // 10. Rate Limiter Verification (10+ login failures per email/IP triggers 429)
  let got429 = false;
  let retryHdr = null;
  for (let i = 0; i < 14; i++) {
    const r = await anon.req('POST', '/api/v1/auth/login', { email: `ratelimit-${bobEmail}`, password: 'WrongPassword!1' });
    if (r.status === 429) {
      got429 = true;
      retryHdr = r.headers.get('retry-after');
      break;
    }
  }
  check(got429 && Number(retryHdr) >= 1, 'Rate limiter enforces 429 Too Many Requests with Retry-After header');

  writeFileSync(
    STATE_FILE,
    JSON.stringify({ aliceEmail, alicePass: aliceNewPass, expId }),
  );
  console.log(`\nPRE-RESTART Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

async function runPostPhase() {
  console.log(`\n=== VIRTUSIM Multi-User Persistence Across Restart (POST-RESTART @ ${API}) ===\n`);
  const saved = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  const alice = new UserClient('alice-post');

  const l = await alice.req('POST', '/api/v1/auth/login', { email: saved.aliceEmail, password: saved.alicePass });
  check(l.status === 200, 'Alice logs back in after server restart');

  const dash = await alice.req('GET', '/api/v1/dashboard');
  check(
    dash.status === 200 &&
      dash.json.experiments.some((e) => e.id === saved.expId) &&
      Array.isArray(dash.json.preferences.favouriteLabs) &&
      dash.json.preferences.favouriteLabs.includes('scheduler'),
    'Persisted experiment and user preferences survive server restart intact',
  );

  const detail = await alice.req('GET', `/api/v1/experiments/${saved.expId}`);
  check(detail.status === 200 && detail.json.runs.length === 2 && detail.json.versions.length === 2,
    'Non-destructive runs (2) and config versions (2) survive server restart intact');

  console.log(`\nPOST-RESTART Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

(PHASE === 'post' ? runPostPhase() : runPrePhase()).catch((err) => {
  console.error(err);
  process.exit(1);
});
