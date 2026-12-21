import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { bffClient, BFF_URL, formatCLP } from '../../shared/api/bffClient';
import { useAppleTheme } from '../../shared/theme/ThemeProvider';
import {
  AppleBadge,
  AppleButton,
  AppleCard,
  AppleInput,
  AppleSegmentedControl,
  AppleStatCard,
  AppleText,
} from '../../shared/ui/AppleComponents';
import { QrBarcodeScannerModal } from '../scanner/QrBarcodeScannerModal';
import { GuidedReceivingModal } from './GuidedReceivingModal';
import {
  CreateProductModal,
  OverviewItem,
  StockOperationModal,
  StockOpMode,
  WarehouseRef,
} from './WarehouseModals';

interface KardexRow {
  id: string;
  movementType: string;
  quantityDelta: number;
  balanceAfter: number;
  reason: string;
  warehouseName: string;
  productName: string;
  performedByName: string;
  createdAt: string;
}

interface CatalogRef {
  warehouses: WarehouseRef[];
  categories: Array<{ id: string; name: string }>;
  units: Array<{ id: string; code: string; name: string }>;
  taxRates: Array<{ id: string; name: string }>;
}

const MOVEMENT_LABEL: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'accent' }> = {
  IN_PURCHASE: { label: 'Compra / Ingreso', tone: 'success' },
  IN_INITIAL: { label: 'Stock Inicial', tone: 'success' },
  IN_TRANSFER: { label: 'Traspaso Entrada', tone: 'accent' },
  IN_RETURN: { label: 'Devolución', tone: 'accent' },
  OUT_SALE: { label: 'Venta POS', tone: 'warning' },
  OUT_TRANSFER: { label: 'Traspaso Salida', tone: 'accent' },
  OUT_WASTE: { label: 'Merma', tone: 'danger' },
  ADJUSTMENT_IN: { label: 'Ajuste (+)', tone: 'success' },
  ADJUSTMENT_OUT: { label: 'Ajuste (-)', tone: 'danger' },
};

export const WarehouseScreen: React.FC = () => {
  const { colors } = useAppleTheme();
  const { width } = useWindowDimensions();
  const isCompact = width < 720;

  const [tab, setTab] = useState<'inventory' | 'kardex'>('inventory');
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [items, setItems] = useState<OverviewItem[]>([]);
  const [summary, setSummary] = useState({ totalSkus: 0, lowStockCount: 0, totalCostValue: 0 });
  const [kardex, setKardex] = useState<KardexRow[]>([]);
  const [refs, setRefs] = useState<CatalogRef>({ warehouses: [], categories: [], units: [], taxRates: [] });

  // Modals
  const [scannerOpen, setScannerOpen] = useState(false);
  const [guidedReceivingOpen, setGuidedReceivingOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [opModal, setOpModal] = useState<{ product: OverviewItem; mode: StockOpMode } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadData = async (query = search, onlyLow = lowStockOnly) => {
    try {
      const qs = new URLSearchParams();
      if (query.trim()) qs.set('q', query.trim());
      if (onlyLow) qs.set('lowStockOnly', 'true');

      const [ovRes, kRes, rRes] = await Promise.all([
        bffClient.request<{
          items: OverviewItem[];
          summary: { totalSkus: number; lowStockCount: number; totalCostValue: number };
        }>(`/inventory/overview?${qs.toString()}`),
        bffClient.request<{ items: KardexRow[] }>('/inventory/kardex?limit=60'),
        bffClient.request<CatalogRef>('/catalog/reference'),
      ]);

      setItems(ovRes.items);
      setSummary(ovRes.summary);
      setKardex(kRes.items);
      setRefs(rRes);
    } catch (e) {
      setFeedback({ type: 'err', text: (e as Error).message });
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Real-time SSE sync so stock updates immediately when any cashier sells
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof EventSource === 'undefined') return;
    const es = new EventSource(`${BFF_URL}/events/stream`);
    const refresh = () => loadData(search, lowStockOnly);
    es.addEventListener('inventory.stock.changed', refresh);
    return () => {
      es.removeEventListener('inventory.stock.changed', refresh);
      es.close();
    };
  }, [search, lowStockOnly]);

  const handleScanQr = async (code: string) => {
    try {
      const res = await bffClient.request<{ product: { id: string } }>(`/catalog/scan/${encodeURIComponent(code)}`);
      const found = items.find((i) => i.productId === res.product.id);
      if (found) {
        setOpModal({ product: found, mode: 'IN_PURCHASE' });
      } else {
        await loadData('', false);
        setFeedback({ type: 'ok', text: `Código ${code} localizado. Búscalo en la lista para operar.` });
      }
    } catch (e) {
      setFeedback({ type: 'err', text: (e as Error).message });
    }
  };

  const handleStockOperation = async (payload: {
    mode: StockOpMode;
    warehouseId: string;
    productId: string;
    quantity: number;
    reason: string;
    unitCost?: number;
  }) => {
    setFeedback(null);
    if (payload.mode === 'TRANSFER') {
      const storage = refs.warehouses.find((w) => w.warehouseType === 'STORAGE');
      const floor = refs.warehouses.find((w) => w.warehouseType === 'SALES_FLOOR');
      if (!storage || !floor) throw new Error('Faltan bodegas configuradas');
      await bffClient.request('/inventory/transfer', {
        method: 'POST',
        body: {
          fromWarehouseId: storage.id,
          toWarehouseId: floor.id,
          productId: payload.productId,
          quantity: payload.quantity,
          reason: payload.reason,
        },
      });
      setFeedback({ type: 'ok', text: `Reposición completada: +${payload.quantity} transferidos a Sala de Ventas.` });
    } else {
      await bffClient.request('/inventory/movements', {
        method: 'POST',
        body: {
          warehouseId: payload.warehouseId,
          productId: payload.productId,
          movementType: payload.mode,
          quantity: payload.quantity,
          unitCost: payload.unitCost,
          reason: payload.reason,
        },
      });
      setFeedback({ type: 'ok', text: 'Movimiento registrado en el Kardex inmutable.' });
    }
    await loadData();
  };

  const handleCreateProduct = async (payload: {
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
  }) => {
    await bffClient.request('/catalog/products', { method: 'POST', body: payload });
    setFeedback({ type: 'ok', text: `Producto "${payload.name}" creado con código ${payload.primaryCode}.` });
    await loadData();
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.container}>
      {/* Header */}
      <View style={styles.headerRow}>
        <View>
          <AppleText size={24} weight="700">
            Bodega e Inventario
          </AppleText>
          <AppleText size={13} muted>
            Ingresa mercadería en 3 pasos, repón la sala de ventas y revisa tu stock al instante.
          </AppleText>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <AppleButton
            label="Ingresar Mercadería"
            icon="add-circle"
            variant="success"
            onPress={() => setGuidedReceivingOpen(true)}
          />
          <AppleButton
            label="Nuevo Producto"
            icon="pricetag-outline"
            variant="secondary"
            onPress={() => setCreateModalOpen(true)}
          />
          <AppleButton
            label="Lector Barras"
            icon="barcode-outline"
            variant="secondary"
            onPress={() => setScannerOpen(true)}
          />
        </View>
      </View>

      {/* Beginner-Friendly 3-Doorway Quick Action Cards ("Puerta de Entrada") */}
      <View style={styles.doorwayRow}>
        <Pressable
          onPress={() => setGuidedReceivingOpen(true)}
          style={[styles.doorwayCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
        >
          <View style={[styles.doorwayIcon, { backgroundColor: colors.successSoft }]}>
            <Ionicons name="cube" size={22} color={colors.success} />
          </View>
          <View style={{ flex: 1 }}>
            <AppleText size={15} weight="700">1. Llegó Mercadería</AppleText>
            <AppleText size={12} muted>Pistolea lo que llegó por pack o unidad</AppleText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
        </Pressable>

        <Pressable
          onPress={() => {
            const firstReady = items.find((i) => i.storageQty > 0);
            if (firstReady) setOpModal({ product: firstReady, mode: 'TRANSFER' });
          }}
          style={[styles.doorwayCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
        >
          <View style={[styles.doorwayIcon, { backgroundColor: colors.accentSoft }]}>
            <Ionicons name="storefront" size={22} color={colors.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <AppleText size={15} weight="700">2. Pasar a la Sala</AppleText>
            <AppleText size={12} muted>Lleva productos desde bodega a las góndolas</AppleText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
        </Pressable>

        <Pressable
          onPress={() => {
            const next = !lowStockOnly;
            setLowStockOnly(next);
            setTab('inventory');
            loadData(search, next);
          }}
          style={[styles.doorwayCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
        >
          <View style={[styles.doorwayIcon, { backgroundColor: colors.warningSoft }]}>
            <Ionicons name="cart" size={22} color={colors.warning} />
          </View>
          <View style={{ flex: 1 }}>
            <AppleText size={15} weight="700">3. Qué Falta Comprar</AppleText>
            <AppleText size={12} muted>
              {summary.lowStockCount > 0
                ? `${summary.lowStockCount} productos por agotarse`
                : 'Todo tu stock está saludable'}
            </AppleText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
        </Pressable>
      </View>

      {/* 4 Financial & Operational KPIs */}
      <View style={styles.kpiRow}>
        <AppleStatCard
          label="Valor Inventario"
          value={formatCLP(summary.totalCostValue)}
          icon="cash-outline"
          tone="success"
        />
        <AppleStatCard
          label="Productos Activos"
          value={String(summary.totalSkus)}
          icon="cube-outline"
          tone="accent"
        />
        <Pressable
          style={{ flex: 1, minWidth: 180 }}
          onPress={() => {
            const next = !lowStockOnly;
            setLowStockOnly(next);
            setTab('inventory');
            loadData(search, next);
          }}
        >
          <AppleStatCard
            label={lowStockOnly ? 'Viendo por Agotarse' : 'Por Agotarse'}
            value={String(summary.lowStockCount)}
            icon="warning-outline"
            tone={summary.lowStockCount > 0 ? 'danger' : 'success'}
          />
        </Pressable>
        <AppleStatCard
          label="Movimientos"
          value={String(kardex.length)}
          icon="swap-vertical-outline"
          tone="accent"
        />
      </View>

      {feedback ? (
        <View
          style={[
            styles.banner,
            { backgroundColor: feedback.type === 'err' ? colors.dangerSoft : colors.successSoft },
          ]}
        >
          <Ionicons
            name={feedback.type === 'err' ? 'alert-circle-outline' : 'checkmark-circle-outline'}
            size={17}
            color={feedback.type === 'err' ? colors.danger : colors.success}
          />
          <AppleText size={13} weight="600" color={feedback.type === 'err' ? colors.danger : colors.success}>
            {feedback.text}
          </AppleText>
        </View>
      ) : null}

      {/* Clean Search + Tabs Toolbar */}
      <AppleCard style={{ padding: 14, gap: 12, marginBottom: 16 }}>
        <View style={styles.toolbarRow}>
          <View style={{ flex: 1.4, minWidth: 220 }}>
            <AppleInput
              icon="search-outline"
              value={search}
              onChangeText={(txt) => {
                setSearch(txt);
                loadData(txt, lowStockOnly);
              }}
              placeholder="Buscar por nombre o código de barras..."
            />
          </View>
          <View style={{ flex: 1, minWidth: 240 }}>
            <AppleSegmentedControl
              value={tab}
              onChange={(v) => setTab(v as 'inventory' | 'kardex')}
              options={[
                { label: `Mi Stock (${items.length})`, value: 'inventory', icon: 'layers-outline' },
                { label: `Historial (${kardex.length})`, value: 'kardex', icon: 'list-outline' },
              ]}
            />
          </View>
          {tab === 'inventory' ? (
            <Pressable
              onPress={() => {
                const next = !lowStockOnly;
                setLowStockOnly(next);
                loadData(search, next);
              }}
              style={[
                styles.filterPill,
                {
                  backgroundColor: lowStockOnly ? colors.dangerSoft : colors.surfaceSecondary,
                },
              ]}
            >
              <Ionicons
                name="alert-circle-outline"
                size={15}
                color={lowStockOnly ? colors.danger : colors.textSecondary}
              />
              <AppleText size={12} weight="600" color={lowStockOnly ? colors.danger : colors.textPrimary}>
                Por Agotarse
              </AppleText>
            </Pressable>
          ) : null}
        </View>
      </AppleCard>

      {/* TAB 1: Multi-Location Inventory Table */}
      {tab === 'inventory' ? (
        <AppleCard noPadding style={{ overflow: 'hidden' }}>
          {!isCompact ? (
            <View style={[styles.tableHead, { backgroundColor: colors.surfaceSecondary, borderBottomColor: colors.borderSubtle }]}>
              <AppleText size={11} weight="700" muted style={{ flex: 2.2 }}>PRODUCTO</AppleText>
              <AppleText size={11} weight="700" muted style={{ flex: 1 }}>SALA DE VENTAS</AppleText>
              <AppleText size={11} weight="700" muted style={{ flex: 0.9 }}>BODEGA</AppleText>
              <AppleText size={11} weight="700" muted style={{ flex: 1.5, textAlign: 'right' }}>ACCIONES RÁPIDAS</AppleText>
            </View>
          ) : null}

          {items.map((item) => {
            const healthRatio = Math.min(1, item.salesFloorQty / Math.max(item.minStock * 2, 1));
            const healthColor = item.salesFloorQty <= 0
              ? colors.danger
              : item.isLowStock
                ? colors.warning
                : colors.success;

            return (
              <View
                key={item.productId}
                style={[styles.stockRow, { borderBottomColor: colors.borderSubtle }]}
              >
                {/* Product Identity */}
                <View style={{ flex: 2.2, minWidth: 210, flexDirection: 'row', alignItems: 'center', gap: 11 }}>
                  <View style={[styles.thumb, { backgroundColor: colors.bg }]}>
                    {item.imageUrl ? (
                      <Image source={{ uri: item.imageUrl }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                    ) : (
                      <Ionicons name="cube-outline" size={20} color={colors.textSecondary} />
                    )}
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <AppleText size={14} weight="600" numberOfLines={1}>
                      {item.productName}
                    </AppleText>
                    <AppleText size={11} muted numberOfLines={1}>
                      {item.sku} · {item.categoryName} · {item.primaryCode ?? 'Sin código'}
                    </AppleText>
                    <AppleText size={11} muted tabular>
                      Venta {formatCLP(item.basePrice)} · Costo {formatCLP(item.costPrice)}
                    </AppleText>
                  </View>
                </View>

                {/* Sales Floor + Health Bar */}
                <View style={{ flex: 1, minWidth: 120, gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <AppleText size={14} weight="700" color={healthColor} tabular>
                      {item.salesFloorQty} {item.unitCode}
                    </AppleText>
                    {item.isLowStock ? <AppleBadge label="Bajo" tone="danger" /> : null}
                  </View>
                  <View style={[styles.healthTrack, { backgroundColor: colors.surfaceSecondary }]}>
                    <View
                      style={[
                        styles.healthFill,
                        { width: `${Math.max(8, Math.round(healthRatio * 100))}%`, backgroundColor: healthColor },
                      ]}
                    />
                  </View>
                  <AppleText size={10} muted tabular>
                    Mínimo: {item.minStock} {item.unitCode}
                  </AppleText>
                </View>

                {/* Backroom Storage */}
                <View style={{ flex: 0.9, minWidth: 95 }}>
                  <AppleBadge
                    label={`${item.storageQty} ${item.unitCode}`}
                    icon="archive-outline"
                    tone={item.storageQty > 0 ? 'neutral' : 'warning'}
                  />
                </View>

                {/* 1-Click Actions */}
                <View style={styles.rowActions}>
                  <AppleButton
                    label="Recibir"
                    icon="arrow-down-outline"
                    size="sm"
                    variant="secondary"
                    onPress={() => setOpModal({ product: item, mode: 'IN_PURCHASE' })}
                  />
                  <AppleButton
                    label="Reponer"
                    icon="swap-horizontal-outline"
                    size="sm"
                    variant="primary"
                    disabled={item.storageQty <= 0}
                    onPress={() => setOpModal({ product: item, mode: 'TRANSFER' })}
                  />
                  <Pressable
                    onPress={() => setOpModal({ product: item, mode: 'OUT_WASTE' })}
                    style={[styles.wasteIconBtn, { backgroundColor: colors.dangerSoft }]}
                  >
                    <Ionicons name="trash-outline" size={15} color={colors.danger} />
                  </Pressable>
                </View>
              </View>
            );
          })}
        </AppleCard>
      ) : (
        /* TAB 2: Immutable Double-Entry Kardex Timeline */
        <AppleCard noPadding style={{ overflow: 'hidden' }}>
          {kardex.map((k) => {
            const meta = MOVEMENT_LABEL[k.movementType] || { label: k.movementType, tone: 'accent' as const };
            return (
              <View key={k.id} style={[styles.kardexRow, { borderBottomColor: colors.borderSubtle }]}>
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <AppleBadge label={meta.label} tone={meta.tone} />
                    <AppleText size={14} weight="600">
                      {k.productName}
                    </AppleText>
                  </View>
                  <AppleText size={12} muted>
                    {k.warehouseName} · {k.reason} · {k.performedByName} · {new Date(k.createdAt).toLocaleString('es-CL')}
                  </AppleText>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  <AppleText
                    size={16}
                    weight="700"
                    color={k.quantityDelta > 0 ? colors.success : colors.danger}
                    tabular
                  >
                    {k.quantityDelta > 0 ? `+${k.quantityDelta}` : k.quantityDelta}
                  </AppleText>
                  <AppleText size={11} muted tabular>
                    Saldo: {k.balanceAfter}
                  </AppleText>
                </View>
              </View>
            );
          })}
        </AppleCard>
      )}

      <QrBarcodeScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={handleScanQr}
      />

      <StockOperationModal
        visible={Boolean(opModal)}
        product={opModal?.product ?? null}
        initialMode={opModal?.mode ?? 'IN_PURCHASE'}
        warehouses={refs.warehouses}
        onClose={() => setOpModal(null)}
        onSubmit={handleStockOperation}
      />

      <GuidedReceivingModal
        visible={guidedReceivingOpen}
        products={items}
        warehouses={refs.warehouses}
        defaultCategoryId={refs.categories[0]?.id}
        defaultUnitId={refs.units.find((u) => u.code === 'UN')?.id || refs.units[0]?.id}
        defaultTaxRateId={refs.taxRates[0]?.id}
        onClose={() => setGuidedReceivingOpen(false)}
        onCompleted={async () => {
          setFeedback({ type: 'ok', text: '¡Ingreso de mercadería guardado y stock actualizado!' });
          await loadData();
        }}
      />

      <CreateProductModal
        visible={createModalOpen}
        categories={refs.categories}
        units={refs.units}
        taxRates={refs.taxRates}
        onClose={() => setCreateModalOpen(false)}
        onCreate={handleCreateProduct}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { padding: 20, maxWidth: 1320, width: '100%', alignSelf: 'center', paddingBottom: 48 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 16,
  },
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 16 },
  doorwayRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 14 },
  doorwayCard: {
    flex: 1,
    minWidth: 250,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  doorwayIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    marginBottom: 14,
  },
  toolbarRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
  },
  tableHead: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  stockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexWrap: 'wrap',
  },
  thumb: { width: 46, height: 46, borderRadius: 11, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  healthTrack: { height: 5, borderRadius: 999, overflow: 'hidden', width: '100%', maxWidth: 110 },
  healthFill: { height: '100%', borderRadius: 999 },
  rowActions: { flex: 1.5, minWidth: 190, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 7 },
  wasteIconBtn: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  kardexRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
