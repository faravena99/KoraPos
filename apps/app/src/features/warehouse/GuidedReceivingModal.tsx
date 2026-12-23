import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { bffClient, formatCLP } from '../../shared/api/bffClient';
import { useAppleTheme } from '../../shared/theme/ThemeProvider';
import {
  AppleBadge,
  AppleButton,
  AppleCard,
  AppleInput,
  AppleSegmentedControl,
  AppleText,
} from '../../shared/ui/AppleComponents';
import { playPosBeep } from '../../shared/utils/posSound';
import { QrBarcodeScannerModal } from '../scanner/QrBarcodeScannerModal';
import { OverviewItem, WarehouseRef } from './WarehouseModals';

interface ReceivingLine {
  product: OverviewItem;
  quantity: number;
  unitCost?: number;
  packSummary?: string;
}

export const GuidedReceivingModal: React.FC<{
  visible: boolean;
  products: OverviewItem[];
  warehouses: WarehouseRef[];
  defaultCategoryId?: string;
  defaultUnitId?: string;
  defaultTaxRateId?: string;
  onClose: () => void;
  onCompleted: () => Promise<void>;
}> = ({
  visible,
  products,
  warehouses,
  defaultCategoryId,
  defaultUnitId,
  defaultTaxRateId,
  onClose,
  onCompleted,
}) => {
  const { colors, prefs } = useAppleTheme();
  const { width } = useWindowDimensions();
  const isWide = width >= 860;

  const storageWh = warehouses.find((w) => w.warehouseType === 'STORAGE');
  const floorWh = warehouses.find((w) => w.warehouseType === 'SALES_FLOOR');

  const [destinationId, setDestinationId] = useState('');
  const [searchOrCode, setSearchOrCode] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);

  // Active item being counted (Step 2)
  const [activeProduct, setActiveProduct] = useState<OverviewItem | null>(null);
  const [countMode, setCountMode] = useState<'unit' | 'box'>('unit');
  const [qtyValue, setQtyValue] = useState('12');
  const [unitsPerBox, setUnitsPerBox] = useState('12');
  const [showOptionalDetails, setShowOptionalDetails] = useState(false);
  const [unitCostText, setUnitCostText] = useState('');

  // Express Add for unknown barcode
  const [unknownCode, setUnknownCode] = useState<string | null>(null);
  const [masterMatchBrand, setMasterMatchBrand] = useState<string | null>(null);
  const [quickCategoryId, setQuickCategoryId] = useState<string | null>(null);
  const [quickUnitId, setQuickUnitId] = useState<string | null>(null);
  const [quickCost, setQuickCost] = useState<number | null>(null);
  const [quickName, setQuickName] = useState('');
  const [quickPrice, setQuickPrice] = useState('');
  const [quickQty, setQuickQty] = useState('12');
  const [creatingExpress, setCreatingExpress] = useState(false);

  // Batch list (Step 3)
  const [list, setList] = useState<ReceivingLine[]>([]);
  const [deliveryNote, setDeliveryNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [doneCount, setDoneCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setDestinationId(storageWh?.id || floorWh?.id || '');
      setDoneCount(null);
      setError(null);
      setUnknownCode(null);
    }
  }, [visible, storageWh?.id, floorWh?.id]);

  const filteredProducts = useMemo(() => {
    const q = searchOrCode.trim().toLowerCase();
    if (!q) return products.slice(0, 12);
    return products
      .filter(
        (p) =>
          p.productName.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.primaryCode || '').toLowerCase().includes(q),
      )
      .slice(0, 12);
  }, [products, searchOrCode]);

  const selectProduct = (prod: OverviewItem) => {
    setError(null);
    setUnknownCode(null);
    setActiveProduct(prod);
    setCountMode('unit');
    setQtyValue(prod.allowsDecimal ? '5' : '12');
    setUnitsPerBox('12');
    setUnitCostText(prod.costPrice ? String(prod.costPrice) : '');
    setShowOptionalDetails(false);
  };

  const handleScanOrSubmitCode = async (raw: string) => {
    const code = raw.trim();
    if (!code) return;
    setError(null);

    // Try local match first for instant feedback
    const localMatch = products.find(
      (p) =>
        p.sku.toLowerCase() === code.toLowerCase() ||
        (p.primaryCode || '').toLowerCase() === code.toLowerCase(),
    );
    if (localMatch) {
      playPosBeep('scan', prefs.soundEffects);
      selectProduct(localMatch);
      setSearchOrCode('');
      return;
    }

    // Try BFF lookup (covers secondary QR/EAN codes)
    try {
      const res = await bffClient.request<{ product: { id: string } }>(
        `/catalog/scan/${encodeURIComponent(code)}`,
      );
      const found = products.find((p) => p.productId === res.product.id);
      if (found) {
        playPosBeep('scan', prefs.soundEffects);
        selectProduct(found);
        setSearchOrCode('');
        return;
      }
    } catch {
      // Friendly "New Product Detected" fork + Chilean Master EAN-13 Catalog auto-complete
      setActiveProduct(null);
      setUnknownCode(code);
      setMasterMatchBrand(null);
      setQuickCategoryId(null);
      setQuickUnitId(null);
      setQuickCost(null);
      setQuickName('');
      setQuickPrice('');
      setQuickQty('12');

      try {
        const masterRes = await bffClient.request<{
          found: boolean;
          suggestion: {
            name: string;
            brandName?: string | null;
            categoryId?: string | null;
            unitId?: string | null;
            suggestedPrice: number;
            suggestedCost: number;
          } | null;
        }>(`/catalog/master-lookup/${encodeURIComponent(code)}`);

        if (masterRes.found && masterRes.suggestion) {
          playPosBeep('scan', prefs.soundEffects);
          setQuickName(masterRes.suggestion.name);
          setQuickPrice(String(Math.round(masterRes.suggestion.suggestedPrice)));
          setMasterMatchBrand(masterRes.suggestion.brandName || 'Catálogo Chile');
          setQuickCategoryId(masterRes.suggestion.categoryId || null);
          setQuickUnitId(masterRes.suggestion.unitId || null);
          setQuickCost(masterRes.suggestion.suggestedCost || null);
        } else {
          playPosBeep('error', prefs.soundEffects);
        }
      } catch {
        playPosBeep('error', prefs.soundEffects);
      }
    }
  };

  const computedAddQty = useMemo(() => {
    const n = Number(qtyValue.replace(',', '.'));
    if (!Number.isFinite(n) || n <= 0) return 0;
    if (countMode === 'box' && !activeProduct?.allowsDecimal) {
      const perBox = Math.max(1, Number(unitsPerBox || 1));
      return Number((n * perBox).toFixed(3));
    }
    return Number(n.toFixed(3));
  }, [qtyValue, countMode, unitsPerBox, activeProduct?.allowsDecimal]);

  const handleAddToBatch = () => {
    if (!activeProduct || computedAddQty <= 0) return;
    const packSummary =
      countMode === 'box' && !activeProduct.allowsDecimal
        ? `${qtyValue} cajas × ${unitsPerBox}`
        : undefined;

    setList((prev) => {
      const existing = prev.find((l) => l.product.productId === activeProduct.productId);
      if (existing) {
        return prev.map((l) =>
          l.product.productId === activeProduct.productId
            ? {
                ...l,
                quantity: Number((l.quantity + computedAddQty).toFixed(3)),
                unitCost: unitCostText ? Number(unitCostText) : l.unitCost,
              }
            : l,
        );
      }
      return [
        {
          product: activeProduct,
          quantity: computedAddQty,
          unitCost: unitCostText ? Number(unitCostText) : undefined,
          packSummary,
        },
        ...prev,
      ];
    });

    playPosBeep('scan', prefs.soundEffects);
    setActiveProduct(null);
    setSearchOrCode('');
  };

  const handleExpressCreateAndAdd = async () => {
    if (!unknownCode || !quickName.trim() || !quickPrice || !defaultCategoryId || !defaultUnitId || !defaultTaxRateId) {
      setError('Ingresa al menos el nombre y precio de venta.');
      return;
    }
    setCreatingExpress(true);
    setError(null);
    try {
      const cleanSku = `NEW-${Date.now().toString().slice(-5)}`;
      const created = await bffClient.request<{ product: { id: string; sku: string; name: string; primaryCode: string } }>(
        '/catalog/products',
        {
          method: 'POST',
          body: {
            sku: cleanSku,
            name: quickName.trim(),
            categoryId: quickCategoryId || defaultCategoryId,
            unitId: quickUnitId || defaultUnitId,
            taxRateId: defaultTaxRateId,
            basePrice: Number(quickPrice),
            costPrice: quickCost ?? Math.round(Number(quickPrice) * 0.65),
            minStock: 5,
            primaryCode: unknownCode,
            primaryCodeType: unknownCode.startsWith('QR') ? 'QR' : 'EAN13',
          },
        },
      );

      const newItem: OverviewItem = {
        productId: created.product.id,
        sku: created.product.sku,
        productName: created.product.name,
        categoryName: 'Nuevo',
        unitCode: 'UN',
        allowsDecimal: false,
        basePrice: Number(quickPrice),
        costPrice: Math.round(Number(quickPrice) * 0.65),
        minStock: 5,
        salesFloorQty: 0,
        storageQty: 0,
        totalQty: 0,
        isLowStock: true,
        primaryCode: unknownCode,
      };

      const qty = Math.max(1, Number(quickQty || 1));
      setList((prev) => [{ product: newItem, quantity: qty }, ...prev]);
      setUnknownCode(null);
      setSearchOrCode('');
      playPosBeep('success', prefs.soundEffects);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCreatingExpress(false);
    }
  };

  const handleConfirmBatch = async () => {
    if (list.length === 0 || !destinationId) return;
    setSubmitting(true);
    setError(null);
    try {
      await bffClient.request('/inventory/batch-receive', {
        method: 'POST',
        body: {
          warehouseId: destinationId,
          reason: deliveryNote.trim() || 'Ingreso rápido de mercadería',
          items: list.map((l) => ({
            productId: l.product.productId,
            quantity: l.quantity,
            unitCost: l.unitCost,
          })),
        },
      });
      playPosBeep('success', prefs.soundEffects);
      setDoneCount(list.length);
      setList([]);
      setDeliveryNote('');
      await onCompleted();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const destName = warehouses.find((w) => w.id === destinationId)?.name || 'Bodega';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <AppleCard style={[styles.modalCard, { maxWidth: isWide ? 980 : 540 }]}>
          {/* Header */}
          <View style={styles.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11, flex: 1 }}>
              <View style={[styles.headerIcon, { backgroundColor: colors.successSoft }]}>
                <Ionicons name="cube-outline" size={22} color={colors.success} />
              </View>
              <View style={{ flex: 1 }}>
                <AppleText size={20} weight="700">
                  Ingresar Mercadería
                </AppleText>
                <AppleText size={12} muted>
                  Escanea o toca lo que llegó hoy, indica la cantidad y guarda todo de una vez.
                </AppleText>
              </View>
            </View>
            <Pressable onPress={onClose} style={[styles.closeBtn, { backgroundColor: colors.surfaceSecondary }]}>
              <Ionicons name="close" size={18} color={colors.textPrimary} />
            </Pressable>
          </View>

          {doneCount !== null ? (
            /* Cheerful Success Screen */
            <View style={styles.successState}>
              <View style={[styles.bigCheckCircle, { backgroundColor: colors.successSoft }]}>
                <Ionicons name="checkmark-done" size={38} color={colors.success} />
              </View>
              <AppleText size={24} weight="700">
                ¡Listo! Stock actualizado
              </AppleText>
              <AppleText size={14} muted style={{ textAlign: 'center', maxWidth: 360 }}>
                Se ingresaron {doneCount} {doneCount === 1 ? 'producto' : 'productos'} correctamente en{' '}
                <AppleText size={14} weight="700">{destName}</AppleText>.
              </AppleText>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                <AppleButton
                  label="Ingresar Otro Pedido"
                  icon="add-circle-outline"
                  variant="secondary"
                  onPress={() => setDoneCount(null)}
                />
                <AppleButton label="Volver a Bodega" icon="checkmark" onPress={onClose} />
              </View>
            </View>
          ) : (
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
              {/* Destination Picker: 2 Simple Visual Cards */}
              <View style={{ gap: 6 }}>
                <AppleText size={12} weight="600" muted>
                  ¿DÓNDE VAS A GUARDAR ESTA MERCADERÍA?
                </AppleText>
                <View style={styles.destRow}>
                  {[
                    {
                      wh: storageWh,
                      title: 'En Bodega',
                      sub: 'Almacenamiento / respaldo',
                      icon: 'archive-outline' as const,
                    },
                    {
                      wh: floorWh,
                      title: 'Directo a Sala de Ventas',
                      sub: 'Disponible ya para cobrar en caja',
                      icon: 'storefront-outline' as const,
                    },
                  ]
                    .filter((d) => Boolean(d.wh))
                    .map((d) => {
                      const active = destinationId === d.wh!.id;
                      return (
                        <Pressable
                          key={d.wh!.id}
                          onPress={() => setDestinationId(d.wh!.id)}
                          style={[
                            styles.destCard,
                            {
                              backgroundColor: active ? colors.accentSoft : colors.surfaceSecondary,
                              borderColor: active ? colors.accent : 'transparent',
                              borderWidth: 1.5,
                            },
                          ]}
                        >
                          <View
                            style={[
                              styles.destIcon,
                              { backgroundColor: active ? colors.accent : colors.surface },
                            ]}
                          >
                            <Ionicons name={d.icon} size={18} color={active ? '#FFFFFF' : colors.textPrimary} />
                          </View>
                          <View style={{ flex: 1 }}>
                            <AppleText size={14} weight="700" color={active ? colors.accent : colors.textPrimary}>
                              {d.title}
                            </AppleText>
                            <AppleText size={11} muted>{d.sub}</AppleText>
                          </View>
                          <Ionicons
                            name={active ? 'checkmark-circle' : 'ellipse-outline'}
                            size={19}
                            color={active ? colors.accent : colors.textSecondary}
                          />
                        </Pressable>
                      );
                    })}
                </View>
              </View>

              {error ? (
                <View style={[styles.errBanner, { backgroundColor: colors.dangerSoft }]}>
                  <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
                  <AppleText size={13} weight="600" color={colors.danger}>{error}</AppleText>
                </View>
              ) : null}

              <View style={[styles.columns, isWide ? { flexDirection: 'row' } : { flexDirection: 'column' }]}>
                {/* LEFT COLUMN: Scan / Pick Product + Count Step */}
                <View style={{ flex: 1.35, gap: 12 }}>
                  <View style={styles.scanRow}>
                    <View style={{ flex: 1 }}>
                      <AppleInput
                        icon="barcode-outline"
                        value={searchOrCode}
                        onChangeText={setSearchOrCode}
                        placeholder="Escanea código o busca por nombre..."
                        onSubmitEditing={() => handleScanOrSubmitCode(searchOrCode)}
                      />
                    </View>
                    <AppleButton
                      label="Lector Barras"
                      icon="barcode-outline"
                      variant="secondary"
                      onPress={() => setScannerOpen(true)}
                    />
                  </View>

                  {/* Friendly Express-Add Card for Unknown Barcode */}
                  {unknownCode ? (
                    <View style={[styles.stepBox, { backgroundColor: colors.accentSoft }]}>
                      <View style={styles.rowBetween}>
                        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                          <AppleBadge label={`Producto nuevo: ${unknownCode}`} tone="accent" icon="sparkles-outline" />
                          {masterMatchBrand ? (
                            <AppleBadge
                              label={`Autocompletado · ${masterMatchBrand}`}
                              tone="success"
                              icon="checkmark-circle-outline"
                            />
                          ) : null}
                        </View>
                        <Pressable onPress={() => setUnknownCode(null)}>
                          <AppleText size={12} weight="600" color={colors.accent}>Cancelar</AppleText>
                        </Pressable>
                      </View>
                      <AppleText size={13} muted>
                        {masterMatchBrand
                          ? '¡Encontrado en el Catálogo Maestro Chile! Verifica el precio y súmalo en 1 clic:'
                          : 'No estaba registrado todavía. Créalo en 10 segundos y súmalo a tu recepción:'}
                      </AppleText>
                      <AppleInput
                        label="Nombre del producto"
                        value={quickName}
                        onChangeText={setQuickName}
                        placeholder="Ej: Galletas de Chocolate 150g"
                      />
                      <View style={styles.rowTwo}>
                        <View style={{ flex: 1 }}>
                          <AppleInput
                            label="Precio venta (CLP)"
                            keyboardType="numeric"
                            value={quickPrice}
                            onChangeText={setQuickPrice}
                            placeholder="1500"
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <AppleInput
                            label="¿Cuántos llegaron?"
                            keyboardType="numeric"
                            value={quickQty}
                            onChangeText={setQuickQty}
                            placeholder="12"
                          />
                        </View>
                      </View>
                      <AppleButton
                        label="Crear y Agregar a la Lista"
                        icon="add-circle"
                        loading={creatingExpress}
                        onPress={handleExpressCreateAndAdd}
                      />
                    </View>
                  ) : null}

                  {/* Step 2: Friendly Tactile Counter when a Product is Selected */}
                  {activeProduct ? (
                    <View style={[styles.stepBox, { backgroundColor: colors.bg }]}>
                      <View style={styles.rowBetween}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                          <View style={[styles.thumbLg, { backgroundColor: colors.surface }]}>
                            {activeProduct.imageUrl ? (
                              <Image source={{ uri: activeProduct.imageUrl }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                            ) : (
                              <Ionicons name="cube-outline" size={24} color={colors.textSecondary} />
                            )}
                          </View>
                          <View style={{ flex: 1 }}>
                            <AppleText size={15} weight="700" numberOfLines={1}>
                              {activeProduct.productName}
                            </AppleText>
                            <AppleText size={12} muted tabular>
                              Ahora tienes: {activeProduct.storageQty} en bodega · {activeProduct.salesFloorQty} en sala
                            </AppleText>
                          </View>
                        </View>
                        <Pressable onPress={() => setActiveProduct(null)}>
                          <Ionicons name="close-circle" size={22} color={colors.textSecondary} />
                        </Pressable>
                      </View>

                      {!activeProduct.allowsDecimal ? (
                        <AppleSegmentedControl
                          value={countMode}
                          onChange={(v) => {
                            setCountMode(v as 'unit' | 'box');
                            setQtyValue(v === 'box' ? '1' : '12');
                          }}
                          options={[
                            { label: 'Por Unidad', value: 'unit', icon: 'cube-outline' },
                            { label: 'Por Caja / Pack', value: 'box', icon: 'layers-outline' },
                          ]}
                        />
                      ) : null}

                      {countMode === 'box' && !activeProduct.allowsDecimal ? (
                        <View style={{ gap: 10 }}>
                          <View style={{ gap: 6 }}>
                            <AppleText size={12} weight="600" muted>
                              Tamaño del Pack / Caja (toca uno o escribe)
                            </AppleText>
                            <View style={styles.quickRow}>
                              {[
                                { label: 'Pack ×6', size: '6' },
                                { label: 'Caja ×12', size: '12' },
                                { label: 'Fardo ×24', size: '24' },
                              ].map((preset) => {
                                const active = unitsPerBox === preset.size;
                                return (
                                  <Pressable
                                    key={preset.size}
                                    onPress={() => setUnitsPerBox(preset.size)}
                                    style={[
                                      styles.quickChip,
                                      { backgroundColor: active ? colors.accent : colors.surface },
                                    ]}
                                  >
                                    <AppleText size={12} weight="700" color={active ? '#FFFFFF' : colors.textPrimary}>
                                      {preset.label}
                                    </AppleText>
                                  </Pressable>
                                );
                              })}
                            </View>
                          </View>

                          <View style={styles.rowTwo}>
                            <View style={{ flex: 1.2, gap: 5 }}>
                              <AppleText size={12} weight="600" muted>¿Cuántos packs/cajas?</AppleText>
                              <View style={styles.stepperRow}>
                                <Pressable
                                  onPress={() => setQtyValue(String(Math.max(1, (Number(qtyValue) || 1) - 1)))}
                                  style={[styles.bigStepBtn, { backgroundColor: colors.surface }]}
                                >
                                  <Ionicons name="remove" size={20} color={colors.textPrimary} />
                                </Pressable>
                                <View style={{ flex: 1 }}>
                                  <AppleInput
                                    keyboardType="numeric"
                                    value={qtyValue}
                                    onChangeText={setQtyValue}
                                    style={{ textAlign: 'center', fontWeight: '700', fontSize: 17 }}
                                  />
                                </View>
                                <Pressable
                                  onPress={() => setQtyValue(String((Number(qtyValue) || 0) + 1))}
                                  style={[styles.bigStepBtn, { backgroundColor: colors.surface }]}
                                >
                                  <Ionicons name="add" size={20} color={colors.textPrimary} />
                                </Pressable>
                              </View>
                            </View>
                            <View style={{ flex: 0.8 }}>
                              <AppleInput label="Un. por pack" keyboardType="numeric" value={unitsPerBox} onChangeText={setUnitsPerBox} />
                            </View>
                          </View>

                          <View style={[styles.packPreview, { backgroundColor: colors.successSoft }]}>
                            <Ionicons name="checkmark-circle-outline" size={16} color={colors.success} />
                            <AppleText size={13} weight="700" color={colors.success} tabular>
                              {qtyValue || 0} pack(s) × {unitsPerBox || 0} = +{computedAddQty} unidades
                            </AppleText>
                          </View>
                        </View>
                      ) : (
                        <View style={{ gap: 8 }}>
                          <View style={styles.stepperRow}>
                            <Pressable
                              onPress={() => {
                                const cur = Number(qtyValue.replace(',', '.')) || 0;
                                const step = activeProduct.allowsDecimal ? 0.5 : 1;
                                setQtyValue(String(Math.max(step, Number((cur - step).toFixed(3)))));
                              }}
                              style={[styles.bigStepBtn, { backgroundColor: colors.surface }]}
                            >
                              <Ionicons name="remove" size={22} color={colors.textPrimary} />
                            </Pressable>
                            <View style={{ flex: 1 }}>
                              <AppleInput
                                keyboardType="decimal-pad"
                                value={qtyValue}
                                onChangeText={setQtyValue}
                                style={{ textAlign: 'center', fontWeight: '700', fontSize: 18 }}
                              />
                            </View>
                            <Pressable
                              onPress={() => {
                                const cur = Number(qtyValue.replace(',', '.')) || 0;
                                const step = activeProduct.allowsDecimal ? 0.5 : 1;
                                setQtyValue(String(Number((cur + step).toFixed(3))));
                              }}
                              style={[styles.bigStepBtn, { backgroundColor: colors.surface }]}
                            >
                              <Ionicons name="add" size={22} color={colors.textPrimary} />
                            </Pressable>
                          </View>

                          <View style={styles.quickRow}>
                            {(activeProduct.allowsDecimal ? [1, 2, 5, 10] : [1, 6, 12, 24]).map((n) => (
                              <Pressable
                                key={n}
                                onPress={() => {
                                  const cur = Number(qtyValue.replace(',', '.')) || 0;
                                  setQtyValue(String(Number((cur + n).toFixed(3))));
                                }}
                                style={[styles.quickChip, { backgroundColor: colors.surface }]}
                              >
                                <AppleText size={12} weight="700" color={colors.accent} tabular>
                                  +{n} {activeProduct.unitCode}
                                </AppleText>
                              </Pressable>
                            ))}
                          </View>
                        </View>
                      )}

                      {/* Optional Cost Hidden by Default */}
                      <Pressable onPress={() => setShowOptionalDetails((v) => !v)}>
                        <AppleText size={12} weight="600" color={colors.accent}>
                          {showOptionalDetails ? 'Ocultar costo unitario' : '+ Agregar costo unitario (opcional)'}
                        </AppleText>
                      </Pressable>

                      {showOptionalDetails ? (
                        <AppleInput
                          label="Costo de compra unitario (CLP)"
                          keyboardType="numeric"
                          value={unitCostText}
                          onChangeText={setUnitCostText}
                          placeholder={String(activeProduct.costPrice)}
                        />
                      ) : null}

                      <AppleButton
                        label={`Agregar a la Lista (+${computedAddQty} ${activeProduct.unitCode})`}
                        icon="add-circle"
                        size="lg"
                        disabled={computedAddQty <= 0}
                        onPress={handleAddToBatch}
                      />
                    </View>
                  ) : null}

                  {/* Visual Quick-Tap Product Picker */}
                  <View style={{ gap: 6 }}>
                    <AppleText size={11} weight="700" muted>
                      TOCA UN PRODUCTO QUE LLEGÓ:
                    </AppleText>
                    <View style={styles.pickGrid}>
                      {filteredProducts.map((p) => {
                        const inList = list.find((l) => l.product.productId === p.productId);
                        return (
                          <Pressable
                            key={p.productId}
                            onPress={() => selectProduct(p)}
                            style={[
                              styles.pickTile,
                              {
                                backgroundColor: inList ? colors.successSoft : colors.surfaceSecondary,
                                borderColor: inList ? colors.success : 'transparent',
                                borderWidth: inList ? 1.5 : 0,
                              },
                            ]}
                          >
                            <View style={[styles.pickThumb, { backgroundColor: colors.surface }]}>
                              {p.imageUrl ? (
                                <Image source={{ uri: p.imageUrl }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                              ) : (
                                <Ionicons name="cube-outline" size={18} color={colors.textSecondary} />
                              )}
                            </View>
                            <View style={{ flex: 1 }}>
                              <AppleText size={12} weight="600" numberOfLines={1}>
                                {p.productName}
                              </AppleText>
                              <AppleText size={11} muted tabular>
                                {inList ? `+${inList.quantity} en lista` : `Total: ${p.totalQty} ${p.unitCode}`}
                              </AppleText>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </View>

                {/* RIGHT COLUMN: Batch Receiving List ("Lista de lo que llegó hoy") */}
                <View style={[styles.batchPane, { backgroundColor: colors.bg }]}>
                  <View style={styles.rowBetween}>
                    <AppleText size={15} weight="700">
                      Lista de Recepción ({list.length})
                    </AppleText>
                    {list.length > 0 ? (
                      <Pressable onPress={() => setList([])}>
                        <AppleText size={12} weight="600" color={colors.danger}>Limpiar</AppleText>
                      </Pressable>
                    ) : null}
                  </View>

                  {list.length === 0 ? (
                    <View style={styles.emptyList}>
                      <Ionicons name="clipboard-outline" size={32} color={colors.textSecondary} />
                      <AppleText size={13} weight="600" style={{ marginTop: 8 }}>
                        Aún no agregas productos
                      </AppleText>
                      <AppleText size={12} muted style={{ textAlign: 'center' }}>
                        Escanea o toca los productos a la izquierda y se irán sumando aquí antes de guardar.
                      </AppleText>
                    </View>
                  ) : (
                    <View style={{ gap: 8, flex: 1 }}>
                      {list.map((line) => (
                        <View
                          key={line.product.productId}
                          style={[styles.batchRow, { backgroundColor: colors.surface }]}
                        >
                          <View style={{ flex: 1 }}>
                            <AppleText size={13} weight="600" numberOfLines={1}>
                              {line.product.productName}
                            </AppleText>
                            <AppleText size={11} muted>
                              {line.packSummary ? `${line.packSummary} · ` : ''}
                              {line.unitCost ? `Costo ${formatCLP(line.unitCost)}` : destName}
                            </AppleText>
                          </View>
                          <AppleBadge label={`+${line.quantity} ${line.product.unitCode}`} tone="success" />
                          <Pressable
                            onPress={() =>
                              setList((prev) => prev.filter((x) => x.product.productId !== line.product.productId))
                            }
                          >
                            <Ionicons name="close-circle" size={19} color={colors.textSecondary} />
                          </Pressable>
                        </View>
                      ))}
                    </View>
                  )}

                  <View style={{ gap: 10, marginTop: 12 }}>
                    <AppleInput
                      icon="document-text-outline"
                      value={deliveryNote}
                      onChangeText={setDeliveryNote}
                      placeholder="Nota opcional (ej: Pedido martes / Factura 123)"
                    />
                    <AppleButton
                      label={
                        list.length > 0
                          ? `Confirmar Ingreso (${list.length} ${list.length === 1 ? 'producto' : 'productos'})`
                          : 'Agrega productos para guardar'
                      }
                      icon="checkmark-circle"
                      variant="success"
                      size="lg"
                      disabled={list.length === 0}
                      loading={submitting}
                      onPress={handleConfirmBatch}
                    />
                  </View>
                </View>
              </View>
            </ScrollView>
          )}
        </AppleCard>
      </View>

      <QrBarcodeScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={handleScanOrSubmitCode}
      />
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 10, 14, 0.56)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: { width: '100%', maxHeight: '92%', padding: 22, gap: 14, borderRadius: 22 },
  headerIcon: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  closeBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  rowTwo: { flexDirection: 'row', gap: 10 },
  destRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  destCard: {
    flex: 1,
    minWidth: 220,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
  },
  destIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  errBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10 },
  columns: { gap: 16 },
  scanRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  stepBox: { borderRadius: 15, padding: 14, gap: 11 },
  thumbLg: { width: 50, height: 50, borderRadius: 11, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bigStepBtn: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  quickRow: { flexDirection: 'row', gap: 6 },
  quickChip: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  packPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  pickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pickTile: {
    width: '48%',
    minWidth: 160,
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 8,
    borderRadius: 12,
  },
  pickThumb: { width: 38, height: 38, borderRadius: 9, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  batchPane: {
    flex: 1,
    borderRadius: 16,
    padding: 15,
    justifyContent: 'space-between',
    gap: 10,
  },
  emptyList: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 30, gap: 4 },
  batchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 11,
  },
  successState: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 10 },
  bigCheckCircle: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
});
