import React, { createContext, useContext, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { ApplePalette, DARK_PALETTE, LIGHT_PALETTE, ThemeMode } from './tokens';

export interface UserPreferencesState {
  themeMode: ThemeMode;
  fontScale: number;
  highContrast: boolean;
  soundEffects: boolean;
  posDockSide: 'left' | 'right';
  showStockInPos: boolean;
}

interface ThemeContextValue {
  prefs: UserPreferencesState;
  isDark: boolean;
  colors: ApplePalette;
  scaleFont: (baseSize: number) => number;
  applyPreferences: (next: Partial<UserPreferencesState>) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const systemScheme = useColorScheme();
  const [prefs, setPrefs] = useState<UserPreferencesState>({
    themeMode: 'system',
    fontScale: 1.0,
    highContrast: false,
    soundEffects: true,
    posDockSide: 'right',
    showStockInPos: true,
  });

  const isDark = prefs.themeMode === 'system' ? systemScheme === 'dark' : prefs.themeMode === 'dark';

  const colors = useMemo<ApplePalette>(() => {
    const base = isDark ? DARK_PALETTE : LIGHT_PALETTE;
    if (!prefs.highContrast) return base;
    return isDark
      ? { ...base, border: '#636366', textSecondary: '#D1D1D6' }
      : { ...base, border: '#8E8E93', textSecondary: '#3A3A3C' };
  }, [isDark, prefs.highContrast]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      prefs,
      isDark,
      colors,
      scaleFont: (baseSize: number) => Math.round(baseSize * prefs.fontScale),
      applyPreferences: (next) => setPrefs((prev) => ({ ...prev, ...next })),
    }),
    [prefs, isDark, colors],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useAppleTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useAppleTheme must be used inside ThemeProvider');
  return ctx;
}
