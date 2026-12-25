'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

export type AppTheme = 'light' | 'dark';

export const FERNLY_ACCENTS = [
  { id: '#1d7347', label: 'Forest', hex: '#1d7347' },
  { id: '#1f4fa8', label: 'Ocean', hex: '#1f4fa8' },
  { id: '#0f766e', label: 'Teal', hex: '#0f766e' },
  { id: '#b1491d', label: 'Ember', hex: '#b1491d' },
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
  accent: '#1d7347',
  setAccent: () => {},
  weekStart: 1,
  setWeekStart: () => {},
});

const STORAGE_THEME_KEY = 'nirvul_theme';
const STORAGE_ACCENT_KEY = 'nirvul_accent';
const STORAGE_WEEK_KEY = 'nirvul_week_start';

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<AppTheme>('light');
  const [accent, setAccentState] = useState<string>('#1d7347');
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
    html.style.setProperty('--fy-a', accent);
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
