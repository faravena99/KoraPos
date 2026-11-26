import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { formatCLP } from '../../shared/api/bffClient';
import { useAppleTheme } from '../../shared/theme/ThemeProvider';
import { AppleBadge, AppleButton, AppleCard, AppleInput, AppleText, IconName } from '../../shared/ui/AppleComponents';
import { PosNumpad } from './PosNumpad';

export interface PaymentMethodRef {
  id: string;
  code: string;
  name: string;
}

const PAYMENT_META: Record<string, { icon: IconName; subtitle: string }> = {
  DEBIT_CARD: { icon: 'card-outline', subtitle: 'Redcompra / Contactless' },
  CASH: { icon: 'cash-outline', subtitle: 'Billetes y monedas' },
  CREDIT_CARD: { icon: 'card', subtitle: 'Visa / Mastercard / Amex' },
  TRANSFER: { icon: 'swap-horizontal-outline', subtitle: 'Transferencia bancaria' },
};

export const CheckoutPaymentModal: React.FC<{
  visible: boolean;
  totalAmount: number;
  netAmount: number;
  ivaAmount: number;
  itemsCount: number;
  paymentMethods: PaymentMethodRef[];
  processing: boolean;
  onClose: () => void;
  onConfirmPayment: (params: {
    paymentMethodId: string;
    tenderedAmount: number;
    referenceCode?: string;
  }) => Promise<void>;
}> = ({
  visible,
  totalAmount,
  netAmount,
  ivaAmount,
  itemsCount,
  paymentMethods,
  processing,
  onClose,
  onConfirmPayment,
}) => {
  const { colors, isDark } = useAppleTheme();
  const { width } = useWindowDimensions();
  const isWide = width >= 780;

  // Order Debit/Cash first like modern Square/Shopify POS
  const orderedMethods = useMemo(() => {
    const order = ['DEBIT_CARD', 'CASH', 'CREDIT_CARD', 'TRANSFER'];
    return [...paymentMethods].sort((a, b) => {
      const ia = order.indexOf(a.code);
      const ib = order.indexOf(b.code);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [paymentMethods]);

  const [selectedId, setSelectedId] = useState('');
  const [tenderedText, setTenderedText] = useState('');
  const [referenceCode, setReferenceCode] = useState('');

  useEffect(() => {
    if (visible) {
      const defaultMethod = orderedMethods.find((m) => m.code === 'CASH') || orderedMethods[0];
      if (defaultMethod) setSelectedId(defaultMethod.id);
      setTenderedText('');
      setReferenceCode('');
    }
  }, [visible, orderedMethods]);

  const selectedMethod = useMemo(
    () => orderedMethods.find((m) => m.id === selectedId) ?? orderedMethods[0],
    [orderedMethods, selectedId],
  );

  const isCash = selectedMethod?.code === 'CASH';
  const tenderedNum = tenderedText ? Number(tenderedText) : totalAmount;
  const changeAmount = isCash && tenderedNum > totalAmount ? tenderedNum - totalAmount : 0;
  const insufficientCash = isCash && tenderedText !== '' && tenderedNum < totalAmount;

  const quickBills = useMemo(() => {
    const bills = [totalAmount, 2000, 5000, 10000, 20000];
    return bills.filter((v, idx) => idx === 0 || v >= totalAmount);
  }, [totalAmount]);

  const handleConfirm = async () => {
    if (!selectedMethod || insufficientCash) return;
    await onConfirmPayment({
      paymentMethodId: selectedMethod.id,
      tenderedAmount: isCash ? tenderedNum : totalAmount,
      referenceCode: referenceCode.trim() || undefined,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <AppleCard
          style={[
            styles.modalCard,
            {
              maxWidth: isWide ? 820 : 480,
              backgroundColor: colors.surface,
            },
          ]}
        >
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={[styles.headerIcon, { backgroundColor: colors.accentSoft }]}>
                <Ionicons name="wallet-outline" size={20} color={colors.accent} />
              </View>
              <View>
                <AppleText size={19} weight="700">
                  Finalizar Cobro
                </AppleText>
                <AppleText size={12} muted>
                  {itemsCount} {itemsCount === 1 ? 'artículo' : 'artículos'} · Neto {formatCLP(netAmount)} · IVA {formatCLP(ivaAmount)}
                </AppleText>
              </View>
            </View>
            <Pressable onPress={onClose} style={[styles.closeBtn, { backgroundColor: colors.surfaceSecondary }]}>
              <Ionicons name="close" size={18} color={colors.textPrimary} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={[styles.columns, isWide ? { flexDirection: 'row' } : { flexDirection: 'column' }]}>
              {/* Left Column: Amount Hero + Large Payment Method Cards */}
              <View style={{ flex: 1, gap: 14 }}>
                <View style={[styles.amountHero, { backgroundColor: isDark ? '#050507' : '#141418' }]}>
                  <View style={styles.rowBetween}>
                    <AppleText size={11} weight="600" color="#8E8E98">
                      TOTAL A COBRAR
                    </AppleText>
                    <AppleBadge label="IVA incluido" tone="success" />
                  </View>
                  <AppleText size={38} weight="700" color="#FFFFFF" tabular style={{ marginTop: 4 }}>
                    {formatCLP(totalAmount)}
                  </AppleText>
                  {isCash && changeAmount > 0 ? (
                    <View style={[styles.changeBanner, { marginTop: 10 }]}>
                      <AppleText size={12} weight="600" color="#30D158">
                        VUELTO A ENTREGAR
                      </AppleText>
                      <AppleText size={20} weight="700" color="#30D158" tabular>
                        {formatCLP(changeAmount)}
                      </AppleText>
                    </View>
                  ) : null}
                </View>

                <View style={{ gap: 8 }}>
                  <AppleText size={12} weight="600" muted>
                    SELECCIONA MEDIO DE PAGO
                  </AppleText>
                  <View style={{ gap: 8 }}>
                    {orderedMethods.map((pm) => {
                      const active = pm.id === selectedMethod?.id;
                      const meta = PAYMENT_META[pm.code] || { icon: 'wallet-outline', subtitle: 'Pago directo' };
                      return (
                        <Pressable
                          key={pm.id}
                          onPress={() => setSelectedId(pm.id)}
                          style={[
                            styles.methodCard,
                            {
                              backgroundColor: active ? colors.accentSoft : colors.surfaceSecondary,
                              borderColor: active ? colors.accent : 'transparent',
                              borderWidth: 1.5,
                            },
                          ]}
                        >
                          <View
                            style={[
                              styles.methodIconBox,
                              { backgroundColor: active ? colors.accent : colors.surface },
                            ]}
                          >
                            <Ionicons
                              name={meta.icon}
                              size={18}
                              color={active ? '#FFFFFF' : colors.textPrimary}
                            />
                          </View>
                          <View style={{ flex: 1 }}>
                            <AppleText size={14} weight="700" color={active ? colors.accent : colors.textPrimary}>
                              {pm.name}
                            </AppleText>
                            <AppleText size={12} muted>
                              {meta.subtitle}
                            </AppleText>
                          </View>
                          <Ionicons
                            name={active ? 'checkmark-circle' : 'ellipse-outline'}
                            size={20}
                            color={active ? colors.accent : colors.textSecondary}
                          />
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </View>

              {/* Right Column: Contextual Payment Input (Cash Numpad vs Card Terminal vs Transfer) */}
              <View style={[styles.rightPane, { backgroundColor: colors.bg }]}>
                {isCash ? (
                  <View style={{ gap: 12 }}>
                    <View style={styles.rowBetween}>
                      <AppleText size={12} weight="600" muted>
                        EFECTIVO RECIBIDO
                      </AppleText>
                      {tenderedText !== '' ? (
                        <Pressable onPress={() => setTenderedText('')}>
                          <AppleText size={12} weight="600" color={colors.accent}>
                            Limpiar
                          </AppleText>
                        </Pressable>
                      ) : null}
                    </View>

                    <View style={[styles.cashDisplay, { backgroundColor: colors.surface }]}>
                      <AppleText
                        size={28}
                        weight="700"
                        tabular
                        color={insufficientCash ? colors.danger : colors.textPrimary}
                      >
                        {tenderedText ? formatCLP(Number(tenderedText)) : formatCLP(totalAmount)}
                      </AppleText>
                      <AppleText size={11} muted>
                        {tenderedText ? 'Ingresado' : 'Monto exacto'}
                      </AppleText>
                    </View>

                    <View style={styles.quickBillsRow}>
                      {quickBills.map((val, idx) => (
                        <Pressable
                          key={`${val}-${idx}`}
                          onPress={() => setTenderedText(idx === 0 ? '' : String(val))}
                          style={[styles.quickBillPill, { backgroundColor: colors.surface }]}
                        >
                          <AppleText size={12} weight="600" tabular>
                            {idx === 0 ? 'Exacto' : formatCLP(val)}
                          </AppleText>
                        </Pressable>
                      ))}
                    </View>

                    <PosNumpad
                      onDigit={(d) => setTenderedText((prev) => `${prev}${d}`.slice(0, 8))}
                      onBackspace={() => setTenderedText((prev) => prev.slice(0, -1))}
                      onClear={() => setTenderedText('')}
                    />

                    {insufficientCash ? (
                      <AppleText size={12} weight="600" color={colors.danger}>
                        Faltan {formatCLP(totalAmount - tenderedNum)} para completar el pago.
                      </AppleText>
                    ) : null}
                  </View>
                ) : (
                  <View style={styles.terminalPane}>
                    <View style={[styles.terminalPulse, { backgroundColor: colors.accentSoft }]}>
                      <Ionicons
                        name={
                          selectedMethod?.code === 'TRANSFER'
                            ? 'swap-horizontal-outline'
                            : 'wifi-outline'
                        }
                        size={34}
                        color={colors.accent}
                      />
                    </View>
                    <AppleText size={17} weight="700" style={{ textAlign: 'center' }}>
                      {selectedMethod?.code === 'TRANSFER'
                        ? 'Esperando Transferencia'
                        : 'Listo para Terminal POS'}
                    </AppleText>
                    <AppleText size={13} muted style={{ textAlign: 'center', maxWidth: 260 }}>
                      {selectedMethod?.code === 'TRANSFER'
                        ? 'Verifica el abono en tu cuenta e ingresa el número de operación (opcional).'
                        : 'Acerca o inserta la tarjeta del cliente en el lector y confirma cuando apruebe.'}
                    </AppleText>
                    <View style={{ width: '100%', marginTop: 8 }}>
                      <AppleInput
                        label="N° Voucher / Operación (Opcional)"
                        icon="receipt-outline"
                        value={referenceCode}
                        onChangeText={setReferenceCode}
                        placeholder="Ej: OP-849201"
                      />
                    </View>
                  </View>
                )}

                <View style={{ marginTop: 14 }}>
                  <AppleButton
                    label={`Confirmar Pago · ${formatCLP(totalAmount)}`}
                    icon="checkmark-circle"
                    variant="success"
                    size="lg"
                    disabled={insufficientCash}
                    loading={processing}
                    onPress={handleConfirm}
                  />
                </View>
              </View>
            </View>
          </ScrollView>
        </AppleCard>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 10, 14, 0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxHeight: '92%',
    padding: 22,
    gap: 18,
    borderRadius: 22,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  headerIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  closeBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  columns: { gap: 18 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  amountHero: { borderRadius: 16, padding: 18 },
  changeBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: 'rgba(48, 209, 88, 0.14)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  methodCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
  },
  methodIconBox: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  rightPane: {
    flex: 1,
    borderRadius: 16,
    padding: 16,
    justifyContent: 'space-between',
  },
  cashDisplay: {
    borderRadius: 13,
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  quickBillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  quickBillPill: {
    flex: 1,
    minWidth: 62,
    paddingVertical: 8,
    borderRadius: 9,
    alignItems: 'center',
  },
  terminalPane: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 20,
  },
  terminalPulse: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
});
