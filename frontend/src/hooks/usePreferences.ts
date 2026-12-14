import { useEffect, useState } from 'react';
import type { AnswerMode } from '../types';

export type ThemeMode = 'dark' | 'light';
export type FontScale = 'sm' | 'md' | 'lg' | 'xl';

const STORAGE_KEY = 'screensense_ui_prefs';

interface StoredPrefs {
  theme: ThemeMode;
  fontScale: FontScale;
  answerMode: AnswerMode;
  autoScroll: boolean;
}

const DEFAULT_PREFS: StoredPrefs = {
  theme: 'dark',
  fontScale: 'md',
  answerMode: 'standard',
  autoScroll: true,
};

function readPrefs(): StoredPrefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
    return {
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      fontScale: ['sm', 'md', 'lg', 'xl'].includes(parsed.fontScale || '') ? (parsed.fontScale as FontScale) : 'md',
      answerMode: ['quick', 'standard', 'detailed'].includes(parsed.answerMode || '')
        ? (parsed.answerMode as AnswerMode)
        : 'standard',
      autoScroll: typeof parsed.autoScroll === 'boolean' ? parsed.autoScroll : true,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function usePreferences(forceDark = false) {
  const [prefs, setPrefs] = useState<StoredPrefs>(() => readPrefs());

  const effectiveTheme: ThemeMode = forceDark ? 'dark' : prefs.theme;

  useEffect(() => {
    const root = document.documentElement;
    if (effectiveTheme === 'light') {
      root.classList.add('light');
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
      root.classList.remove('light');
    }
  }, [effectiveTheme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage errors
    }
  }, [prefs]);

  return {
    theme: effectiveTheme,
    fontScale: prefs.fontScale,
    answerMode: prefs.answerMode,
    autoScroll: prefs.autoScroll,
    setTheme: (theme: ThemeMode) => setPrefs((p) => ({ ...p, theme })),
    toggleTheme: () => setPrefs((p) => ({ ...p, theme: p.theme === 'dark' ? 'light' : 'dark' })),
    setFontScale: (fontScale: FontScale) => setPrefs((p) => ({ ...p, fontScale })),
    setAnswerMode: (answerMode: AnswerMode) => setPrefs((p) => ({ ...p, answerMode })),
    setAutoScroll: (autoScroll: boolean) => setPrefs((p) => ({ ...p, autoScroll })),
  };
}
