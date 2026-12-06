import { useSyncExternalStore } from 'react';

export type ThemeMode = 'light' | 'dark';

const STORAGE_KEY = 'virtusim_theme_v1';
const listeners = new Set<() => void>();

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const saved = window.localStorage.getItem(STORAGE_KEY);
  return saved === 'dark' ? 'dark' : 'light';
}

let currentTheme: ThemeMode = readInitialTheme();

export function applyThemeToDom(mode: ThemeMode) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = mode;
  document.documentElement.style.colorScheme = mode;
}

applyThemeToDom(currentTheme);

export function setThemeMode(mode: ThemeMode) {
  currentTheme = mode;
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_KEY, mode);
  }
  applyThemeToDom(mode);
  listeners.forEach((l) => l());
}

export function toggleThemeMode() {
  setThemeMode(currentTheme === 'light' ? 'dark' : 'light');
}

export function useThemeMode(): ThemeMode {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => currentTheme,
    () => 'light',
  );
}
