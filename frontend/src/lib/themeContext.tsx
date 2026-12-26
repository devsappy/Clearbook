'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

export type AppTheme = 'light' | 'dark';

export const FERNLY_ACCENTS = [
  { id: '#242424', label: 'Obsidian', hex: '#242424' },
  { id: '#6701e6', label: 'Violet', hex: '#6701e6' },
  { id: '#52525b', label: 'Graphite', hex: '#52525b' },
  { id: '#1d7347', label: 'Forest', hex: '#1d7347' },
] as const;

interface ThemeContextValue {
  theme: AppTheme;
  setTheme: (theme: AppTheme) => void;
  toggleTheme: () => void;
  accent: string;
  setAccent: (hex: string) => void;
  weekStart: 0 | 1;
  setWeekStart: (day: 0 | 1) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: () => {},
  toggleTheme: () => {},
  accent: '#242424',
  setAccent: () => {},
  weekStart: 1,
  setWeekStart: () => {},
});

const STORAGE_THEME_KEY = 'nirvul_theme';
const STORAGE_ACCENT_KEY = 'clearbook_cal_accent';
const STORAGE_WEEK_KEY = 'nirvul_week_start';

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<AppTheme>('light');
  const [accent, setAccentState] = useState<string>('#242424');
  const [weekStart, setWeekStartState] = useState<0 | 1>(1);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const savedTheme = localStorage.getItem(STORAGE_THEME_KEY);
    const savedAccent = localStorage.getItem(STORAGE_ACCENT_KEY);
    const savedWeek = localStorage.getItem(STORAGE_WEEK_KEY);
    if (savedTheme === 'dark' || savedTheme === 'light') {
      setThemeState(savedTheme);
    }
    if (savedAccent && /^#[0-9a-fA-F]{6}$/.test(savedAccent)) {
      setAccentState(savedAccent);
    }
    if (savedWeek === '0' || savedWeek === '1') {
      setWeekStartState(savedWeek === '0' ? 0 : 1);
    }
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const html = document.documentElement;
    html.classList.toggle('dark', theme === 'dark');
    html.classList.toggle('fy-dark', theme === 'dark');
    const effectiveAccent = theme === 'dark' && accent === '#242424' ? '#ffffff' : accent;
    html.style.setProperty('--fy-a', effectiveAccent);
  }, [theme, accent]);

  const setTheme = useCallback((next: AppTheme) => {
    setThemeState(next);
    if (typeof window !== 'undefined') localStorage.setItem(STORAGE_THEME_KEY, next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      if (typeof window !== 'undefined') localStorage.setItem(STORAGE_THEME_KEY, next);
      return next;
    });
  }, []);

  const setAccent = useCallback((hex: string) => {
    setAccentState(hex);
    if (typeof window !== 'undefined') localStorage.setItem(STORAGE_ACCENT_KEY, hex);
  }, []);

  const setWeekStart = useCallback((day: 0 | 1) => {
    setWeekStartState(day);
    if (typeof window !== 'undefined') localStorage.setItem(STORAGE_WEEK_KEY, String(day));
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        toggleTheme,
        accent,
        setAccent,
        weekStart,
        setWeekStart,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useAppTheme() {
  return useContext(ThemeContext);
}
