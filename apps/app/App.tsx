import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, SafeAreaView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { AuthProvider, useAuth } from './src/features/auth/AuthContext';
import { LoginScreen } from './src/features/auth/LoginScreen';
import { PosScreen } from './src/features/pos/PosScreen';
import { ReportsScreen } from './src/features/reports/ReportsScreen';
import { SettingsScreen } from './src/features/settings/SettingsScreen';
import { WarehouseScreen } from './src/features/warehouse/WarehouseScreen';
import { bffClient } from './src/shared/api/bffClient';
import { ThemeProvider, useAppleTheme } from './src/shared/theme/ThemeProvider';
import { BRAND_NAME } from './src/shared/theme/tokens';
import { AppleText, IconName } from './src/shared/ui/AppleComponents';

type NavTab = 'pos' | 'warehouse' | 'reports' | 'settings';

const AppShell: React.FC = () => {
  const { user, logout, hasPermission } = useAuth();
  const { colors, isDark, applyPreferences } = useAppleTheme();
  const { width } = useWindowDimensions();
  const isCompact = width < 680;

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.title = BRAND_NAME;
    const styleId = 'kora-apple-web-polish';
    if (!document.getElementById(styleId)) {
      const style = document.createElement('style');
      style.id = styleId;
      style.textContent = `
        body { -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; }
        ::-webkit-scrollbar { width: 6px; height: 6px; }
        ::-webkit-scrollbar-thumb { background: rgba(120,120,128,0.28); border-radius: 999px; }
        ::-webkit-scrollbar-track { background: transparent; }
      `;
      document.head.appendChild(style);
    }
  }, []);

  const availableTabs = useMemo(() => {
    const tabs: Array<{ key: NavTab; label: string; icon: IconName }> = [];
    if (hasPermission('pos:sale:create') || hasPermission('pos:sale:read')) {
      tabs.push({ key: 'pos', label: 'Caja', icon: 'storefront-outline' });
    }
    if (hasPermission('inventory:read')) {
      tabs.push({ key: 'warehouse', label: 'Bodega', icon: 'cube-outline' });
    }
    if (hasPermission('audit:read') || hasPermission('pos:sale:void')) {
      tabs.push({ key: 'reports', label: 'Reportes', icon: 'bar-chart-outline' });
    }
    tabs.push({ key: 'settings', label: 'Ajustes', icon: 'settings-outline' });
    return tabs;
  }, [user]);

  const [activeTab, setActiveTab] = useState<NavTab>('pos');

  if (!user) {
    return (
      <>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <LoginScreen />
      </>
    );
  }

  const effectiveTab = availableTabs.some((t) => t.key === activeTab)
    ? activeTab
    : availableTabs[0]?.key || 'settings';

  const initials = user.fullName
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  const toggleQuickTheme = () => {
    const nextMode = isDark ? 'light' : 'dark';
    applyPreferences({ themeMode: nextMode });
    bffClient.request('/settings/preferences', { method: 'PUT', body: { themeMode: nextMode } }).catch(() => {});
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.bg }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      {/* Responsive Apple-style Top Bar */}
      <View
        style={[
          styles.navbar,
          {
            backgroundColor: colors.surface,
            borderBottomColor: colors.border,
            paddingHorizontal: isCompact ? 12 : 20,
          },
        ]}
      >
        <View style={styles.navLeft}>
          <View style={styles.brandGroup}>
            <View style={[styles.brandMark, { backgroundColor: colors.textPrimary }]}>
              <Ionicons name="sparkles" size={14} color={colors.surface} />
            </View>
            {!isCompact ? (
              <AppleText size={16} weight="700">
                {BRAND_NAME}
              </AppleText>
            ) : null}
          </View>

          <View style={[styles.tabsPill, { backgroundColor: colors.surfaceSecondary }]}>
            {availableTabs.map((t) => {
              const active = t.key === effectiveTab;
              return (
                <Pressable
                  key={t.key}
                  onPress={() => setActiveTab(t.key)}
                  style={[
                    styles.tabBtn,
                    { paddingHorizontal: isCompact ? 10 : 13 },
                    active && {
                      backgroundColor: colors.surface,
                      shadowColor: colors.shadow,
                      shadowOpacity: 1,
                      shadowRadius: 4,
                    },
                  ]}
                >
                  <Ionicons
                    name={t.icon}
                    size={15}
                    color={active ? colors.accent : colors.textSecondary}
                  />
                  <AppleText
                    size={13}
                    weight={active ? '600' : '500'}
                    color={active ? colors.textPrimary : colors.textSecondary}
                  >
                    {t.label}
                  </AppleText>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.navRight}>
          <Pressable
            onPress={toggleQuickTheme}
            style={[styles.iconBtn, { backgroundColor: colors.surfaceSecondary }]}
          >
            <Ionicons name={isDark ? 'sunny-outline' : 'moon-outline'} size={16} color={colors.textPrimary} />
          </Pressable>

          <View
            style={[
              styles.userPill,
              {
                backgroundColor: colors.surfaceSecondary,
                paddingRight: isCompact ? 4 : 12,
              },
            ]}
          >
            <View style={[styles.avatar, { backgroundColor: colors.accent }]}>
              <AppleText size={11} weight="700" color="#FFFFFF">
                {initials}
              </AppleText>
            </View>
            {!isCompact ? (
              <AppleText size={13} weight="500" numberOfLines={1}>
                {user.fullName}
              </AppleText>
            ) : null}
          </View>

          <Pressable onPress={logout} style={[styles.iconBtn, { backgroundColor: colors.dangerSoft }]}>
            <Ionicons name="log-out-outline" size={16} color={colors.danger} />
          </Pressable>
        </View>
      </View>

      <View style={{ flex: 1 }}>
        {effectiveTab === 'pos' ? <PosScreen /> : null}
        {effectiveTab === 'warehouse' ? <WarehouseScreen /> : null}
        {effectiveTab === 'reports' ? <ReportsScreen /> : null}
        {effectiveTab === 'settings' ? <SettingsScreen /> : null}
      </View>
    </SafeAreaView>
  );
};

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  navbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  navLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  brandGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandMark: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  tabsPill: { flexDirection: 'row', gap: 3, padding: 3, borderRadius: 11 },
  tabBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 7, borderRadius: 8 },
  navRight: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  iconBtn: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  userPill: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4, paddingLeft: 4, borderRadius: 999 },
  avatar: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
