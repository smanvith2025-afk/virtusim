import { useSyncExternalStore } from 'react';
import { api, ApiError, setCsrfToken } from '../api/rest';
import type { AuthUser } from '../api/types';
import { reconnectEngineLink, resetEngineStoreState, startEngineLink, stopEngineLink } from './engineStore';

export interface AuthState {
  user: AuthUser | null;
  authRequired: boolean;
  authChecked: boolean;
  loading: boolean;
  error: string | null;
}

let state: AuthState = {
  user: null,
  authRequired: true,
  authChecked: false,
  loading: false,
  error: null,
};

const listeners = new Set<() => void>();
function set(patch: Partial<AuthState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const authStore = {
  get: () => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },

  async initAuth(): Promise<void> {
    if (state.authChecked) return;
    set({ error: null });
    let authReq = true;
    try {
      const h = await api.health();
      authReq = h.authRequired !== false;
    } catch {
      authReq = true;
    }

    try {
      const me = await api.authMe();
      setCsrfToken(me.csrfToken);
      set({ user: me.user, authRequired: authReq, authChecked: true, error: null });
      startEngineLink();
    } catch {
      setCsrfToken('');
      set({ user: null, authRequired: authReq, authChecked: true, error: null });
      if (!authReq) {
        startEngineLink();
      } else {
        stopEngineLink();
      }
    }
  },

  async login(email: string, password: string): Promise<{ ok: boolean; user?: AuthUser; error?: string }> {
    set({ loading: true, error: null });
    try {
      const res = await api.authLogin({ email, password });
      setCsrfToken(res.csrfToken);
      set({ user: res.user, authChecked: true, loading: false, error: null });
      reconnectEngineLink();
      return { ok: true, user: res.user };
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err);
      set({ loading: false, error: msg });
      return { ok: false, error: msg };
    }
  },

  async signup(fullName: string, email: string, password: string, confirmPassword: string): Promise<{ ok: boolean; user?: AuthUser; error?: string }> {
    set({ loading: true, error: null });
    try {
      const res = await api.authSignup({ fullName, email, password, confirmPassword });
      setCsrfToken(res.csrfToken);
      set({ user: res.user, authChecked: true, loading: false, error: null });
      reconnectEngineLink();
      return { ok: true, user: res.user };
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err);
      set({ loading: false, error: msg });
      return { ok: false, error: msg };
    }
  },

  async logout(): Promise<void> {
    try {
      await api.authLogout();
    } catch {
      // Clear local client state even if server session already expired.
    }
    setCsrfToken('');
    set({ user: null, error: null });
    if (state.authRequired) {
      stopEngineLink();
      resetEngineStoreState();
    } else {
      reconnectEngineLink();
    }
  },

  setUser(user: AuthUser | null) {
    set({ user });
  },

  clearError() {
    set({ error: null });
  },
};

export function useAuth<T>(selector: (s: AuthState) => T): T {
  return useSyncExternalStore(authStore.subscribe, () => selector(state));
}
