import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { Image, Modal, Pressable, StyleSheet, View } from 'react-native';
import { formatCLP } from '../../shared/api/bffClient';
import { useAppleTheme } from '../../shared/theme/ThemeProvider';
import {
  AppleBadge,
  AppleButton,
  AppleCard,
  AppleInput,
  AppleSegmentedControl,
  AppleText,
} from '../../shared/ui/AppleComponents';

export interface WeighableProduct {
  id: string;
  sku: string;
  name: string;
  imageUrl?: string | null;
  basePrice: number;
  unitCode: string;
  stockQuantity: number;
}

const WEIGHT_PRESETS_KG = [
  { label: '100 g', kg: 0.1 },
  { label: '250 g', kg: 0.25 },
  { label: '500 g', kg: 0.5 },
  { label: '750 g', kg: 0.75 },
  { label: '1 Kg', kg: 1.0 },
  { label: '1.5 Kg', kg: 1.5 },
];

export const WeightScaleModal: React.FC<{
  product: WeighableProduct | null;
  initialKg?: number;
  onClose: () => void;
  onConfirm: (product: WeighableProduct, weightKg: number) => void;
}> = ({ product, initialKg, onClose, onConfirm }) => {
  const { colors, isDark } = useAppleTheme();
  const [unitMode, setUnitMode] = useState<'g' | 'kg'>('g');
  const [rawValue, setRawValue] = useState('500');

  useEffect(() => {
    if (product) {
      if (initialKg && initialKg > 0) {
        setUnitMode(initialKg < 1 ? 'g' : 'kg');
        setRawValue(initialKg < 1 ? String(Math.round(initialKg * 1000)) : String(initialKg));
      } else {
        setUnitMode('g');
        setRawValue('500');
      }
    }
  }, [product, initialKg]);

  const weightKg = useMemo(() => {
    const parsed = Number(rawValue.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return unitMode === 'g' ? Number((parsed / 1000).toFixed(3)) : Number(parsed.toFixed(3));
  }, [rawValue, unitMode]);

  const computedPrice = useMemo(() => {
    if (!product || weightKg <= 0) return 0;
    return Math.round(product.basePrice * weightKg);
  }, [product, weightKg]);

  if (!product) return null;

  const exceedsStock = weightKg > product.stockQuantity;

  return (
    <Modal visible={Boolean(product)} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <AppleCard style={styles.card}>
          <View style={styles.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <View style={[styles.thumb, { backgroundColor: colors.bg }]}>
                {product.imageUrl ? (
                  <Image source={{ uri: product.imageUrl }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                ) : (
                  <Ionicons name="scale-outline" size={22} color={colors.textSecondary} />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <AppleBadge label={`Venta por Peso (${product.unitCode})`} tone="accent" icon="scale-outline" />
                <AppleText size={17} weight="700" numberOfLines={1} style={{ marginTop: 4 }}>
                  {product.name}
                </AppleText>
                <AppleText size={12} muted tabular>
                  {formatCLP(product.basePrice)} / {product.unitCode} · Stock: {product.stockQuantity} {product.unitCode}
                </AppleText>
              </View>
            </View>
            <Pressable onPress={onClose}>
              <Ionicons name="close-circle" size={24} color={colors.textSecondary} />
            </Pressable>
          </View>

          {/* Digital Scale Readout */}
          <View style={[styles.scaleDisplay, { backgroundColor: isDark ? '#050507' : '#141418' }]}>
            <View>
              <AppleText size={10} weight="600" color="#8E8E98">
                PESO MEDIDO
              </AppleText>
              <AppleText size={28} weight="700" color="#30D158" tabular>
                {weightKg.toFixed(3)} {product.unitCode}
              </AppleText>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <AppleText size={10} weight="600" color="#8E8E98">
                PRECIO CALCULADO
              </AppleText>
              <AppleText size={28} weight="700" color="#FFFFFF" tabular>
                {formatCLP(computedPrice)}
              </AppleText>
            </View>
          </View>

          <AppleSegmentedControl
            value={unitMode}
            onChange={(next) => {
              const mode = next as 'g' | 'kg';
              if (mode === unitMode) return;
              if (mode === 'kg') {
                setRawValue(weightKg > 0 ? String(weightKg) : '0.5');
              } else {
                setRawValue(weightKg > 0 ? String(Math.round(weightKg * 1000)) : '500');
              }
              setUnitMode(mode);
            }}
            options={[
              { label: 'Gramos (g)', value: 'g' },
              { label: 'Kilogramos (kg)', value: 'kg' },
            ]}
          />

          <AppleInput
            label={unitMode === 'g' ? 'Peso en Gramos (ej: 350)' : 'Peso en Kilogramos (ej: 0.350)'}
            icon="scale-outline"
            keyboardType="decimal-pad"
            value={rawValue}
            onChangeText={setRawValue}
            autoFocus
            onSubmitEditing={() => {
              if (weightKg > 0 && !exceedsStock) onConfirm(product, weightKg);
            }}
          />

          <View style={styles.presetGrid}>
            {WEIGHT_PRESETS_KG.map((p) => (
              <Pressable
                key={p.label}
                onPress={() => {
                  if (unitMode === 'g') setRawValue(String(Math.round(p.kg * 1000)));
                  else setRawValue(String(p.kg));
                }}
                style={[styles.presetBtn, { backgroundColor: colors.surfaceSecondary }]}
              >
                <AppleText size={12} weight="600" tabular>
                  {p.label}
                </AppleText>
                <AppleText size={11} muted tabular>
                  {formatCLP(Math.round(product.basePrice * p.kg))}
                </AppleText>
              </Pressable>
            ))}
          </View>

          {exceedsStock ? (
            <AppleText size={12} weight="600" color={colors.danger}>
              El peso ingresado supera el stock disponible ({product.stockQuantity} {product.unitCode}).
            </AppleText>
          ) : null}

          <View style={styles.rowBetween}>
            <AppleButton label="Cancelar" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
            <AppleButton
              label={`Agregar (${formatCLP(computedPrice)})`}
              icon="add-circle-outline"
              disabled={weightKg <= 0 || exceedsStock}
              onPress={() => onConfirm(product, weightKg)}
              style={{ flex: 1.5 }}
            />
          </View>
        </AppleCard>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.52)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  card: { width: '100%', maxWidth: 460, gap: 14, padding: 22 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  thumb: { width: 52, height: 52, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  scaleDisplay: {
    borderRadius: 14,
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  presetBtn: {
    width: '31%',
    flexGrow: 1,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 10,
    alignItems: 'center',
    gap: 2,
  },
});
