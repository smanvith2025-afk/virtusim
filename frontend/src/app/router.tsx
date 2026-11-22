import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from 'react';

export interface RouteLocation {
  pathname: string;
  hash: string;
}

const ROUTE_EVENT = 'virtusim:route-change';

let cachedLocation: RouteLocation = {
  pathname: typeof window !== 'undefined' ? normalizePath(window.location.pathname) : '/',
  hash: typeof window !== 'undefined' ? window.location.hash : '',
};

function normalizePath(p: string): string {
  if (!p || p === '/') return '/';
  return p.endsWith('/') ? p.slice(0, -1) : p;
}

function updateCachedLocation() {
  if (typeof window === 'undefined') return;
  const nextPath = normalizePath(window.location.pathname);
  const nextHash = window.location.hash;
  if (cachedLocation.pathname !== nextPath || cachedLocation.hash !== nextHash) {
    cachedLocation = { pathname: nextPath, hash: nextHash };
  }
}

function subscribe(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => {
    updateCachedLocation();
    callback();
  };
  window.addEventListener('popstate', handler);
  window.addEventListener(ROUTE_EVENT, handler);
  return () => {
    window.removeEventListener('popstate', handler);
    window.removeEventListener(ROUTE_EVENT, handler);
  };
}

function getSnapshot(): RouteLocation {
  updateCachedLocation();
  return cachedLocation;
}

export function useLocation(): RouteLocation {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function scrollToHash(hash: string) {
  const id = hash.replace(/^#/, '');
  if (!id) return;
  requestAnimationFrame(() => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
}

export function navigate(to: string) {
  if (typeof window === 'undefined') return;
  const url = new URL(to, window.location.origin);
  const nextPath = normalizePath(url.pathname);
  const nextHash = url.hash;
  const prevPath = normalizePath(window.location.pathname);

  window.history.pushState({}, '', `${nextPath}${nextHash}`);
  updateCachedLocation();
  window.dispatchEvent(new Event(ROUTE_EVENT));

  if (nextHash) {
    if (prevPath !== nextPath) {
      setTimeout(() => scrollToHash(nextHash), 60);
    } else {
      scrollToHash(nextHash);
    }
  } else if (prevPath !== nextPath) {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
}

interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: string;
  children: ReactNode;
}

export function Link({ to, onClick, children, ...rest }: LinkProps) {
  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.altKey ||
      e.ctrlKey ||
      e.shiftKey
    ) {
      return;
    }
    e.preventDefault();
    navigate(to);
  };

  return (
    <a href={to} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}
