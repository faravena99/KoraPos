import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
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
import {
  enqueueOfflineSale,
  isLikelyNetworkError,
  loadOfflineSalesQueue,
  QueuedOfflineSale,
  removeOfflineSale,
} from '../../shared/utils/offlineSaleQueue';
import { playPosBeep } from '../../shared/utils/posSound';
import { printThermalReceipt } from '../../shared/utils/thermalPrinter';
import { QrBarcodeScannerModal } from '../scanner/QrBarcodeScannerModal';
import {
  BillCounterWidget,
  CashDrawerMovementModal,
  CashSessionDetail,
  CloseShiftModal,
  SessionHistoryItem,
  ShiftHistoryModal,
  ZReportModal,
  ZReportSummary,
} from './CashRegisterModals';
import { CheckoutPaymentModal, PaymentMethodRef } from './CheckoutPaymentModal';
import { PosNumpad } from './PosNumpad';
import { RecentSalesModal, SaleSummaryRow } from './RecentSalesModal';
import { WeighableProduct, WeightScaleModal } from './WeightScaleModal';

interface ProductItem {
  id: string;
  sku: string;
  name: string;
  imageUrl?: string | null;
  basePrice: number;
  taxRatePercent: number;
  stockQuantity: number;
  minStock?: number;
  categoryId?: string;
  categoryName: string;
  unitCode: string;
  allowsDecimal?: boolean;
}

interface CartLine {
  product: ProductItem;
  quantity: number;
}

interface ReferenceData {
  categories: Array<{ id: string; code: string; name: string }>;
  cashRegisters: Array<{ id: string; code: string; name: string }>;
  paymentMethods: PaymentMethodRef[];
}

interface ReceiptData {
  receiptNumber: string;
  subtotalAmount: number;
  taxAmount: number;
  totalAmount: number;
  changeAmount: number;
  offlinePending?: boolean;
  items: Array<{ productName: string; quantity: number; lineTotal: number }>;
}

export const PosScreen: React.FC = () => {
  const { colors, isDark, prefs } = useAppleTheme();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const isCompact = width < 640;
  const dockWidth = width >= 1180 ? 410 : width >= 920 ? 355 : 325;
  const pluCols = width >= 1420 ? 3 : width >= 1024 ? 2 : 1;
  const pluWidth = (pluCols === 1 ? '100%' : `${Math.floor(100 / pluCols) - 2}%`) as `${number}%`;

  const [session, setSession] = useState<CashSessionDetail | null>(null);
  const [history, setHistory] = useState<SessionHistoryItem[]>([]);
  const [recentSales, setRecentSales] = useState<SaleSummaryRow[]>([]);
  const [refData, setRefData] = useState<ReferenceData>({
    categories: [],
    cashRegisters: [],
    paymentMethods: [],
  });
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Cashier register state
  const [cart, setCart] = useState<CartLine[]>([]);
  const [heldCart, setHeldCart] = useState<CartLine[] | null>(null);
  const [lastScanned, setLastScanned] = useState<{ name: string; price: number; sku: string } | null>(null);
  const [qtyMultiplier, setQtyMultiplier] = useState(1);
  const [scanInput, setScanInput] = useState('');
  const scanInputRef = useRef<TextInput>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [showSalesModal, setShowSalesModal] = useState(false);
  const [weighingProduct, setWeighingProduct] = useState<{ product: ProductItem; initialKg?: number } | null>(null);

  // Open / Close / History modals
  const [selectedRegisterId, setSelectedRegisterId] = useState('');
  const [openingAmount, setOpeningAmount] = useState('50000');
  const [showOpenBillCounter, setShowOpenBillCounter] = useState(false);
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [showDrawerModal, setShowDrawerModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [zReport, setZReport] = useState<ZReportSummary | null>(null);

  // Direct 1-click payment state + Split/Mixed payment mode
  const [selectedPaymentMethodId, setSelectedPaymentMethodId] = useState('');
  const [tenderedAmount, setTenderedAmount] = useState('');
  const [referenceCode, setReferenceCode] = useState('');
  const [splitMode, setSplitMode] = useState(false);
  const [splitCashAmount, setSplitCashAmount] = useState('');
  const [showInlineNumpad, setShowInlineNumpad] = useState(false);

  // Checkout & Offline-First state
  const [processingSale, setProcessingSale] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isOffline, setIsOffline] = useState(
    Platform.OS === 'web' && typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [offlineQueue, setOfflineQueue] = useState<QueuedOfflineSale[]>(() => loadOfflineSalesQueue());
  const [syncingOffline, setSyncingOffline] = useState(false);

  const syncOfflineQueue = async () => {
    const pending = loadOfflineSalesQueue();
    if (pending.length === 0 || syncingOffline) return;
    setSyncingOffline(true);
    let synced = 0;
    try {
      for (const item of pending) {
        try {
          await bffClient.request('/pos/sales', {
            method: 'POST',
            idempotencyKey: item.idempotencyKey,
            body: item.body,
          });
          setOfflineQueue(removeOfflineSale(item.idempotencyKey));
          synced++;
        } catch (err) {
          if (isLikelyNetworkError(err)) {
            break; // Still offline; retry later
          }
          // Non-network error (e.g. session closed): keep in queue and surface message
          setFeedback({ type: 'err', text: `Pendiente ${item.localReceiptNumber}: ${(err as Error).message}` });
          break;
        }
      }
      if (synced > 0) {
        setFeedback({ type: 'ok', text: `${synced} venta(s) offline sincronizadas correctamente con el servidor.` });
        await loadPosData();
      }
    } finally {
      setSyncingOffline(false);
    }
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onOnline = () => {
      setIsOffline(false);
      syncOfflineQueue();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    if (navigator.onLine && loadOfflineSalesQueue().length > 0) {
      syncOfflineQueue();
    }
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const loadPosData = async () => {
    try {
      const [sesRes, refRes, prodRes, histRes, salesRes] = await Promise.all([
        bffClient.request<{ session: CashSessionDetail | null }>('/pos/sessions/current'),
        bffClient.request<ReferenceData>('/catalog/reference'),
        bffClient.request<{ items: ProductItem[] }>('/catalog/products'),
        bffClient.request<{ items: SessionHistoryItem[] }>('/pos/sessions/history?limit=15'),
        bffClient.request<{ items: SaleSummaryRow[] }>('/pos/sales?limit=25'),
      ]);
      setSession(sesRes.session);
      setRefData(refRes);
      setProducts(prodRes.items);
      setHistory(histRes.items);
      setRecentSales(salesRes.items);
      if (!selectedRegisterId && refRes.cashRegisters[0]) {
        setSelectedRegisterId(refRes.cashRegisters[0].id);
      }
      if (!selectedPaymentMethodId && refRes.paymentMethods[0]) {
        const cash = refRes.paymentMethods.find((p) => p.code === 'CASH') || refRes.paymentMethods[0];
        setSelectedPaymentMethodId(cash.id);
      }
    } catch (e) {
      playPosBeep('error', prefs.soundEffects);
      setFeedback({ type: 'err', text: (e as Error).message });
    }
  };

  useEffect(() => {
    loadPosData();
  }, []);

  // Real-time authenticated SSE multi-screen stock & sales sync (Pub/Sub Outbox -> Ticketed SSE)
  useEffect(() => {
    return bffClient.openAuthenticatedEventSource(
      ['inventory.stock.changed', 'pos.sale.completed', 'pos.sale.voided'],
      () => {
        loadPosData();
      },
    );
  }, []);

  // Supermarket keyboard shortcuts on Web (F2 scanner, F4 QR camera, F8 hold/resume, F9 checkout)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!session) return;
      if (e.key === 'F2') {
        e.preventDefault();
        scanInputRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        setScannerOpen(true);
      } else if (e.key === 'F8') {
        e.preventDefault();
        handleHoldOrResume();
      } else if (e.key === 'F9' && cart.length > 0 && selectedPaymentMethodId) {
        e.preventDefault();
        handleDirectCheckout();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session, cart, heldCart, selectedPaymentMethodId, tenderedAmount, referenceCode]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchesCat = selectedCategory === 'ALL' || p.categoryId === selectedCategory;
      const q = searchQuery.trim().toLowerCase();
      const matchesQuery = !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [products, selectedCategory, searchQuery]);

  const addProductToCart = (product: ProductItem, baseQty = 1, skipScalePrompt = false) => {
    if (product.allowsDecimal && !skipScalePrompt) {
      const existing = cart.find((l) => l.product.id === product.id);
      setWeighingProduct({ product, initialKg: existing?.quantity });
      return;
    }

    const qtyToAdd = skipScalePrompt ? baseQty : baseQty * qtyMultiplier;
    playPosBeep('scan', prefs.soundEffects);
    setLastScanned({ name: product.name, price: product.basePrice, sku: product.sku });
    setQtyMultiplier(1);
    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (existing) {
        const nextQty = skipScalePrompt
          ? Number(qtyToAdd.toFixed(3))
          : Number((existing.quantity + qtyToAdd).toFixed(3));
        return prev.map((l) => (l.product.id === product.id ? { ...l, quantity: nextQty } : l));
      }
      return [{ product, quantity: Number(qtyToAdd.toFixed(3)) }, ...prev];
    });
  };

  const handleScanCode = async (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    setFeedback(null);
    try {
      const res = await bffClient.request<{
        product: ProductItem & { packQuantity?: number; embeddedWeightKg?: number | null };
      }>(`/catalog/scan/${encodeURIComponent(code)}`);
      if (res.product.embeddedWeightKg && res.product.embeddedWeightKg > 0) {
        addProductToCart(res.product, res.product.embeddedWeightKg, true);
        setFeedback({
          type: 'ok',
          text: `Etiqueta balanza: ${res.product.name} (${res.product.embeddedWeightKg.toFixed(3)} ${res.product.unitCode})`,
        });
      } else {
        addProductToCart(res.product, res.product.packQuantity || 1);
      }
      setScanInput('');
    } catch (e) {
      playPosBeep('error', prefs.soundEffects);
      setFeedback({ type: 'err', text: (e as Error).message });
    }
  };

  const cartItemsCount = useMemo(
    () => cart.reduce((a, b) => a + (b.product.allowsDecimal ? 1 : b.quantity), 0),
    [cart],
  );
  const cartTotal = useMemo(
    () => cart.reduce((acc, line) => acc + line.product.basePrice * line.quantity, 0),
    [cart],
  );
  const cartNet = useMemo(() => Math.round(cartTotal / 1.19), [cartTotal]);
  const cartIva = useMemo(() => cartTotal - cartNet, [cartTotal, cartNet]);

  const orderedPaymentMethods = useMemo(() => {
    const order = ['CASH', 'DEBIT_CARD', 'CREDIT_CARD', 'TRANSFER'];
    return [...refData.paymentMethods].sort((a, b) => {
      const ia = order.indexOf(a.code);
      const ib = order.indexOf(b.code);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [refData.paymentMethods]);

  const selectedPaymentMethod = useMemo(
    () => orderedPaymentMethods.find((pm) => pm.id === selectedPaymentMethodId) ?? orderedPaymentMethods[0],
    [orderedPaymentMethods, selectedPaymentMethodId],
  );
  const isCashPayment = selectedPaymentMethod?.code === 'CASH';
  const tenderedNum = tenderedAmount ? Number(tenderedAmount) : Math.round(cartTotal);
  const estimatedChange = isCashPayment && tenderedNum > cartTotal ? tenderedNum - Math.round(cartTotal) : 0;
  const insufficientCash = isCashPayment && tenderedAmount !== '' && tenderedNum < Math.round(cartTotal);

  const handleDirectCheckout = async () => {
    if (!selectedPaymentMethod || cart.length === 0 || processingSale) return;
    const totalRounded = Math.round(cartTotal);

    if (splitMode) {
      const cashMethod = orderedPaymentMethods.find((m) => m.code === 'CASH');
      const cardMethod = orderedPaymentMethods.find((m) => m.code === 'DEBIT_CARD') || orderedPaymentMethods.find((m) => m.code !== 'CASH');
      const cashPart = Number(splitCashAmount || 0);
      const cardPart = totalRounded - cashPart;
      if (!cashMethod || !cardMethod || cashPart <= 0 || cardPart <= 0) {
        setFeedback({ type: 'err', text: 'En pago mixto, el monto en efectivo debe ser mayor a $0 y menor al total.' });
        return;
      }
      setProcessingSale(true);
      setFeedback(null);
      try {
        const idempotencyKey = `sale-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        const res = await bffClient.request<{ sale: ReceiptData }>('/pos/sales', {
          method: 'POST',
          idempotencyKey,
          body: {
            cashSessionId: session!.id,
            items: cart.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
            payments: [
              { paymentMethodId: cashMethod.id, amount: cashPart, tenderedAmount: cashPart },
              { paymentMethodId: cardMethod.id, amount: cardPart, tenderedAmount: cardPart, referenceCode: referenceCode.trim() || 'PAGO-MIXTO' },
            ],
          },
        });
        playPosBeep('success', prefs.soundEffects);
        setReceipt(res.sale);
        setCart([]);
        setLastScanned(null);
        setSplitMode(false);
        setSplitCashAmount('');
        setReferenceCode('');
        await loadPosData();
      } catch (e) {
        setFeedback({ type: 'err', text: (e as Error).message });
      } finally {
        setProcessingSale(false);
      }
      return;
    }

    if (insufficientCash) return;
    await handleConfirmPayment({
      paymentMethodId: selectedPaymentMethod.id,
      tenderedAmount: isCashPayment ? tenderedNum : totalRounded,
      referenceCode: referenceCode.trim() || undefined,
    });
    setTenderedAmount('');
    setReferenceCode('');
    setShowInlineNumpad(false);
  };

  const handleHoldOrResume = () => {
    if (cart.length > 0 && !heldCart) {
      setHeldCart(cart);
      setCart([]);
      setLastScanned(null);
      setFeedback({ type: 'ok', text: 'Venta puesta en espera. Puedes atender al siguiente cliente.' });
    } else if (heldCart) {
      setCart(heldCart);
      setHeldCart(null);
      setFeedback({ type: 'ok', text: 'Venta en espera retomada en caja.' });
    }
  };

  const handleVoidLastLine = () => {
    if (cart.length === 0) return;
    setCart((prev) => prev.slice(1));
  };

  const handleOpenSession = async () => {
    setFeedback(null);
    try {
      const res = await bffClient.request<{ session: CashSessionDetail }>('/pos/sessions/open', {
        method: 'POST',
        body: { cashRegisterId: selectedRegisterId, openingAmount: Number(openingAmount || 0) },
      });
      setSession(res.session);
      setShowOpenBillCounter(false);
      await loadPosData();
    } catch (e) {
      playPosBeep('error', prefs.soundEffects);
      setFeedback({ type: 'err', text: (e as Error).message });
    }
  };

  const handleCloseSession = async (
    countedAmount: number,
    cardCountedAmount: number | undefined,
    notes: string,
  ) => {
    if (!session) return;
    const res = await bffClient.request<ZReportSummary>(`/pos/sessions/${session.id}/close`, {
      method: 'POST',
      body: { countedAmount, cardCountedAmount, notes: notes || undefined },
    });
    setShowCloseModal(false);
    setSession(null);
    setCart([]);
    setHeldCart(null);
    setLastScanned(null);
    setZReport(res);
    await loadPosData();
  };

  const handleConfirmPayment = async (params: {
    paymentMethodId: string;
    tenderedAmount: number;
    referenceCode?: string;
  }) => {
    if (!session || cart.length === 0) return;
    setProcessingSale(true);
    setFeedback(null);
    const idempotencyKey = `sale-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const roundedTotal = Math.round(cartTotal);
    const roundedTendered = Math.round(params.tenderedAmount);
    const saleBody = {
      cashSessionId: session.id,
      items: cart.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
      payments: [
        {
          paymentMethodId: params.paymentMethodId,
          amount: roundedTotal,
          tenderedAmount: roundedTendered,
          referenceCode: params.referenceCode,
        },
      ],
    };

    try {
      const res = await bffClient.request<{ sale: ReceiptData }>('/pos/sales', {
        method: 'POST',
        idempotencyKey,
        body: saleBody,
      });
      setCheckoutModalOpen(false);
      setMobileCartOpen(false);
      playPosBeep('success', prefs.soundEffects);
      setReceipt(res.sale);
      setCart([]);
      setLastScanned(null);
      await loadPosData();
    } catch (e) {
      if (isLikelyNetworkError(e)) {
        const localReceiptNumber = `OFF-${Date.now().toString().slice(-6)}`;
        const updatedQueue = enqueueOfflineSale({
          idempotencyKey,
          localReceiptNumber,
          createdAt: new Date().toISOString(),
          body: saleBody,
          totalAmount: roundedTotal,
        });
        setOfflineQueue(updatedQueue);
        setIsOffline(true);
        setCheckoutModalOpen(false);
        setMobileCartOpen(false);
        playPosBeep('success', prefs.soundEffects);
        setReceipt({
          receiptNumber: localReceiptNumber,
          subtotalAmount: cartNet,
          taxAmount: cartIva,
          totalAmount: roundedTotal,
          changeAmount: Math.max(0, roundedTendered - roundedTotal),
          offlinePending: true,
          items: cart.map((l) => ({
            productName: l.product.name,
            quantity: l.quantity,
            lineTotal: Math.round(l.product.basePrice * l.quantity),
          })),
        });
        setCart([]);
        setLastScanned(null);
        setFeedback({
          type: 'ok',
          text: `Venta ${localReceiptNumber} guardada en modo sin conexión. Se sincronizará automáticamente al volver Internet.`,
        });
      } else {
        setFeedback({ type: 'err', text: (e as Error).message });
        setCheckoutModalOpen(false);
      }
    } finally {
      setProcessingSale(false);
    }
  };

  // ==================== CLOSED REGISTER SCREEN ====================
  if (!session) {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.centerWrap}>
        <View style={{ width: '100%', maxWidth: 480, gap: 16 }}>
          <AppleCard style={{ gap: 18, padding: isCompact ? 20 : 28 }}>
            <View style={styles.rowBetween}>
              <View style={[styles.openIconCircle, { backgroundColor: colors.accentSoft }]}>
                <Ionicons name="calculator-outline" size={26} color={colors.accent} />
              </View>
              <AppleButton
                label="Historial"
                icon="time-outline"
                size="sm"
                variant="secondary"
                onPress={() => setShowHistoryModal(true)}
              />
            </View>

            <View style={{ gap: 4 }}>
              <AppleBadge label="Caja Cerrada" tone="warning" icon="lock-closed-outline" />
              <AppleText size={24} weight="700" style={{ marginTop: 6 }}>
                Apertura de Caja
              </AppleText>
              <AppleText size={14} muted>
                Selecciona tu terminal y declara el fondo inicial para comenzar el turno.
              </AppleText>
            </View>

            {refData.cashRegisters.length > 0 ? (
              <AppleSegmentedControl
                value={selectedRegisterId}
                onChange={setSelectedRegisterId}
                options={refData.cashRegisters.map((r) => ({ label: r.name, value: r.id }))}
              />
            ) : null}

            <View style={{ gap: 8 }}>
              <View style={styles.rowBetween}>
                <AppleText size={12} weight="600" muted>
                  Fondo Inicial en Efectivo (CLP)
                </AppleText>
                <Pressable onPress={() => setShowOpenBillCounter((v) => !v)}>
                  <AppleText size={12} weight="600" color={colors.accent}>
                    {showOpenBillCounter ? 'Ocultar billetes' : 'Contar billetes'}
                  </AppleText>
                </Pressable>
              </View>
              <AppleInput
                icon="cash-outline"
                keyboardType="numeric"
                value={openingAmount}
                onChangeText={setOpeningAmount}
                placeholder="50000"
              />
              {showOpenBillCounter ? (
                <BillCounterWidget onTotalChange={(sum) => setOpeningAmount(String(sum))} />
              ) : null}
            </View>

            {isOffline || offlineQueue.length > 0 ? (
            <View
              style={[
                styles.banner,
                { backgroundColor: colors.warningSoft, justifyContent: 'space-between', flexWrap: 'wrap' },
              ]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <Ionicons name="cloud-offline-outline" size={16} color={colors.warning} />
                <AppleText size={13} weight="600" color={colors.warning}>
                  {isOffline
                    ? `Sin conexión · Caja operativa en modo offline (${offlineQueue.length} pendiente(s))`
                    : `${offlineQueue.length} venta(s) offline pendientes de sincronizar`}
                </AppleText>
              </View>
              {offlineQueue.length > 0 ? (
                <AppleButton
                  label={syncingOffline ? 'Sincronizando...' : 'Sincronizar ahora'}
                  icon="sync-outline"
                  size="sm"
                  variant="secondary"
                  loading={syncingOffline}
                  onPress={syncOfflineQueue}
                />
              ) : null}
            </View>
          ) : null}

          {feedback ? (
              <AppleText size={13} color={feedback.type === 'err' ? colors.danger : colors.success}>
                {feedback.text}
              </AppleText>
            ) : null}

            <AppleButton
              label="Abrir Caja y Comenzar Turno"
              icon="lock-open-outline"
              size="lg"
              onPress={handleOpenSession}
            />
          </AppleCard>
        </View>

        <ZReportModal report={zReport} onClose={() => setZReport(null)} />
        <ShiftHistoryModal
          visible={showHistoryModal}
          items={history}
          onClose={() => setShowHistoryModal(false)}
        />
      </ScrollView>
    );
  }

  // ==================== STAGE 1: CLEAN, SPACIOUS CASHIER DOCK (SQUARE/SHOPIFY PATTERN) ====================
  const renderCashierRegisterPanel = (inModal = false) => (
    <View style={[styles.dockInner, inModal ? { maxHeight: '100%' } : { flex: 1 }]}>
      {/* 1. Premium Digital Cashier Visor */}
      <View style={{ gap: 10 }}>
        <View style={[styles.visorBox, { backgroundColor: isDark ? '#050507' : '#141418' }]}>
          <View style={styles.rowBetween}>
            <AppleText size={11} weight="600" color="#8E8E98" numberOfLines={1} style={{ flex: 1 }}>
              {lastScanned ? `${lastScanned.sku} · ${lastScanned.name}` : 'VISOR DE CAJA · LISTO'}
            </AppleText>
            <View style={styles.visorPill}>
              <AppleText size={11} weight="700" color="#30D158" tabular>
                {cartItemsCount} {cartItemsCount === 1 ? 'ÍTEM' : 'ÍTEMS'}
              </AppleText>
            </View>
          </View>
          <View style={[styles.rowBetween, { marginTop: 6, alignItems: 'flex-end' }]}>
            <View>
              <AppleText size={10} weight="600" color="#8E8E98">
                TOTAL A PAGAR
              </AppleText>
              <AppleText size={32} weight="700" color="#FFFFFF" tabular>
                {formatCLP(cartTotal)}
              </AppleText>
            </View>
            {estimatedChange > 0 ? (
              <View style={{ alignItems: 'flex-end' }}>
                <AppleText size={10} weight="700" color="#30D158">
                  VUELTO A ENTREGAR
                </AppleText>
                <AppleText size={24} weight="700" color="#30D158" tabular>
                  {formatCLP(estimatedChange)}
                </AppleText>
              </View>
            ) : (
              <View style={{ alignItems: 'flex-end', gap: 2 }}>
                <AppleText size={11} color="#8E8E98" tabular>
                  Neto {formatCLP(cartNet)}
                </AppleText>
                <AppleText size={11} color="#8E8E98" tabular>
                  IVA 19% {formatCLP(cartIva)}
                </AppleText>
              </View>
            )}
          </View>
        </View>

        {/* Cashier Action Strip */}
        <View style={styles.actionKeysRow}>
          <Pressable
            onPress={handleHoldOrResume}
            style={[
              styles.actionKey,
              { backgroundColor: heldCart ? colors.warningSoft : colors.surfaceSecondary },
            ]}
          >
            <Ionicons
              name={heldCart ? 'play-outline' : 'pause-outline'}
              size={14}
              color={heldCart ? colors.warning : colors.textPrimary}
            />
            <AppleText size={12} weight="600" color={heldCart ? colors.warning : colors.textPrimary}>
              {heldCart ? 'Retomar' : 'En Espera'}
            </AppleText>
          </Pressable>

          <Pressable
            onPress={handleVoidLastLine}
            disabled={cart.length === 0}
            style={[
              styles.actionKey,
              { backgroundColor: colors.surfaceSecondary, opacity: cart.length ? 1 : 0.42 },
            ]}
          >
            <Ionicons name="return-up-back-outline" size={14} color={colors.textPrimary} />
            <AppleText size={12} weight="600">
              Borrar Últ.
            </AppleText>
          </Pressable>

          <Pressable
            onPress={() => {
              setCart([]);
              setLastScanned(null);
            }}
            disabled={cart.length === 0}
            style={[
              styles.actionKey,
              { backgroundColor: colors.dangerSoft, opacity: cart.length ? 1 : 0.42 },
            ]}
          >
            <Ionicons name="trash-outline" size={14} color={colors.danger} />
            <AppleText size={12} weight="600" color={colors.danger}>
              Cancelar
            </AppleText>
          </Pressable>
        </View>
      </View>

      {/* 2. Generous, Spacious Register Tape ("Cinta de Boleta") */}
      <View style={[styles.tapeBox, { backgroundColor: colors.bg }]}>
        <View style={[styles.tapeHeader, { borderBottomColor: colors.borderSubtle }]}>
          <AppleText size={10} weight="700" muted style={{ width: 70 }}>
            CANT / PESO
          </AppleText>
          <AppleText size={10} weight="700" muted style={{ flex: 1 }}>
            ARTÍCULO
          </AppleText>
          <AppleText size={10} weight="700" muted style={{ width: 70, textAlign: 'right' }}>
            SUBTOTAL
          </AppleText>
        </View>

        {cart.length === 0 ? (
          <View style={styles.emptyTape}>
            <View style={[styles.emptyIconCircle, { backgroundColor: colors.surface }]}>
              <Ionicons name="barcode-outline" size={26} color={colors.textSecondary} />
            </View>
            <AppleText size={14} weight="600" style={{ marginTop: 10 }}>
              Caja lista para escanear
            </AppleText>
            <AppleText size={12} muted style={{ textAlign: 'center', maxWidth: 230, marginTop: 2 }}>
              Escanea un código QR/barras o selecciona productos del catálogo PLU
            </AppleText>
          </View>
        ) : (
          <ScrollView style={{ flex: 1 }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
            {cart.map((line, idx) => (
              <View
                key={line.product.id}
                style={[
                  styles.tapeRow,
                  {
                    borderBottomColor: colors.borderSubtle,
                    backgroundColor: idx === 0 ? colors.accentSoft : 'transparent',
                  },
                ]}
              >
                {line.product.allowsDecimal ? (
                  <Pressable
                    onPress={() => setWeighingProduct({ product: line.product, initialKg: line.quantity })}
                    style={[styles.weightPill, { backgroundColor: colors.surface }]}
                  >
                    <Ionicons name="scale-outline" size={11} color={colors.accent} />
                    <AppleText size={11} weight="700" color={colors.accent} tabular>
                      {line.quantity.toFixed(3)} {line.product.unitCode}
                    </AppleText>
                  </Pressable>
                ) : (
                  <View style={styles.qtyControls}>
                    <Pressable
                      onPress={() =>
                        setCart((prev) =>
                          prev
                            .map((l) => (l.product.id === line.product.id ? { ...l, quantity: l.quantity - 1 } : l))
                            .filter((l) => l.quantity > 0),
                        )
                      }
                      style={[styles.qtyMini, { backgroundColor: colors.surface }]}
                    >
                      <Ionicons name="remove" size={13} color={colors.textPrimary} />
                    </Pressable>
                    <AppleText size={13} weight="700" tabular style={{ minWidth: 20, textAlign: 'center' }}>
                      {line.quantity}
                    </AppleText>
                    <Pressable
                      onPress={() => addProductToCart(line.product, 1, true)}
                      style={[styles.qtyMini, { backgroundColor: colors.surface }]}
                    >
                      <Ionicons name="add" size={13} color={colors.textPrimary} />
                    </Pressable>
                  </View>
                )}

                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                  {line.product.imageUrl ? (
                    <Image source={{ uri: line.product.imageUrl }} style={styles.tapeThumb} resizeMode="cover" />
                  ) : null}
                  <View style={{ flex: 1 }}>
                    <AppleText size={13} weight="600" numberOfLines={1}>
                      {line.product.name}
                    </AppleText>
                    <AppleText size={11} muted tabular>
                      {formatCLP(line.product.basePrice)}
                      {line.product.allowsDecimal ? `/${line.product.unitCode}` : ''}
                    </AppleText>
                  </View>
                </View>

                <AppleText size={14} weight="700" tabular style={{ width: 68, textAlign: 'right' }}>
                  {formatCLP(Math.round(line.product.basePrice * line.quantity))}
                </AppleText>
              </View>
            ))}
          </ScrollView>
        )}
      </View>

      {/* 3. ULTRA-FAST 1-CLICK DIRECT PAYMENT BLOCK (ALL INFO VISIBLE AT ONCE!) */}
      <View style={{ gap: 8 }}>
        {/* Single-Row Sleek Payment Method Selector + Split Payment Toggle */}
        <View style={[styles.payRow, { backgroundColor: colors.bg }]}>
          {orderedPaymentMethods.map((pm) => {
            const active = !splitMode && pm.id === selectedPaymentMethod?.id;
            const shortLabel =
              pm.code === 'CASH'
                ? 'Efectivo'
                : pm.code === 'DEBIT_CARD'
                  ? 'Débito'
                  : pm.code === 'CREDIT_CARD'
                    ? 'Crédito'
                    : 'Transf.';
            return (
              <Pressable
                key={pm.id}
                onPress={() => {
                  setSplitMode(false);
                  setSelectedPaymentMethodId(pm.id);
                }}
                style={[
                  styles.payTab,
                  active && {
                    backgroundColor: colors.surface,
                    shadowColor: colors.shadow,
                    shadowOffset: { width: 0, height: 1 },
                    shadowOpacity: 1,
                    shadowRadius: 4,
                  },
                ]}
              >
                <AppleText
                  size={12}
                  weight={active ? '700' : '500'}
                  color={active ? colors.accent : colors.textSecondary}
                >
                  {shortLabel}
                </AppleText>
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => {
              setSplitMode((v) => !v);
              if (!splitCashAmount && cartTotal > 0) {
                setSplitCashAmount(String(Math.floor(cartTotal / 2 / 100) * 100));
              }
            }}
            style={[
              styles.payTab,
              splitMode && {
                backgroundColor: colors.accentSoft,
              },
            ]}
          >
            <AppleText size={12} weight={splitMode ? '700' : '500'} color={splitMode ? colors.accent : colors.textSecondary}>
              Mixto
            </AppleText>
          </Pressable>
        </View>

        {/* Contextual Compact Payment Strip */}
        {splitMode ? (
          <View style={{ gap: 6 }}>
            <View style={styles.directCashRow}>
              <View style={{ flex: 1 }}>
                <AppleInput
                  icon="cash-outline"
                  keyboardType="numeric"
                  value={splitCashAmount}
                  onChangeText={setSplitCashAmount}
                  placeholder="Parte en Efectivo"
                />
              </View>
              <View style={[styles.splitRemainderPill, { backgroundColor: colors.accentSoft }]}>
                <AppleText size={10} weight="600" color={colors.accent}>
                  DÉBITO
                </AppleText>
                <AppleText size={13} weight="700" color={colors.accent} tabular>
                  {formatCLP(Math.max(0, Math.round(cartTotal) - Number(splitCashAmount || 0)))}
                </AppleText>
              </View>
            </View>
          </View>
        ) : isCashPayment ? (
          <View style={{ gap: 6 }}>
            <View style={styles.directCashRow}>
              <View style={{ flex: 1 }}>
                <AppleInput
                  icon="cash-outline"
                  keyboardType="numeric"
                  value={tenderedAmount}
                  onChangeText={setTenderedAmount}
                  placeholder={cartTotal > 0 ? `Exacto ${formatCLP(cartTotal)}` : 'Efectivo recibido'}
                  onSubmitEditing={handleDirectCheckout}
                />
              </View>
              <Pressable
                onPress={() => setShowInlineNumpad((v) => !v)}
                style={[
                  styles.miniSquareBtn,
                  { backgroundColor: showInlineNumpad ? colors.accentSoft : colors.surfaceSecondary },
                ]}
              >
                <Ionicons
                  name="keypad-outline"
                  size={17}
                  color={showInlineNumpad ? colors.accent : colors.textPrimary}
                />
              </Pressable>
            </View>

            <View style={styles.quickBillsStrip}>
              {[
                { label: 'Exacto', val: '' },
                { label: '$5.000', val: '5000' },
                { label: '$10.000', val: '10000' },
                { label: '$20.000', val: '20000' },
              ].map((b) => {
                const selected = tenderedAmount === b.val;
                return (
                  <Pressable
                    key={b.label}
                    onPress={() => setTenderedAmount(b.val)}
                    style={[
                      styles.billChip,
                      {
                        backgroundColor: selected ? colors.accentSoft : colors.surfaceSecondary,
                      },
                    ]}
                  >
                    <AppleText
                      size={11}
                      weight="600"
                      color={selected ? colors.accent : colors.textPrimary}
                      tabular
                    >
                      {b.label}
                    </AppleText>
                  </Pressable>
                );
              })}
            </View>

            {insufficientCash ? (
              <AppleText size={11} weight="600" color={colors.danger}>
                Faltan {formatCLP(Math.round(cartTotal) - tenderedNum)} para cubrir el total
              </AppleText>
            ) : null}

            {showInlineNumpad ? (
              <PosNumpad
                onDigit={(d) => setTenderedAmount((prev) => `${prev}${d}`.slice(0, 8))}
                onBackspace={() => setTenderedAmount((prev) => prev.slice(0, -1))}
                onClear={() => setTenderedAmount('')}
              />
            ) : null}
          </View>
        ) : (
          <AppleInput
            icon="receipt-outline"
            value={referenceCode}
            onChangeText={setReferenceCode}
            placeholder="N° Voucher / Operación (Opcional)"
            onSubmitEditing={handleDirectCheckout}
          />
        )}

        <AppleButton
          label={
            cart.length > 0
              ? `COBRAR ${formatCLP(cartTotal)} · ${splitMode ? 'PAGO MIXTO' : (selectedPaymentMethod?.name || 'EFECTIVO').toUpperCase()}`
              : 'Escanea productos para cobrar'
          }
          icon="checkmark-circle"
          variant={cart.length > 0 ? 'success' : 'secondary'}
          size="lg"
          disabled={cart.length === 0 || (!splitMode && insufficientCash)}
          loading={processingSale}
          onPress={handleDirectCheckout}
          style={{ minHeight: 50, borderRadius: 13 }}
        />

        {isDesktop ? (
          <AppleText size={10} muted style={{ textAlign: 'center' }}>
            F2 Barras · F4 Escáner · F8 Espera · F9 Cobrar Directo
          </AppleText>
        ) : null}
      </View>
    </View>
  );

  // ==================== MAIN CASHIER TERMINAL WORKSTATION ====================
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Slim Live Shift Status Bar */}
      <View style={[styles.shiftStrip, { backgroundColor: colors.surface, borderBottomColor: colors.borderSubtle }]}>
        <View style={styles.shiftLeft}>
          <View style={styles.liveDotWrap}>
            <View style={[styles.liveDot, { backgroundColor: colors.success }]} />
            <AppleText size={13} weight="700">
              {session.cashRegisterName}
            </AppleText>
          </View>
          {!isCompact ? (
            <View style={{ flexDirection: 'row', gap: 16 }}>
              <AppleText size={12} muted tabular>
                Boletas <AppleText size={12} weight="700" tabular>{session.salesCount}</AppleText>
              </AppleText>
              <AppleText size={12} muted tabular>
                Vendido <AppleText size={12} weight="700" tabular>{formatCLP(session.salesTotal)}</AppleText>
              </AppleText>
              <AppleText size={12} muted tabular>
                Gaveta <AppleText size={12} weight="700" tabular>{formatCLP(session.expectedCashAmount)}</AppleText>
              </AppleText>
            </View>
          ) : null}
        </View>

        <View style={styles.shiftActions}>
          <AppleButton
            label="Gaveta"
            icon="swap-vertical-outline"
            size="sm"
            variant="secondary"
            onPress={() => setShowDrawerModal(true)}
          />
          <AppleButton
            label="Boletas"
            icon="receipt-outline"
            size="sm"
            variant="secondary"
            onPress={() => setShowSalesModal(true)}
          />
          <AppleButton
            label={isCompact ? 'Turnos' : 'Historial'}
            icon="time-outline"
            size="sm"
            variant="secondary"
            onPress={() => setShowHistoryModal(true)}
          />
          <AppleButton
            label={isCompact ? 'Arqueo' : 'Cerrar / Arqueo'}
            icon="lock-closed-outline"
            size="sm"
            variant="secondary"
            onPress={() => setShowCloseModal(true)}
          />
        </View>
      </View>

      {/* Split Cashier Terminal (Respects left/right user preference) */}
      <View
        style={[
          styles.workspace,
          isDesktop
            ? { flexDirection: prefs.posDockSide === 'left' ? 'row-reverse' : 'row' }
            : styles.workspaceMobile,
        ]}
      >
        {/* Catalog & Scanner Area */}
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[styles.catalogScroll, !isDesktop ? { paddingBottom: 96 } : null]}
          showsVerticalScrollIndicator={false}
        >
          {isOffline || offlineQueue.length > 0 ? (
            <View
              style={[
                styles.banner,
                { backgroundColor: colors.warningSoft, justifyContent: 'space-between', flexWrap: 'wrap' },
              ]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <Ionicons name="cloud-offline-outline" size={16} color={colors.warning} />
                <AppleText size={13} weight="600" color={colors.warning}>
                  {isOffline
                    ? `Sin conexión · Caja operativa en modo offline (${offlineQueue.length} pendiente(s))`
                    : `${offlineQueue.length} venta(s) offline pendientes de sincronizar`}
                </AppleText>
              </View>
              {offlineQueue.length > 0 ? (
                <AppleButton
                  label={syncingOffline ? 'Sincronizando...' : 'Sincronizar ahora'}
                  icon="sync-outline"
                  size="sm"
                  variant="secondary"
                  loading={syncingOffline}
                  onPress={syncOfflineQueue}
                />
              ) : null}
            </View>
          ) : null}

          {feedback ? (
            <View
              style={[
                styles.banner,
                { backgroundColor: feedback.type === 'err' ? colors.dangerSoft : colors.successSoft },
              ]}
            >
              <Ionicons
                name={feedback.type === 'err' ? 'alert-circle-outline' : 'checkmark-circle-outline'}
                size={16}
                color={feedback.type === 'err' ? colors.danger : colors.success}
              />
              <AppleText size={13} weight="600" color={feedback.type === 'err' ? colors.danger : colors.success}>
                {feedback.text}
              </AppleText>
            </View>
          ) : null}

          <AppleCard style={{ gap: 12, padding: 14, marginBottom: 16 }}>
            <View style={styles.scanRow}>
              <View style={{ flex: 1.3, minWidth: isCompact ? '100%' : 200 }}>
                <AppleInput
                  inputRef={scanInputRef}
                  icon="barcode-outline"
                  value={scanInput}
                  onChangeText={setScanInput}
                  placeholder="Pistolear código de barras EAN-13 / PLU (F2)..."
                  onSubmitEditing={() => handleScanCode(scanInput)}
                />
              </View>
              <View style={{ flex: 0.9, minWidth: isCompact ? '56%' : 140 }}>
                <AppleInput
                  icon="search-outline"
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Buscar producto..."
                />
              </View>
              <AppleButton
                label={isCompact ? 'Barras' : 'Lector Barras'}
                icon="barcode-outline"
                onPress={() => setScannerOpen(true)}
              />
            </View>

            <View style={styles.filterWrapRow}>
              <View style={styles.multGroup}>
                {[1, 2, 3, 6].map((m) => (
                  <Pressable
                    key={m}
                    onPress={() => setQtyMultiplier(m)}
                    style={[
                      styles.multChip,
                      { backgroundColor: qtyMultiplier === m ? colors.accent : colors.surfaceSecondary },
                    ]}
                  >
                    <AppleText size={12} weight="700" color={qtyMultiplier === m ? '#FFFFFF' : colors.textPrimary}>
                      ×{m}
                    </AppleText>
                  </Pressable>
                ))}
              </View>

              <View style={[styles.vSep, { backgroundColor: colors.border }]} />

              <Pressable
                onPress={() => setSelectedCategory('ALL')}
                style={[
                  styles.catPill,
                  { backgroundColor: selectedCategory === 'ALL' ? colors.textPrimary : colors.surfaceSecondary },
                ]}
              >
                <AppleText size={12} weight="600" color={selectedCategory === 'ALL' ? colors.surface : colors.textSecondary}>
                  Todos ({products.length})
                </AppleText>
              </Pressable>

              {refData.categories.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <Pressable
                    key={cat.id}
                    onPress={() => setSelectedCategory(cat.id)}
                    style={[
                      styles.catPill,
                      { backgroundColor: active ? colors.textPrimary : colors.surfaceSecondary },
                    ]}
                  >
                    <AppleText size={12} weight="600" color={active ? colors.surface : colors.textSecondary}>
                      {cat.name}
                    </AppleText>
                  </Pressable>
                );
              })}
            </View>
          </AppleCard>

          {/* Elevated Premium PLU Keys */}
          <View style={styles.pluGrid}>
            {filteredProducts.map((p) => {
              const outOfStock = p.stockQuantity <= 0;
              const lowStock = p.stockQuantity > 0 && p.stockQuantity <= (p.minStock ?? 5);
              const inCartQty = cart.find((l) => l.product.id === p.id)?.quantity ?? 0;

              return (
                <Pressable
                  key={p.id}
                  disabled={outOfStock}
                  onPress={() => addProductToCart(p, 1)}
                  style={({ pressed }) => [
                    styles.pluKey,
                    {
                      width: pluWidth,
                      backgroundColor: colors.surface,
                      borderColor: inCartQty > 0 ? colors.accent : colors.borderSubtle,
                      borderWidth: inCartQty > 0 ? 1.5 : StyleSheet.hairlineWidth,
                      shadowColor: colors.shadow,
                      opacity: outOfStock ? 0.42 : pressed ? 0.9 : 1,
                    },
                  ]}
                >
                  <View style={[styles.pluThumbWrap, { backgroundColor: colors.bg }]}>
                    {p.imageUrl ? (
                      <Image source={{ uri: p.imageUrl }} style={styles.pluThumb} resizeMode="cover" />
                    ) : (
                      <Ionicons name="cube-outline" size={24} color={colors.textSecondary} />
                    )}
                    {inCartQty > 0 ? (
                      <View style={[styles.pluCountBadge, { backgroundColor: colors.accent }]}>
                        <AppleText size={11} weight="700" color="#FFFFFF" tabular>
                          {p.allowsDecimal ? `${inCartQty}kg` : inCartQty}
                        </AppleText>
                      </View>
                    ) : null}
                  </View>

                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={styles.rowBetween}>
                      <AppleText size={10} weight="600" muted>
                        {p.sku}
                      </AppleText>
                      {prefs.showStockInPos ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <View
                            style={[
                              styles.stockDot,
                              {
                                backgroundColor: outOfStock
                                  ? colors.danger
                                  : lowStock
                                    ? colors.warning
                                    : colors.success,
                              },
                            ]}
                          />
                          <AppleText size={10} muted tabular>
                            {p.stockQuantity} {p.unitCode}
                          </AppleText>
                        </View>
                      ) : null}
                    </View>
                    <AppleText size={13} weight="600" numberOfLines={2}>
                      {p.name}
                    </AppleText>
                    <View style={[styles.rowBetween, { marginTop: 3 }]}>
                      <AppleText size={15} weight="700" tabular>
                        {formatCLP(p.basePrice)}
                        {p.allowsDecimal ? ` /${p.unitCode}` : ''}
                      </AppleText>
                      {p.allowsDecimal ? (
                        <View style={[styles.scaleBadge, { backgroundColor: colors.accentSoft }]}>
                          <Ionicons name="scale-outline" size={12} color={colors.accent} />
                        </View>
                      ) : null}
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>

        {/* Desktop / Tablet Split Cashier Dock */}
        {isDesktop ? (
          <View
            style={[
              styles.desktopDock,
              {
                width: dockWidth,
                backgroundColor: colors.surface,
                borderLeftColor: colors.borderSubtle,
                borderRightColor: colors.borderSubtle,
                borderLeftWidth: prefs.posDockSide === 'right' ? StyleSheet.hairlineWidth : 0,
                borderRightWidth: prefs.posDockSide === 'left' ? StyleSheet.hairlineWidth : 0,
              },
            ]}
          >
            {renderCashierRegisterPanel(false)}
          </View>
        ) : null}
      </View>

      {/* Mobile/Tablet Floating Bar */}
      {!isDesktop ? (
        <View style={[styles.floatingBarWrap, { backgroundColor: colors.surface, borderTopColor: colors.borderSubtle }]}>
          <Pressable
            onPress={() => setMobileCartOpen(true)}
            style={[
              styles.floatingBarBtn,
              { backgroundColor: cartItemsCount > 0 ? colors.accent : colors.textPrimary },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="wallet-outline" size={18} color="#FFFFFF" />
              <AppleText size={15} weight="700" color="#FFFFFF">
                Panel de Cobro ({cartItemsCount})
              </AppleText>
            </View>
            <AppleText size={17} weight="700" color="#FFFFFF" tabular>
              {formatCLP(cartTotal)}
            </AppleText>
          </Pressable>
        </View>
      ) : null}

      {/* Mobile/Tablet Register Sheet */}
      <Modal
        visible={mobileCartOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setMobileCartOpen(false)}
      >
        <View style={styles.sheetBackdrop}>
          <AppleCard style={[styles.sheetCard, { backgroundColor: colors.surface }]}>
            <View style={[styles.rowBetween, { marginBottom: 10 }]}>
              <AppleText size={17} weight="700">
                Cinta de Caja
              </AppleText>
              <Pressable onPress={() => setMobileCartOpen(false)}>
                <Ionicons name="close-circle" size={24} color={colors.textSecondary} />
              </Pressable>
            </View>
            {renderCashierRegisterPanel(true)}
          </AppleCard>
        </View>
      </Modal>

      {/* STAGE 2: Dedicated Premium 2-Column Payment Modal */}
      <CheckoutPaymentModal
        visible={checkoutModalOpen}
        totalAmount={Math.round(cartTotal)}
        netAmount={cartNet}
        ivaAmount={cartIva}
        itemsCount={cartItemsCount}
        paymentMethods={refData.paymentMethods}
        processing={processingSale}
        onClose={() => setCheckoutModalOpen(false)}
        onConfirmPayment={handleConfirmPayment}
      />

      <QrBarcodeScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={handleScanCode}
      />

      <WeightScaleModal
        product={weighingProduct?.product ?? null}
        initialKg={weighingProduct?.initialKg}
        onClose={() => setWeighingProduct(null)}
        onConfirm={(prod: WeighableProduct, weightKg: number) => {
          const full = products.find((p) => p.id === prod.id) || (prod as ProductItem);
          addProductToCart(full, weightKg, true);
          setWeighingProduct(null);
        }}
      />

      <CloseShiftModal
        visible={showCloseModal}
        session={session}
        onClose={() => setShowCloseModal(false)}
        onConfirmClose={handleCloseSession}
      />

      <CashDrawerMovementModal
        visible={showDrawerModal}
        sessionId={session?.id ?? null}
        onClose={() => setShowDrawerModal(false)}
        onChanged={loadPosData}
      />

      <ZReportModal report={zReport} onClose={() => setZReport(null)} />

      <ShiftHistoryModal
        visible={showHistoryModal}
        items={history}
        onClose={() => setShowHistoryModal(false)}
      />

      <RecentSalesModal
        visible={showSalesModal}
        sales={recentSales}
        onClose={() => setShowSalesModal(false)}
        onVoided={async () => {
          setFeedback({ type: 'ok', text: 'Boleta anulada y stock devuelto al inventario.' });
          await loadPosData();
        }}
      />

      {/* Digital Receipt Modal */}
      <Modal visible={Boolean(receipt)} transparent animationType="fade" onRequestClose={() => setReceipt(null)}>
        <View style={styles.modalBackdrop}>
          <AppleCard style={{ width: '100%', maxWidth: 420, gap: 14, padding: 24, borderRadius: 22 }}>
            <View style={{ alignItems: 'center', gap: 6 }}>
              <View style={[styles.openIconCircle, { backgroundColor: colors.successSoft }]}>
                <Ionicons name="checkmark-done" size={26} color={colors.success} />
              </View>
              <AppleText size={20} weight="700">
                Boleta Emitida
              </AppleText>
              <AppleBadge label={receipt?.receiptNumber || ''} tone="neutral" />
            </View>

            <View style={{ gap: 6, marginVertical: 4 }}>
              {receipt?.items.map((it, idx) => (
                <View key={idx} style={styles.rowBetween}>
                  <AppleText size={14}>
                    {it.quantity}× {it.productName}
                  </AppleText>
                  <AppleText size={14} weight="600" tabular>
                    {formatCLP(it.lineTotal)}
                  </AppleText>
                </View>
              ))}
            </View>

            <View style={[styles.totalBox, { backgroundColor: colors.bg }]}>
              <View style={styles.rowBetween}>
                <AppleText size={13} muted>Neto / IVA</AppleText>
                <AppleText size={13} muted tabular>
                  {formatCLP(receipt?.subtotalAmount ?? 0)} / {formatCLP(receipt?.taxAmount ?? 0)}
                </AppleText>
              </View>
              <View style={styles.rowBetween}>
                <AppleText size={17} weight="700">Total Pagado</AppleText>
                <AppleText size={17} weight="700" tabular>{formatCLP(receipt?.totalAmount ?? 0)}</AppleText>
              </View>
              {(receipt?.changeAmount ?? 0) > 0 ? (
                <View style={styles.rowBetween}>
                  <AppleText size={15} weight="600" color={colors.success}>Vuelto a Entregar</AppleText>
                  <AppleText size={16} weight="700" color={colors.success} tabular>
                    {formatCLP(receipt?.changeAmount ?? 0)}
                  </AppleText>
                </View>
              ) : null}
            </View>
            <View style={{ gap: 8 }}>
              <AppleButton
                label="Imprimir Ticket (80mm)"
                icon="print-outline"
                variant="secondary"
                size="lg"
                onPress={() => {
                  if (receipt) printThermalReceipt(receipt);
                }}
              />
              <AppleButton label="Siguiente Cliente" icon="arrow-forward-outline" size="lg" onPress={() => setReceipt(null)} />
            </View>
          </AppleCard>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  centerWrap: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  openIconCircle: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  shiftStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
    flexWrap: 'wrap',
  },
  shiftLeft: { flexDirection: 'row', alignItems: 'center', gap: 16, flexWrap: 'wrap' },
  liveDotWrap: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  shiftActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  workspace: { flex: 1, overflow: 'hidden' },
  workspaceMobile: { flexDirection: 'column' },
  catalogScroll: { padding: 18, paddingBottom: 40 },
  desktopDock: { padding: 14 },
  dockInner: { gap: 10, justifyContent: 'space-between' },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 11,
    marginBottom: 12,
  },
  scanRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  filterWrapRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  multGroup: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  multChip: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8 },
  vSep: { width: 1, height: 18, marginHorizontal: 4 },
  catPill: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999 },
  pluGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  pluKey: {
    flexGrow: 1,
    minWidth: 195,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 11,
    borderRadius: 16,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 12,
    elevation: 1,
  },
  pluThumbWrap: {
    width: 68,
    height: 68,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  pluThumb: { width: '100%', height: '100%' },
  pluCountBadge: {
    position: 'absolute',
    top: 4,
    left: 4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scaleBadge: { width: 22, height: 22, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  stockDot: { width: 6, height: 6, borderRadius: 3 },
  visorBox: { borderRadius: 16, padding: 16 },
  visorPill: {
    backgroundColor: 'rgba(48, 209, 88, 0.14)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  actionKeysRow: { flexDirection: 'row', gap: 7 },
  actionKey: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 10,
  },
  tapeBox: { flex: 1, flexShrink: 1, minHeight: 90, borderRadius: 14, overflow: 'hidden' },
  payRow: { flexDirection: 'row', borderRadius: 11, padding: 3, gap: 3 },
  payTab: { flex: 1, paddingVertical: 7, borderRadius: 8, alignItems: 'center' },
  directCashRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  splitRemainderPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 11,
    alignItems: 'flex-end',
    justifyContent: 'center',
    minHeight: 40,
  },
  miniSquareBtn: { width: 40, height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  quickBillsStrip: { flexDirection: 'row', gap: 5 },
  billChip: { flex: 1, paddingVertical: 6, borderRadius: 8, alignItems: 'center' },
  tapeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  emptyTape: { flex: 1, paddingVertical: 28, alignItems: 'center', justifyContent: 'center' },
  emptyIconCircle: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  tapeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tapeThumb: { width: 32, height: 32, borderRadius: 8 },
  qtyControls: { flexDirection: 'row', alignItems: 'center', gap: 4, width: 70 },
  qtyMini: { width: 23, height: 23, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  weightPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderRadius: 7,
    minWidth: 70,
    justifyContent: 'center',
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  totalBox: { borderRadius: 12, padding: 13, gap: 5 },
  floatingBarWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 12, borderTopWidth: StyleSheet.hairlineWidth },
  floatingBarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 14,
  },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.48)', justifyContent: 'flex-end' },
  sheetCard: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, height: '86%', padding: 18 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.48)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
});
