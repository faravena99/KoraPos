import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useAppleTheme } from '../../shared/theme/ThemeProvider';
import { BRAND_NAME, BRAND_TAGLINE } from '../../shared/theme/tokens';
import { AppleButton, AppleCard, AppleInput, AppleText, IconName } from '../../shared/ui/AppleComponents';
import { useAuth } from './AuthContext';

const SHOW_DEMO_PROFILES =
  process.env.EXPO_PUBLIC_DEMO_MODE === 'true' || (typeof __DEV__ !== 'undefined' && __DEV__);

const DEMO_ACCOUNTS: Array<{ label: string; user: string; pass: string; icon: IconName }> = SHOW_DEMO_PROFILES
  ? [
      { label: 'Admin', user: 'admin', pass: 'Admin123!', icon: 'shield-checkmark-outline' },
      { label: 'Cajero', user: 'cajero1', pass: 'Cajero123!', icon: 'storefront-outline' },
      { label: 'Bodega', user: 'bodega1', pass: 'Bodega123!', icon: 'cube-outline' },
    ]
  : [];

export const LoginScreen: React.FC = () => {
  const { colors } = useAppleTheme();
  const { login, loading } = useAuth();
  const [identifier, setIdentifier] = useState(SHOW_DEMO_PROFILES ? 'admin' : '');
  const [password, setPassword] = useState(SHOW_DEMO_PROFILES ? 'Admin123!' : '');
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async () => {
    setError(null);
    if (!identifier.trim() || !password) {
      setError('Ingresa tu usuario y contraseña');
      return;
    }
    try {
      await login(identifier.trim(), password);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.container, { backgroundColor: colors.bg }]}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.wrapper}>
          <View style={styles.header}>
            <View style={[styles.logoBox, { backgroundColor: colors.textPrimary }]}>
              <Ionicons name="sparkles" size={24} color={colors.surface} />
            </View>
            <AppleText size={30} weight="700" style={{ marginTop: 14 }}>
              {BRAND_NAME}
            </AppleText>
            <AppleText size={15} muted style={{ marginTop: 4 }}>
              {BRAND_TAGLINE}
            </AppleText>
          </View>

          <AppleCard style={{ gap: 16, padding: 24 }}>
            <AppleInput
              label="Usuario o Correo"
              icon="person-outline"
              value={identifier}
              onChangeText={setIdentifier}
              autoCapitalize="none"
              placeholder="usuario@empresa.cl"
            />
            <AppleInput
              label="Contraseña"
              icon="lock-closed-outline"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="••••••••"
              onSubmitEditing={handleLogin}
            />

            {error ? (
              <View style={[styles.errorBox, { backgroundColor: colors.dangerSoft }]}>
                <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
                <AppleText size={13} weight="500" color={colors.danger}>
                  {error}
                </AppleText>
              </View>
            ) : null}

            <AppleButton
              label="Ingresar"
              icon="arrow-forward-outline"
              size="lg"
              onPress={handleLogin}
              loading={loading}
            />
          </AppleCard>

          {SHOW_DEMO_PROFILES && DEMO_ACCOUNTS.length > 0 ? (
            <View style={{ marginTop: 22, gap: 10 }}>
              <AppleText size={12} weight="600" muted style={{ textAlign: 'center' }}>
                Perfiles de demostración (solo desarrollo)
              </AppleText>
              <View style={styles.demoRow}>
                {DEMO_ACCOUNTS.map((acc) => {
                  const selected = identifier === acc.user;
                  return (
                    <Pressable
                      key={acc.user}
                      onPress={() => {
                        setIdentifier(acc.user);
                        setPassword(acc.pass);
                      }}
                      style={[
                        styles.demoPill,
                        {
                          backgroundColor: selected ? colors.accentSoft : colors.surface,
                          borderColor: selected ? colors.accent : colors.border,
                        },
                      ]}
                    >
                      <Ionicons
                        name={acc.icon}
                        size={16}
                        color={selected ? colors.accent : colors.textSecondary}
                      />
                      <AppleText size={13} weight="600" color={selected ? colors.accent : colors.textPrimary}>
                        {acc.label}
                      </AppleText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  wrapper: { width: '100%', maxWidth: 410, alignSelf: 'center' },
  header: { alignItems: 'center', marginBottom: 24 },
  logoBox: {
    width: 54,
    height: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 10,
  },
  demoRow: { flexDirection: 'row', gap: 8 },
  demoPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 11,
    borderWidth: 1,
  },
});
