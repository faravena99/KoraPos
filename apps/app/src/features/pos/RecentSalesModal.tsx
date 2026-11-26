import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { bffClient, formatCLP } from '../../shared/api/bffClient';
import { useAppleTheme } from '../../shared/theme/ThemeProvider';
import { AppleBadge, AppleButton, AppleCard, AppleInput, AppleText } from '../../shared/ui/AppleComponents';
import { useAuth } from '../auth/AuthContext';

export interface SaleSummaryRow {
  id: string;
  receiptNumber: string;
  status: 'COMPLETED' | 'VOIDED';
  totalAmount: number;
  cashierName: string;
  itemsCount: number;
  voidReason: string | null;
  createdAt: string;
}

export const RecentSalesModal: React.FC<{
  visible: boolean;
  sales: SaleSummaryRow[];
  onClose: () => void;
  onVoided: () => Promise<void>;
}> = ({ visible, sales, onClose, onVoided }) => {
  const { colors } = useAppleTheme();
  const { hasPermission } = useAuth();
  const canVoidDirectly = hasPermission('pos:sale:void');

  const [voidTarget, setVoidTarget] = useState<SaleSummaryRow | null>(null);
  const [reason, setReason] = useState('Error de cobro en caja');
  const [supervisorPin, setSupervisorPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleConfirmVoid = async () => {
    if (!voidTarget || !reason.trim()) return;
    setError(null);
    setLoading(true);
    try {
      await bffClient.request(`/pos/sales/${voidTarget.id}/void`, {
        method: 'POST',
        body: {
          reason: reason.trim(),
          ...(canVoidDirectly ? {} : { supervisorPin: supervisorPin.trim() }),
        },
      });
      setVoidTarget(null);
      setSupervisorPin('');
      await onVoided();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <AppleCard style={styles.card}>
          <View style={styles.rowBetween}>
            <View>
              <AppleText size={19} weight="700">
                Boletas Recientes y Anulaciones
              </AppleText>
              <AppleText size={12} muted>
                Anular una boleta devuelve automáticamente el stock al inventario (Kardex)
              </AppleText>
            </View>
            <Pressable onPress={onClose} style={[styles.closeBtn, { backgroundColor: colors.surfaceSecondary }]}>
              <Ionicons name="close" size={17} color={colors.textPrimary} />
            </Pressable>
          </View>

          {voidTarget ? (
            <View style={[styles.voidBox, { backgroundColor: colors.bg }]}>
              <AppleBadge label={`Anular ${voidTarget.receiptNumber}`} tone="danger" icon="warning-outline" />
              <AppleText size={14} weight="600">
                Monto a reversar: {formatCLP(voidTarget.totalAmount)}
              </AppleText>
              <AppleInput
                label="Motivo de anulación"
                value={reason}
                onChangeText={setReason}
                placeholder="Ej: Cliente desistió de la compra"
              />
              {!canVoidDirectly ? (
                <AppleInput
                  label="PIN de Supervisor (ej: 1234 o 4321)"
                  icon="key-outline"
                  secureTextEntry
                  keyboardType="numeric"
                  value={supervisorPin}
                  onChangeText={setSupervisorPin}
                  placeholder="Ingresa PIN de autorización"
                />
              ) : null}
              {error ? (
                <AppleText size={12} weight="600" color={colors.danger}>
                  {error}
                </AppleText>
              ) : null}
              <View style={styles.rowBetween}>
                <AppleButton
                  label="Volver"
                  variant="secondary"
                  onPress={() => {
                    setVoidTarget(null);
                    setError(null);
                  }}
                  style={{ flex: 1 }}
                />
                <AppleButton
                  label="Confirmar Anulación"
                  icon="trash-outline"
                  variant="danger"
                  loading={loading}
                  onPress={handleConfirmVoid}
                  style={{ flex: 1.4 }}
                />
              </View>
            </View>
          ) : (
            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 420 }}>
              {sales.length === 0 ? (
                <AppleText size={14} muted style={{ textAlign: 'center', paddingVertical: 28 }}>
                  Aún no hay boletas emitidas.
                </AppleText>
              ) : (
                sales.map((s) => (
                  <View key={s.id} style={[styles.saleRow, { borderBottomColor: colors.borderSubtle }]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <AppleText size={14} weight="700" tabular>
                          {s.receiptNumber}
                        </AppleText>
                        <AppleBadge
                          label={s.status === 'COMPLETED' ? 'Emitida' : 'Anulada'}
                          tone={s.status === 'COMPLETED' ? 'success' : 'danger'}
                        />
                      </View>
                      <AppleText size={12} muted>
                        Cajero: {s.cashierName} · {s.itemsCount} ítems · {new Date(s.createdAt).toLocaleTimeString('es-CL')}
                      </AppleText>
                      {s.voidReason ? (
                        <AppleText size={11} color={colors.danger}>
                          Motivo anulación: {s.voidReason}
                        </AppleText>
                      ) : null}
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 6 }}>
                      <AppleText size={15} weight="700" tabular>
                        {formatCLP(s.totalAmount)}
                      </AppleText>
                      {s.status === 'COMPLETED' ? (
                        <AppleButton
                          label="Anular"
                          size="sm"
                          variant="secondary"
                          onPress={() => {
                            setError(null);
                            setVoidTarget(s);
                          }}
                        />
                      ) : null}
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
          )}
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
  card: { width: '100%', maxWidth: 580, gap: 14, padding: 22, borderRadius: 22 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  closeBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  voidBox: { borderRadius: 14, padding: 16, gap: 12 },
  saleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
