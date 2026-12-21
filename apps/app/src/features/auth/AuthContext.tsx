import React, { createContext, useContext, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { bffClient } from '../../shared/api/bffClient';
import { useAppleTheme, UserPreferencesState } from '../../shared/theme/ThemeProvider';

export interface SessionUser {
  id: string;
  email: string;
  username: string;
  fullName: string;
  roles: string[];
  permissions: string[];
  branchIds: string[];
  preferences?: Partial<UserPreferencesState>;
}

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (perm: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function readNativeToken(key: string): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  try {
    const SecureStore = await import('expo-secure-store');
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function saveNativeToken(key: string, value: string | null) {
  if (Platform.OS === 'web') return;
  try {
    const SecureStore = await import('expo-secure-store');
    if (value) await SecureStore.setItemAsync(key, value);
    else await SecureStore.deleteItemAsync(key);
  } catch {
    // Ignore on unsupported runtimes
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(false);
  const { applyPreferences } = useAppleTheme();

  useEffect(() => {
    bffClient.configureSessionHandlers({
      getNativeRefreshToken: () => readNativeToken('refresh_token'),
      onTokenRefreshed: async ({ accessToken, refreshToken }) => {
        await saveNativeToken('access_token', accessToken);
        if (refreshToken) {
          await saveNativeToken('refresh_token', refreshToken);
        }
      },
      onSessionExpired: () => {
        setUser(null);
      },
    });
  }, []);

  const login = async (identifier: string, password: string) => {
    setLoading(true);
    try {
      const res = await bffClient.request<{
        accessToken: string;
        refreshToken?: string;
        user: SessionUser;
      }>('/auth/login', {
        method: 'POST',
        body: { identifier, password },
      });

      bffClient.setAccessToken(res.accessToken);
      await saveNativeToken('access_token', res.accessToken);
      if (res.refreshToken) {
        await saveNativeToken('refresh_token', res.refreshToken);
      }

      if (res.user.preferences) {
        applyPreferences(res.user.preferences);
      }
      setUser(res.user);
    } finally {
      setLoading(false);
    }
  };

  const logout = async () => {
    try {
      const nativeRefresh = await readNativeToken('refresh_token');
      await bffClient.request('/auth/logout', {
        method: 'POST',
        body: nativeRefresh ? { refreshToken: nativeRefresh } : {},
      });
    } catch {
      // Ignore network errors on logout
    }
    bffClient.setAccessToken(null);
    await saveNativeToken('access_token', null);
    await saveNativeToken('refresh_token', null);
    setUser(null);
  };

  const hasPermission = (perm: string) => Boolean(user?.permissions?.includes(perm));

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, hasPermission }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
