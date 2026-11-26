import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAppleTheme } from '../../shared/theme/ThemeProvider';
import { AppleText } from '../../shared/ui/AppleComponents';

interface PosNumpadProps {
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  onClear: () => void;
}

const KEYS = [
  ['7', '8', '9'],
  ['4', '5', '6'],
  ['1', '2', '3'],
  ['00', '0', 'DEL'],
];

export const PosNumpad: React.FC<PosNumpadProps> = ({ onDigit, onBackspace, onClear }) => {
  const { colors } = useAppleTheme();

  return (
    <View style={styles.grid}>
      {KEYS.map((row, rIdx) => (
        <View key={rIdx} style={styles.row}>
          {row.map((key) => {
            const isDel = key === 'DEL';
            return (
              <Pressable
                key={key}
                onPress={() => (isDel ? onBackspace() : onDigit(key))}
                onLongPress={() => (isDel ? onClear() : undefined)}
                style={({ pressed }) => [
                  styles.key,
                  {
                    backgroundColor: isDel ? colors.dangerSoft : colors.surfaceSecondary,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                {isDel ? (
                  <Ionicons name="backspace-outline" size={18} color={colors.danger} />
                ) : (
                  <AppleText size={16} weight="700" tabular>
                    {key}
                  </AppleText>
                )}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  grid: { gap: 6 },
  row: { flexDirection: 'row', gap: 6 },
  key: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
