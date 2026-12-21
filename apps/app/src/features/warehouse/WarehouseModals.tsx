import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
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

export interface OverviewItem {
  productId: string;
  sku: string;
  productName: string;
  imageUrl?: string | null;
  categoryName: string;
  unitCode: string;
  allowsDecimal: boolean;
  basePrice: number;
  costPrice: number;
  minStock: number;
  salesFloorQty: number;
  storageQty: number;
  totalQty: number;
  isLowStock: boolean;
  primaryCode: string | null;
}

export interface WarehouseRef {
  id: string;
  name: string;
  warehouseType: 'STORAGE' | 'SALES_FLOOR';
}

export type StockOpMode = 'IN_PURCHASE' | 'TRANSFER' | 'OUT_WASTE' | 'ADJUSTMENT_IN';

export const StockOperationModal: React.FC<{
  visible: boolean;
  product: OverviewItem | null;
  initialMode: StockOpMode;
  warehouses: WarehouseRef[];
  onClose: () => void;
  onSubmit: (payload: {
    mode: StockOpMode;
    warehouseId: string;
    productId: string;
    quantity: number;
    reason: string;
    unitCost?: number;
  }) => Promise<void>;
}> = ({ visible, product, initialMode, warehouses, onClose, onSubmit }) => {
  const { colors } = useAppleTheme();
  const [mode, setMode] = useState<StockOpMode>(initialMode);
  const [targetWarehouseId, setTargetWarehouseId] = useState('');
  const [qtyText, setQtyText] = useState('10');
  const [unitCostText, setUnitCostText] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const storageWh = warehouses.find((w) => w.warehouseType === 'STORAGE');
  const floorWh = warehouses.find((w) => w.warehouseType === 'SALES_FLOOR');

  useEffect(() => {
    if (visible && product) {
      setMode(initialMode);
      setQtyText(product.allowsDecimal ? '2.5' : '10');
      setUnitCostText(String(product.costPrice || ''));
      setTargetWarehouseId(
        initialMode === 'IN_PURCHASE'
          ? storageWh?.id || floorWh?.id || ''
          : floorWh?.id || storageWh?.id || '',
      );
      setReason(
        initialMode === 'IN_PURCHASE'
          ? 'Recepción de proveedor'
          : initialMode === 'TRANSFER'
            ? 'Reposición Bodega → Sala de Ventas'
            : initialMode === 'OUT_WASTE'
              ? 'Merma / producto dañado'
              : 'Ajuste de conteo físico',
      );
    }
  }, [visible, product, initialMode, storageWh?.id, floorWh?.id]);

  if (!product) return null;

  const qtyNum = Number(qtyText.replace(',', '.'));
  const invalidQty = !Number.isFinite(qtyNum) || qtyNum <= 0;
  const transferExceedsStorage = mode === 'TRANSFER' && qtyNum > product.storageQty;

  const handleSave = async () => {
    if (invalidQty || transferExceedsStorage) return;
    setSubmitting(true);
    try {
      await onSubmit({
        mode,
        warehouseId: targetWarehouseId || floorWh?.id || storageWh?.id || '',
        productId: product.productId,
        quantity: qtyNum,
        reason: reason.trim() || 'Operación de bodega',
        unitCost: mode === 'IN_PURCHASE' && unitCostText ? Number(unitCostText) : undefined,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <AppleCard style={styles.modalCard}>
          <View style={styles.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11, flex: 1 }}>
              <View style={[styles.thumb, { backgroundColor: colors.bg }]}>
                {product.imageUrl ? (
                  <Image source={{ uri: product.imageUrl }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                ) : (
                  <Ionicons name="cube-outline" size={22} color={colors.textSecondary} />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <AppleText size={16} weight="700" numberOfLines={1}>
                  {product.productName}
                </AppleText>
                <AppleText size={12} muted tabular>
                  {product.sku} · Sala: {product.salesFloorQty} {product.unitCode} · Bodega: {product.storageQty} {product.unitCode}
                </AppleText>
              </View>
            </View>
            <Pressable onPress={onClose} style={[styles.closeBtn, { backgroundColor: colors.surfaceSecondary }]}>
              <Ionicons name="close" size={17} color={colors.textPrimary} />
            </Pressable>
          </View>

          <AppleSegmentedControl
            value={mode}
            onChange={(v) => setMode(v as StockOpMode)}
            options={[
              { label: 'Recibir', value: 'IN_PURCHASE', icon: 'arrow-down-circle-outline' },
              { label: 'Reponer', value: 'TRANSFER', icon: 'swap-horizontal-outline' },
              { label: 'Merma', value: 'OUT_WASTE', icon: 'trash-outline' },
            ]}
          />

          {mode === 'TRANSFER' ? (
            <View style={[styles.transferFlowBox, { backgroundColor: colors.bg }]}>
              <View style={{ alignItems: 'center', flex: 1 }}>
                <AppleText size={11} muted>ORIGEN</AppleText>
                <AppleText size={13} weight="700">Bodega Principal</AppleText>
                <AppleBadge label={`${product.storageQty} ${product.unitCode}`} tone="neutral" />
              </View>
              <Ionicons name="arrow-forward" size={20} color={colors.accent} />
              <View style={{ alignItems: 'center', flex: 1 }}>
                <AppleText size={11} muted>DESTINO</AppleText>
                <AppleText size={13} weight="700">Sala de Ventas</AppleText>
                <AppleBadge label={`${product.salesFloorQty} ${product.unitCode}`} tone="accent" />
              </View>
            </View>
          ) : warehouses.length > 1 ? (
            <View style={{ gap: 6 }}>
              <AppleText size={12} weight="600" muted>
                Ubicación
              </AppleText>
              <AppleSegmentedControl
                value={targetWarehouseId}
                onChange={setTargetWarehouseId}
                options={warehouses.map((w) => ({ label: w.name, value: w.id }))}
              />
            </View>
          ) : null}

          <View style={styles.rowTwo}>
            <View style={{ flex: 1 }}>
              <AppleInput
                label={`Cantidad (${product.unitCode})`}
                icon="layers-outline"
                keyboardType="decimal-pad"
                value={qtyText}
                onChangeText={setQtyText}
              />
            </View>
            {mode === 'IN_PURCHASE' ? (
              <View style={{ flex: 1 }}>
                <AppleInput
                  label="Costo Unitario (CLP)"
                  icon="pricetag-outline"
                  keyboardType="numeric"
                  value={unitCostText}
                  onChangeText={setUnitCostText}
                  placeholder={String(product.costPrice)}
                />
              </View>
            ) : null}
          </View>

          <AppleInput
            label="Motivo / N° Guía o Factura"
            icon="document-text-outline"
            value={reason}
            onChangeText={setReason}
          />

          {transferExceedsStorage ? (
            <AppleText size={12} weight="600" color={colors.danger}>
              Stock insuficiente en Bodega Principal (disponible: {product.storageQty} {product.unitCode}).
            </AppleText>
          ) : null}

          <View style={styles.rowBetween}>
            <AppleButton label="Cancelar" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
            <AppleButton
              label={
                mode === 'IN_PURCHASE'
                  ? 'Confirmar Ingreso'
                  : mode === 'TRANSFER'
                    ? 'Transferir a Sala'
                    : 'Registrar Merma'
              }
              icon="checkmark-circle-outline"
              variant={mode === 'OUT_WASTE' ? 'danger' : 'primary'}
              disabled={invalidQty || transferExceedsStorage}
              loading={submitting}
              onPress={handleSave}
              style={{ flex: 1.5 }}
            />
          </View>
        </AppleCard>
      </View>
    </Modal>
  );
};

export const CreateProductModal: React.FC<{
  visible: boolean;
  categories: Array<{ id: string; name: string }>;
  units: Array<{ id: string; code: string; name: string }>;
  taxRates: Array<{ id: string; name: string }>;
  onClose: () => void;
  onCreate: (payload: {
    sku: string;
    name: string;
    categoryId: string;
    unitId: string;
    taxRateId: string;
    basePrice: number;
    costPrice: number;
    minStock: number;
    primaryCode: string;
    imageUrl?: string;
  }) => Promise<void>;
}> = ({ visible, categories, units, taxRates, onClose, onCreate }) => {
  const { colors } = useAppleTheme();
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [basePrice, setBasePrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [minStock, setMinStock] = useState('5');
  const [primaryCode, setPrimaryCode] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      if (!categoryId && categories[0]) setCategoryId(categories[0].id);
      const defaultUn = units.find((u) => u.code === 'UN') || units[0];
      if (!unitId && defaultUn) setUnitId(defaultUn.id);
    }
  }, [visible, categories, units, categoryId, unitId]);

  const simpleUnits = units.filter((u) => u.code === 'UN' || u.code === 'KG');

  const handleSave = async () => {
    if (!sku.trim() || !name.trim() || !basePrice) return;
    setSaving(true);
    try {
      await onCreate({
        sku: sku.trim().toUpperCase(),
        name: name.trim(),
        categoryId: categoryId || categories[0]?.id,
        unitId: unitId || units[0]?.id,
        taxRateId: taxRates[0]?.id,
        basePrice: Number(basePrice),
        costPrice: Number(costPrice || 0),
        minStock: Number(minStock || 5),
        primaryCode: primaryCode.trim() || `QR-${sku.trim().toUpperCase()}`,
        imageUrl: imageUrl.trim() || undefined,
      });
      setSku('');
      setName('');
      setBasePrice('');
      setCostPrice('');
      setPrimaryCode('');
      setImageUrl('');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <AppleCard style={[styles.modalCard, { maxWidth: 540, maxHeight: '90%' }]}>
          <View style={styles.rowBetween}>
            <View>
              <AppleText size={19} weight="700">
                Nuevo Producto en Catálogo
              </AppleText>
              <AppleText size={12} muted>
                Se registra en 3NF con su código QR/EAN-13 principal
              </AppleText>
            </View>
            <Pressable onPress={onClose} style={[styles.closeBtn, { backgroundColor: colors.surfaceSecondary }]}>
              <Ionicons name="close" size={17} color={colors.textPrimary} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
            <View style={styles.rowTwo}>
              <View style={{ flex: 1 }}>
                <AppleInput label="Código Interno (SKU)" value={sku} onChangeText={setSku} placeholder="Ej: BEB-010" autoCapitalize="characters" />
              </View>
              <View style={{ flex: 1.4 }}>
                <AppleInput label="Código de Barras (EAN-13 / Envase)" value={primaryCode} onChangeText={setPrimaryCode} placeholder="Pistolea el envase..." />
              </View>
            </View>

            <AppleInput label="Nombre del Producto" value={name} onChangeText={setName} placeholder="Ej: Jugo Manzana 1L" />

            {categories.length > 0 ? (
              <View style={{ gap: 6 }}>
                <AppleText size={12} weight="600" muted>Categoría</AppleText>
                <View style={styles.chipWrap}>
                  {categories.map((c) => {
                    const active = c.id === categoryId;
                    return (
                      <Pressable
                        key={c.id}
                        onPress={() => setCategoryId(c.id)}
                        style={[
                          styles.miniChip,
                          { backgroundColor: active ? colors.accent : colors.surfaceSecondary },
                        ]}
                      >
                        <AppleText size={12} weight="600" color={active ? '#FFFFFF' : colors.textPrimary}>
                          {c.name}
                        </AppleText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {simpleUnits.length > 0 ? (
              <View style={{ gap: 6 }}>
                <AppleText size={12} weight="600" muted>
                  ¿Cómo se vende en caja? (Ej: Pepsi 3L = Por Unidad; Pan/Fruta = Por Kilo)
                </AppleText>
                <AppleSegmentedControl
                  value={unitId}
                  onChange={setUnitId}
                  options={simpleUnits.map((u) => ({
                    label: u.code === 'KG' ? 'Por Kilo (Balanza)' : 'Por Unidad (Botella / Paquete)',
                    value: u.id,
                    icon: u.code === 'KG' ? 'scale-outline' : 'cube-outline',
                  }))}
                />
              </View>
            ) : null}

            <View style={styles.rowTwo}>
              <View style={{ flex: 1 }}>
                <AppleInput label="Precio Venta (CLP)" keyboardType="numeric" value={basePrice} onChangeText={setBasePrice} placeholder="1990" />
              </View>
              <View style={{ flex: 1 }}>
                <AppleInput label="Costo (CLP)" keyboardType="numeric" value={costPrice} onChangeText={setCostPrice} placeholder="1100" />
              </View>
              <View style={{ flex: 0.8 }}>
                <AppleInput label="Stock Mín." keyboardType="numeric" value={minStock} onChangeText={setMinStock} placeholder="5" />
              </View>
            </View>

            <AppleInput
              label="URL de Imagen (Opcional)"
              value={imageUrl}
              onChangeText={setImageUrl}
              placeholder="https://images.unsplash.com/..."
              autoCapitalize="none"
            />
          </ScrollView>

          <View style={styles.rowBetween}>
            <AppleButton label="Cancelar" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
            <AppleButton
              label={`Crear Producto ${basePrice ? `(${formatCLP(Number(basePrice))})` : ''}`}
              icon="add-circle-outline"
              disabled={!sku.trim() || !name.trim() || !basePrice}
              loading={saving}
              onPress={handleSave}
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
    backgroundColor: 'rgba(10, 10, 14, 0.56)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: { width: '100%', maxWidth: 480, gap: 14, padding: 22, borderRadius: 22 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  rowTwo: { flexDirection: 'row', gap: 10 },
  thumb: { width: 48, height: 48, borderRadius: 11, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  closeBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  transferFlowBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 14,
    gap: 10,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  miniChip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999 },
});
