import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { useAppleTheme } from '../theme/ThemeProvider';
import { APPLE_FONT_FAMILY } from '../theme/tokens';

export type IconName = keyof typeof Ionicons.glyphMap;

export const AppleText: React.FC<{
  children: React.ReactNode;
  size?: number;
  weight?: '400' | '500' | '600' | '700';
  muted?: boolean;
  tabular?: boolean;
  color?: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
}> = ({ children, size = 15, weight = '400', muted = false, tabular = false, color, style, numberOfLines }) => {
  const { colors, scaleFont } = useAppleTheme();
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[
        {
          fontFamily: APPLE_FONT_FAMILY,
          fontSize: scaleFont(size),
          fontWeight: weight,
          color: color ?? (muted ? colors.textSecondary : colors.textPrimary),
          letterSpacing: size >= 20 ? -0.45 : -0.15,
          ...(tabular ? { fontVariant: ['tabular-nums'] as const } : {}),
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
};

export const AppleCard: React.FC<{
  children: React.ReactNode;
  noPadding?: boolean;
  style?: StyleProp<ViewStyle>;
}> = ({ children, noPadding = false, style }) => {
  const { colors } = useAppleTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.borderSubtle,
          shadowColor: colors.shadow,
          padding: noPadding ? 0 : 18,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
};

export const AppleStatCard: React.FC<{
  label: string;
  value: string;
  icon: IconName;
  tone?: 'accent' | 'success' | 'warning' | 'danger';
}> = ({ label, value, icon, tone = 'accent' }) => {
  const { colors } = useAppleTheme();
  const soft = {
    accent: colors.accentSoft,
    success: colors.successSoft,
    warning: colors.warningSoft,
    danger: colors.dangerSoft,
  }[tone];
  const fg = {
    accent: colors.accent,
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
  }[tone];

  return (
    <AppleCard style={styles.statCard}>
      <View style={[styles.statIconWrap, { backgroundColor: soft }]}>
        <Ionicons name={icon} size={18} color={fg} />
      </View>
      <View style={{ flex: 1 }}>
        <AppleText size={12} weight="500" muted>
          {label}
        </AppleText>
        <AppleText size={20} weight="700" tabular style={{ marginTop: 2 }}>
          {value}
        </AppleText>
      </View>
    </AppleCard>
  );
};

export const AppleButton: React.FC<{
  label: string;
  onPress: () => void;
  icon?: IconName;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}> = ({ label, onPress, icon, variant = 'primary', size = 'md', disabled, loading, style }) => {
  const { colors, scaleFont } = useAppleTheme();

  const bgMap = {
    primary: colors.accent,
    secondary: colors.surfaceSecondary,
    ghost: 'transparent',
    danger: colors.danger,
    success: colors.success,
  };
  const fgMap = {
    primary: '#FFFFFF',
    secondary: colors.textPrimary,
    ghost: colors.accent,
    danger: '#FFFFFF',
    success: '#FFFFFF',
  };
  const padMap = {
    sm: { paddingVertical: 7, paddingHorizontal: 12, minHeight: 34 },
    md: { paddingVertical: 10, paddingHorizontal: 16, minHeight: 40 },
    lg: { paddingVertical: 13, paddingHorizontal: 20, minHeight: 48 },
  }[size];

  return (
    <Pressable
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        padMap,
        {
          backgroundColor: bgMap[variant],
          opacity: disabled ? 0.42 : pressed ? 0.8 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fgMap[variant]} size="small" />
      ) : (
        <View style={styles.btnInner}>
          {icon ? <Ionicons name={icon} size={size === 'sm' ? 15 : 17} color={fgMap[variant]} /> : null}
          <Text
            style={{
              fontFamily: APPLE_FONT_FAMILY,
              fontSize: scaleFont(size === 'sm' ? 13 : size === 'lg' ? 15 : 14),
              fontWeight: '600',
              color: fgMap[variant],
            }}
          >
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
};

export const AppleInput: React.FC<
  TextInputProps & { label?: string; icon?: IconName; inputRef?: React.RefObject<TextInput> }
> = ({ label, icon, inputRef, style, ...rest }) => {
  const { colors, scaleFont } = useAppleTheme();
  return (
    <View style={{ gap: 5 }}>
      {label ? (
        <AppleText size={12} weight="600" muted>
          {label}
        </AppleText>
      ) : null}
      <View
        style={[
          styles.inputWrap,
          {
            backgroundColor: colors.surfaceSecondary,
          },
        ]}
      >
        {icon ? <Ionicons name={icon} size={16} color={colors.textSecondary} style={{ marginLeft: 12 }} /> : null}
        <TextInput
          ref={inputRef}
          placeholderTextColor={colors.textSecondary}
          {...rest}
          style={[
            styles.input,
            {
              color: colors.textPrimary,
              fontFamily: APPLE_FONT_FAMILY,
              fontSize: scaleFont(14),
              paddingLeft: icon ? 8 : 14,
              ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as TextStyle) : {}),
            },
            style,
          ]}
        />
      </View>
    </View>
  );
};

export const AppleBadge: React.FC<{
  label: string;
  icon?: IconName;
  tone?: 'accent' | 'success' | 'warning' | 'danger' | 'neutral';
}> = ({ label, icon, tone = 'accent' }) => {
  const { colors } = useAppleTheme();
  const bg = {
    accent: colors.accentSoft,
    success: colors.successSoft,
    warning: colors.warningSoft,
    danger: colors.dangerSoft,
    neutral: colors.surfaceSecondary,
  }[tone];
  const fg = {
    accent: colors.accent,
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
    neutral: colors.textSecondary,
  }[tone];

  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      {icon ? <Ionicons name={icon} size={12} color={fg} /> : null}
      <AppleText size={12} weight="600" color={fg}>
        {label}
      </AppleText>
    </View>
  );
};

export const AppleSegmentedControl: React.FC<{
  options: Array<{ label: string; value: string; icon?: IconName }>;
  value: string;
  onChange: (value: string) => void;
}> = ({ options, value, onChange }) => {
  const { colors } = useAppleTheme();
  return (
    <View style={[styles.segmented, { backgroundColor: colors.surfaceSecondary }]}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            onPress={() => onChange(opt.value)}
            style={[
              styles.segmentedItem,
              active && {
                backgroundColor: colors.surface,
                shadowColor: colors.shadow,
                shadowOffset: { width: 0, height: 1 },
                shadowOpacity: 1,
                shadowRadius: 4,
              },
            ]}
          >
            {opt.icon ? (
              <Ionicons
                name={opt.icon}
                size={14}
                color={active ? colors.textPrimary : colors.textSecondary}
              />
            ) : null}
            <AppleText size={13} weight={active ? '600' : '500'} muted={!active} numberOfLines={1}>
              {opt.label}
            </AppleText>
          </Pressable>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 16,
    elevation: 2,
  },
  statCard: {
    flex: 1,
    minWidth: 180,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  statIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  button: {
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 11,
    minHeight: 40,
  },
  input: {
    flex: 1,
    paddingRight: 14,
    paddingVertical: 9,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    alignSelf: 'flex-start',
  },
  segmented: {
    flexDirection: 'row',
    borderRadius: 11,
    padding: 3,
    gap: 3,
  },
  segmentedItem: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
});
