import { useEffect, useState } from 'react';

/**
 * Home-screen installation is optional (SPECS §1, §10).
 * - installed: already running as an installed app.
 * - prompt: the browser offers its own install dialog (Chrome, Edge, Android).
 * - ios: Safari has no install dialog; the user adds it from the Share menu.
 * - manual: other browsers; install from the browser menu if supported.
 */
export type InstallState = { kind: 'installed' | 'prompt' | 'ios' | 'manual' | 'unavailable' };

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}

function current(): InstallState['kind'] {
  if (typeof window === 'undefined') return 'unavailable';
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (standalone) return 'installed';
  if (deferred) return 'prompt';
  const ua = navigator.userAgent;
  const iOS = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
  return iOS ? 'ios' : 'manual';
}

export function useInstallState(): InstallState & { prompt?: () => void } {
  const [kind, setKind] = useState(current);
  useEffect(() => {
    const update = () => setKind(current());
    listeners.add(update);
    return () => {
      listeners.delete(update);
    };
  }, []);
  if (kind !== 'prompt') return { kind };
  return {
    kind,
    prompt: () => {
      const event = deferred;
      if (!event) return;
      deferred = null;
      event.prompt().finally(() => setKind(current()));
    },
  };
}
