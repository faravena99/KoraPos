import { Platform } from 'react-native';

export const BRAND_NAME = 'Kora POS';
export const BRAND_TAGLINE = 'Retail, Caja & Bodega';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface ApplePalette {
  bg: string;
  surface: string;
  surfaceSecondary: string;
  surfaceHover: string;
  border: string;
  borderSubtle: string;
  textPrimary: string;
  textSecondary: string;
  accent: string;
  accentSoft: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  shadow: string;
}

export const LIGHT_PALETTE: ApplePalette = {
  bg: '#F2F2F7',
  surface: '#FFFFFF',
  surfaceSecondary: 'rgba(118, 118, 128, 0.10)',
  surfaceHover: 'rgba(118, 118, 128, 0.16)',
  border: 'rgba(60, 60, 67, 0.12)',
  borderSubtle: 'rgba(60, 60, 67, 0.06)',
  textPrimary: '#1C1C1E',
  textSecondary: '#6E6E73',
  accent: '#0071E3',
  accentSoft: 'rgba(0, 113, 227, 0.11)',
  success: '#1D8F44',
  successSoft: 'rgba(29, 143, 68, 0.12)',
  warning: '#C96A00',
  warningSoft: 'rgba(201, 106, 0, 0.12)',
  danger: '#D70015',
  dangerSoft: 'rgba(215, 0, 21, 0.10)',
  shadow: 'rgba(0, 0, 0, 0.06)',
};

export const DARK_PALETTE: ApplePalette = {
  bg: '#0B0B0F',
  surface: '#16161B',
  surfaceSecondary: 'rgba(255, 255, 255, 0.08)',
  surfaceHover: 'rgba(255, 255, 255, 0.13)',
  border: 'rgba(255, 255, 255, 0.11)',
  borderSubtle: 'rgba(255, 255, 255, 0.06)',
  textPrimary: '#F5F5F7',
  textSecondary: '#9898A0',
  accent: '#0A84FF',
  accentSoft: 'rgba(10, 132, 255, 0.18)',
  success: '#30D158',
  successSoft: 'rgba(48, 209, 88, 0.16)',
  warning: '#FF9F0A',
  warningSoft: 'rgba(255, 159, 10, 0.16)',
  danger: '#FF453A',
  dangerSoft: 'rgba(255, 69, 58, 0.16)',
  shadow: 'rgba(0, 0, 0, 0.45)',
};

export const APPLE_FONT_FAMILY = Platform.select({
  web: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter", "Helvetica Neue", sans-serif',
  ios: 'System',
  android: 'Roboto',
  default: 'System',
});

export const FONT_SCALE_PRESETS = [
  { label: 'Compacta', value: 0.9 },
  { label: 'Estándar', value: 1.0 },
  { label: 'Grande', value: 1.15 },
  { label: 'Extra Grande', value: 1.3 },
];
