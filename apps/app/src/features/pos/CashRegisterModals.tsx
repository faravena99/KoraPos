import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { bffClient, formatCLP } from '../../shared/api/bffClient';
import { printThermalZReport } from '../../shared/utils/thermalPrinter';
import { useAppleTheme } from '../../shared/theme/ThemeProvider';
import {
  AppleBadge,
  AppleButton,
  AppleCard,
  AppleInput,
  AppleSegmentedControl,
  AppleText,
} from '../../shared/ui/AppleComponents';

const BILLS = [20000, 10000, 5000, 2000, 1000, 500];

export interface CashSessionDetail {
  id: string;
  cashRegisterName: string;
  warehouseId: string;
  openingAmount: number;
  salesCount: number;
  salesTotal: number;
  cashSalesTotal: number;
  cardSalesTotal: number;
  transferSalesTotal: number;
  cashInTotal?: number;
  cashOutTotal?: number;
  expectedCashAmount: number;
  openedAt?: string;
}

export interface ZReportSummary {
  sessionId: string;
  openingAmount: number;
  salesCount: number;
  salesTotal: number;
  cashSalesTotal: number;
  cashInTotal?: number;
  cashOutTotal?: number;
  cardSalesTotal: number;
  cardCountedAmount?: number;
  cardDifferenceAmount?: number;
  transferSalesTotal: number;
  expectedAmount: number;
  countedAmount: number;
  differenceAmount: number;
  notes: string | null;
  closedAt: string;
}

export interface SessionHistoryItem {
  id: string;
  cashRegisterName: string;
  status: 'OPEN' | 'CLOSED';
  openingAmount: number;
  expectedAmount: number | null;
  countedAmount: number | null;
  differenceAmount: number | null;
  salesCount: number;
  salesTotal: number;
  openedByName: string;
  closedByName: string | null;
  openedAt: string;
  closedAt: string | null;
  notes: string | null;
}

interface DrawerMovementRow {
  id: string;
  movementType: 'CASH_IN' | 'CASH_OUT' | 'EXPENSE';
  amount: number;
  reason: string;
  performedByName: string;
  createdAt: string;
}

export const BillCounterWidget: React.FC<{
  onTotalChange: (total: number) => void;
}> = ({ onTotalChange }) => {
  const { colors } = useAppleTheme();
  const [counts, setCounts] = useState<Record<number, number>>({});

  const updateBill = (bill: number, delta: number) => {
    setCounts((prev) => {
      const nextCount = Math.max(0, (prev[bill] || 0) + delta);
      const next = { ...prev, [bill]: nextCount };
      const sum = BILLS.reduce((acc, b) => acc + b * (next[b] || 0), 0);
      onTotalChange(sum);
      return next;
    });
  };

  return (
    <View style={[styles.billGrid, { backgroundColor: colors.surfaceSecondary }]}>
      {BILLS.map((bill) => {
        const qty = counts[bill] || 0;
        return (
          <View key={bill} style={[styles.billRow, { borderBottomColor: colors.borderSubtle }]}>
            <AppleText size={13} weight="600" tabular style={{ width: 76 }}>
              {formatCLP(bill)}
            </AppleText>
            <View style={styles.billStepper}>
              <Pressable
                onPress={() => updateBill(bill, -1)}
                style={[styles.miniBtn, { backgroundColor: colors.surface }]}
              >
                <Ionicons name="remove" size={14} color={colors.textPrimary} />
              </Pressable>
              <AppleText size={13} weight="700" tabular style={{ minWidth: 24, textAlign: 'center' }}>
                {qty}
              </AppleText>
              <Pressable
                onPress={() => updateBill(bill, 1)}
                style={[styles.miniBtn, { backgroundColor: colors.surface }]}
              >
                <Ionicons name="add" size={14} color={colors.textPrimary} />
              </Pressable>
            </View>
            <AppleText size={13} weight="600" muted tabular style={{ minWidth: 72, textAlign: 'right' }}>
              {formatCLP(bill * qty)}
            </AppleText>
          </View>
        );
      })}
    </View>
  );
};

export const CashDrawerMovementModal: React.FC<{
  visible: boolean;
  sessionId: string | null;
  onClose: () => void;
  onChanged: () => Promise<void>;
}> = ({ visible, sessionId, onClose, onChanged }) => {
  const { colors } = useAppleTheme();
  const [movementType, setMovementType] = useState<'CASH_OUT' | 'EXPENSE' | 'CASH_IN'>('CASH_OUT');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('Retiro de seguridad');
  const [items, setItems] = useState<DrawerMovementRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMovements = async () => {
    if (!sessionId) return;
    try {
      const res = await bffClient.request<{ items: DrawerMovementRow[] }>(
        `/pos/sessions/${sessionId}/cash-movements`,
      );
      setItems(res.items);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (visible && sessionId) {
      setError(null);
      loadMovements();
    }
  }, [visible, sessionId]);

  const handleSave = async () => {
    if (!sessionId || !amount || Number(amount) <= 0 || !reason.trim()) return;
    setLoading(true);
    setError(null);
    try {
      await bffClient.request(`/pos/sessions/${sessionId}/cash-movements`, {
        method: 'POST',
        body: { movementType, amount: Number(amount), reason: reason.trim() },
      });
      setAmount('');
      await loadMovements();
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <AppleCard style={[styles.modalCard, { maxWidth: 520 }]}>
          <View style={styles.rowBetween}>
            <View>
              <AppleText size={19} weight="700">
                Movimientos de Gaveta
              </AppleText>
              <AppleText size={12} muted>
                Registra retiros, pagos en efectivo o sencillo para que el arqueo cuadre exacto.
              </AppleText>
            </View>
            <Pressable onPress={onClose}>
              <Ionicons name="close-circle" size={24} color={colors.textSecondary} />
            </Pressable>
          </View>

          <AppleSegmentedControl
            value={movementType}
            onChange={(v) => {
              const next = v as 'CASH_OUT' | 'EXPENSE' | 'CASH_IN';
              setMovementType(next);
              setReason(
                next === 'CASH_OUT'
                  ? 'Retiro de seguridad'
                  : next === 'EXPENSE'
                    ? 'Pago proveedor en efectivo'
                    : 'Ingreso de sencillo a gaveta',
              );
            }}
            options={[
              { label: 'Retiro (-)', value: 'CASH_OUT' },
              { label: 'Gasto (-)', value: 'EXPENSE' },
              { label: 'Sencillo (+)', value: 'CASH_IN' },
            ]}
          />

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <AppleInput
                label="Monto (CLP)"
                icon="cash-outline"
                keyboardType="numeric"
                value={amount}
                onChangeText={setAmount}
                placeholder="20000"
              />
            </View>
            <View style={{ flex: 1.5 }}>
              <AppleInput
                label="Motivo"
                icon="document-text-outline"
                value={reason}
                onChangeText={setReason}
              />
            </View>
          </View>

          {error ? (
            <AppleText size={12} weight="600" color={colors.danger}>
              {error}
            </AppleText>
          ) : null}

          <AppleButton
            label={movementType === 'CASH_IN' ? 'Registrar Ingreso (+)' : 'Registrar Salida (-)'}
            icon="checkmark-circle-outline"
            variant={movementType === 'CASH_IN' ? 'success' : 'primary'}
            loading={loading}
            disabled={!amount || Number(amount) <= 0}
            onPress={handleSave}
          />

          {items.length > 0 ? (
            <View style={{ gap: 6, marginTop: 4 }}>
              <AppleText size={11} weight="700" muted>
                MOVIMIENTOS DEL TURNO ({items.length})
              </AppleText>
              <ScrollView style={{ maxHeight: 160 }} showsVerticalScrollIndicator={false}>
                {items.map((m) => (
                  <View key={m.id} style={[styles.historyRow, { borderBottomColor: colors.borderSubtle }]}>
                    <View style={{ flex: 1 }}>
                      <AppleText size={13} weight="600">{m.reason}</AppleText>
                      <AppleText size={11} muted>
                        {m.performedByName} · {new Date(m.createdAt).toLocaleTimeString('es-CL')}
                      </AppleText>
                    </View>
                    <AppleBadge
                      label={`${m.movementType === 'CASH_IN' ? '+' : '-'}${formatCLP(m.amount)}`}
                      tone={m.movementType === 'CASH_IN' ? 'success' : 'warning'}
                    />
                  </View>
                ))}
              </ScrollView>
            </View>
          ) : null}
        </AppleCard>
      </View>
    </Modal>
  );
};

export const CloseShiftModal: React.FC<{
  visible: boolean;
  session: CashSessionDetail | null;
  onClose: () => void;
  onConfirmClose: (countedAmount: number, cardCountedAmount: number | undefined, notes: string) => Promise<void>;
}> = ({ visible, session, onClose, onConfirmClose }) => {
  const { colors } = useAppleTheme();
  const [countedText, setCountedText] = useState('');
  const [cardCountedText, setCardCountedText] = useState('');
  const [notes, setNotes] = useState('');
  const [showBillCounter, setShowBillCounter] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const expected = session?.expectedCashAmount ?? 0;
  const countedNum = countedText === '' ? expected : Number(countedText || 0);
  const diff = useMemo(() => countedNum - expected, [countedNum, expected]);

  const cardExpected = session?.cardSalesTotal ?? 0;
  const cardCountedNum = cardCountedText === '' ? cardExpected : Number(cardCountedText || 0);
  const cardDiff = useMemo(() => cardCountedNum - cardExpected, [cardCountedNum, cardExpected]);

  const diffTone = diff === 0 ? 'success' : diff > 0 ? 'accent' : 'danger';
  const diffLabel =
    diff === 0
      ? 'Efectivo cuadrado ($0)'
      : diff > 0
        ? `Sobrante: +${formatCLP(diff)}`
        : `Faltante: -${formatCLP(Math.abs(diff))}`;

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      await onConfirmClose(
        countedNum,
        cardCountedText !== '' ? Number(cardCountedText) : undefined,
        notes,
      );
      setCountedText('');
      setCardCountedText('');
      setNotes('');
      setShowBillCounter(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <AppleCard style={styles.modalCard}>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
            <View style={styles.rowBetween}>
              <View>
                <AppleText size={20} weight="700">
                  Cierre y Cuadratura de Caja
                </AppleText>
                <AppleText size={13} muted>
                  {session?.cashRegisterName} · {session?.salesCount ?? 0} ventas en el turno
                </AppleText>
              </View>
              <Pressable onPress={onClose}>
                <Ionicons name="close-circle" size={24} color={colors.textSecondary} />
              </Pressable>
            </View>

            <View style={[styles.summaryBox, { backgroundColor: colors.bg }]}>
              <View style={styles.rowBetween}>
                <AppleText size={13} muted>Fondo Inicial</AppleText>
                <AppleText size={13} weight="600" tabular>{formatCLP(session?.openingAmount ?? 0)}</AppleText>
              </View>
              <View style={styles.rowBetween}>
                <AppleText size={13} muted>Ventas en Efectivo</AppleText>
                <AppleText size={13} weight="600" tabular>+{formatCLP(session?.cashSalesTotal ?? 0)}</AppleText>
              </View>
              {(session?.cashInTotal ?? 0) > 0 ? (
                <View style={styles.rowBetween}>
                  <AppleText size={13} muted>Aportes / Sencillo</AppleText>
                  <AppleText size={13} weight="600" color={colors.success} tabular>
                    +{formatCLP(session?.cashInTotal ?? 0)}
                  </AppleText>
                </View>
              ) : null}
              {(session?.cashOutTotal ?? 0) > 0 ? (
                <View style={styles.rowBetween}>
                  <AppleText size={13} muted>Retiros / Gastos Gaveta</AppleText>
                  <AppleText size={13} weight="600" color={colors.warning} tabular>
                    -{formatCLP(session?.cashOutTotal ?? 0)}
                  </AppleText>
                </View>
              ) : null}
              <View style={[styles.divider, { backgroundColor: colors.borderSubtle }]} />
              <View style={styles.rowBetween}>
                <AppleText size={15} weight="700">Efectivo Esperado en Gaveta</AppleText>
                <AppleText size={18} weight="700" color={colors.accent} tabular>{formatCLP(expected)}</AppleText>
              </View>
            </View>

            <View style={{ gap: 8 }}>
              <View style={styles.rowBetween}>
                <AppleText size={12} weight="600" muted>Efectivo Contado Físicamente (CLP)</AppleText>
                <Pressable onPress={() => setShowBillCounter((v) => !v)}>
                  <AppleText size={12} weight="600" color={colors.accent}>
                    {showBillCounter ? 'Ocultar billetes' : 'Contar por billetes'}
                  </AppleText>
                </Pressable>
              </View>
              <AppleInput
                icon="calculator-outline"
                keyboardType="numeric"
                value={countedText}
                onChangeText={setCountedText}
                placeholder={`Esperado: ${expected}`}
              />
              {showBillCounter ? (
                <BillCounterWidget onTotalChange={(sum) => setCountedText(String(sum))} />
              ) : null}
            </View>

            <View style={styles.rowBetween}>
              <AppleText size={13} weight="600" muted>Cuadratura Efectivo</AppleText>
              <AppleBadge label={diffLabel} tone={diffTone} />
            </View>

            {/* Card Batch Reconciliation */}
            <View style={[styles.summaryBox, { backgroundColor: colors.bg }]}>
              <View style={styles.rowBetween}>
                <AppleText size={13} weight="600">Cierre de Lote Tarjetas (POS Bancario)</AppleText>
                <AppleBadge
                  label={cardDiff === 0 ? 'Cuadrado' : `Dif: ${formatCLP(cardDiff)}`}
                  tone={cardDiff === 0 ? 'success' : 'warning'}
                />
              </View>
              <AppleText size={12} muted tabular>
                Registrado en Kora POS: {formatCLP(cardExpected)} · Transferencias: {formatCLP(session?.transferSalesTotal ?? 0)}
              </AppleText>
              <AppleInput
                icon="card-outline"
                keyboardType="numeric"
                value={cardCountedText}
                onChangeText={setCardCountedText}
                placeholder={`Total cierre máquina tarjetas (${cardExpected})`}
              />
            </View>

            <AppleInput
              label="Observaciones del cierre (Opcional)"
              icon="document-text-outline"
              value={notes}
              onChangeText={setNotes}
              placeholder="Ej: Sin novedades, cierre de lote conforme..."
            />

            <View style={styles.rowBetween}>
              <AppleButton label="Cancelar" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
              <AppleButton
                label="Cerrar Caja"
                icon="lock-closed-outline"
                variant="danger"
                loading={submitting}
                onPress={handleConfirm}
                style={{ flex: 1.4 }}
              />
            </View>
          </ScrollView>
        </AppleCard>
      </View>
    </Modal>
  );
};

export const ZReportModal: React.FC<{
  report: ZReportSummary | null;
  onClose: () => void;
}> = ({ report, onClose }) => {
  const { colors } = useAppleTheme();
  if (!report) return null;

  const diffTone = report.differenceAmount === 0 ? 'success' : report.differenceAmount > 0 ? 'accent' : 'danger';

  return (
    <Modal visible={Boolean(report)} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <AppleCard style={[styles.modalCard, { maxWidth: 440 }]}>
          <View style={{ alignItems: 'center', gap: 6 }}>
            <View style={[styles.circleIcon, { backgroundColor: colors.accentSoft }]}>
              <Ionicons name="document-text-outline" size={24} color={colors.accent} />
            </View>
            <AppleText size={20} weight="700">
              Reporte Z · Turno Cerrado
            </AppleText>
            <AppleBadge
              label={
                report.differenceAmount === 0
                  ? 'Arqueo Cuadrado ($0)'
                  : `Diferencia Efectivo: ${formatCLP(report.differenceAmount)}`
              }
              tone={diffTone}
            />
          </View>

          <View style={[styles.summaryBox, { backgroundColor: colors.bg }]}>
            <View style={styles.rowBetween}>
              <AppleText size={13} muted>Ventas Realizadas</AppleText>
              <AppleText size={13} weight="600" tabular>{report.salesCount}</AppleText>
            </View>
            <View style={styles.rowBetween}>
              <AppleText size={13} muted>Total Vendido</AppleText>
              <AppleText size={14} weight="700" tabular>{formatCLP(report.salesTotal)}</AppleText>
            </View>
            <View style={[styles.divider, { backgroundColor: colors.borderSubtle }]} />
            <View style={styles.rowBetween}>
              <AppleText size={13} muted>Efectivo Esperado</AppleText>
              <AppleText size={13} weight="600" tabular>{formatCLP(report.expectedAmount)}</AppleText>
            </View>
            <View style={styles.rowBetween}>
              <AppleText size={13} muted>Efectivo Contado</AppleText>
              <AppleText size={13} weight="700" tabular>{formatCLP(report.countedAmount)}</AppleText>
            </View>
            <View style={styles.rowBetween}>
              <AppleText size={13} muted>Tarjetas (POS vs Lote)</AppleText>
              <AppleText size={13} muted tabular>
                {formatCLP(report.cardSalesTotal)} / {formatCLP(report.cardCountedAmount ?? report.cardSalesTotal)}
              </AppleText>
            </View>
            <View style={styles.rowBetween}>
              <AppleText size={13} muted>Transferencias</AppleText>
              <AppleText size={13} muted tabular>{formatCLP(report.transferSalesTotal)}</AppleText>
            </View>
          </View>

          <View style={{ gap: 8 }}>
            <AppleButton
              label="Imprimir Reporte Z (80mm)"
              icon="print-outline"
              variant="secondary"
              size="lg"
              onPress={() => printThermalZReport(report)}
            />
            <AppleButton label="Finalizar y Volver" size="lg" onPress={onClose} />
          </View>
        </AppleCard>
      </View>
    </Modal>
  );
};

export const ShiftHistoryModal: React.FC<{
  visible: boolean;
  items: SessionHistoryItem[];
  onClose: () => void;
}> = ({ visible, items, onClose }) => {
  const { colors } = useAppleTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <AppleCard style={[styles.modalCard, { maxWidth: 620, maxHeight: '85%' }]}>
          <View style={styles.rowBetween}>
            <View>
              <AppleText size={20} weight="700">
                Historial de Aperturas y Cierres
              </AppleText>
              <AppleText size={13} muted>
                Auditoría de turnos y arqueos de caja
              </AppleText>
            </View>
            <Pressable onPress={onClose}>
              <Ionicons name="close-circle" size={24} color={colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} style={{ marginTop: 6 }}>
            {items.length === 0 ? (
              <AppleText size={14} muted style={{ textAlign: 'center', paddingVertical: 24 }}>
                Aún no hay turnos registrados.
              </AppleText>
            ) : (
              items.map((item) => (
                <View key={item.id} style={[styles.historyRow, { borderBottomColor: colors.borderSubtle }]}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <AppleText size={14} weight="700">{item.cashRegisterName}</AppleText>
                      <AppleBadge
                        label={item.status === 'OPEN' ? 'ABIERTA' : 'CERRADA'}
                        tone={item.status === 'OPEN' ? 'success' : 'neutral'}
                      />
                    </View>
                    <AppleText size={12} muted>
                      Cajero: {item.openedByName} · {new Date(item.openedAt).toLocaleString('es-CL')}
                    </AppleText>
                    <AppleText size={12} muted tabular>
                      Fondo: {formatCLP(item.openingAmount)} · Ventas: {item.salesCount} ({formatCLP(item.salesTotal)})
                    </AppleText>
                  </View>
                  {item.status === 'CLOSED' && item.differenceAmount !== null ? (
                    <View style={{ alignItems: 'flex-end', gap: 3 }}>
                      <AppleText size={12} muted tabular>
                        Contado: {formatCLP(item.countedAmount ?? 0)}
                      </AppleText>
                      <AppleBadge
                        label={item.differenceAmount === 0 ? 'Cuadrada' : `Dif: ${formatCLP(item.differenceAmount)}`}
                        tone={
                          item.differenceAmount === 0
                            ? 'success'
                            : item.differenceAmount > 0
                              ? 'accent'
                              : 'danger'
                        }
                      />
                    </View>
                  ) : null}
                </View>
              ))
            )}
          </ScrollView>
        </AppleCard>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,10,14,0.52)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: { width: '100%', maxWidth: 500, gap: 14, padding: 22, maxHeight: '90%', borderRadius: 22 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  summaryBox: { borderRadius: 13, padding: 14, gap: 7 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 4 },
  circleIcon: { width: 50, height: 50, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  billGrid: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6 },
  billRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  billStepper: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  miniBtn: { width: 26, height: 26, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  historyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
