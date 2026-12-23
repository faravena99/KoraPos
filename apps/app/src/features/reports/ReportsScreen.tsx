import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { bffClient, formatCLP } from '../../shared/api/bffClient';
import { useAppleTheme } from '../../shared/theme/ThemeProvider';
import {
  AppleBadge,
  AppleButton,
  AppleCard,
  AppleStatCard,
  AppleText,
} from '../../shared/ui/AppleComponents';
import { useAuth } from '../auth/AuthContext';

interface DashboardData {
  kpis: {
    totalSales: number;
    salesCount: number;
    avgTicket: number;
    todaySales: number;
    todayCount: number;
    grossProfit: number;
    marginPercent: number;
  };
  byPaymentMethod: Array<{ code: string; name: string; total: number; count: number }>;
  topProducts: Array<{
    productId: string;
    sku: string;
    name: string;
    unitsSold: number;
    revenue: number;
    profit: number;
  }>;
  byCashier: Array<{ cashierName: string; salesCount: number; totalSold: number }>;
  eda: {
    broker: { transport: string; connected: boolean };
    outbox: { pending: number; published: number; failed: number };
    dlq: { open: number; reprocessed: number };
    idempotentProcessedTotal: number;
  };
}

interface DlqItem {
  id: string;
  topic: string;
  consumerName: string;
  errorMessage: string;
  attempts: number;
  status: 'OPEN' | 'REPROCESSED' | 'DISCARDED';
  createdAt: string;
}

interface DteDocumentRow {
  id: string;
  documentType: string;
  folio: number;
  provider: string;
  status: string;
  trackId: string;
  receiptNumber: string;
  totalAmount: number;
  issuedAt: string;
}

interface DailyOwnerSummary {
  date: string;
  todaySales: number;
  salesCount: number;
  grossProfit: number;
  dteIssuedToday: number;
  messageText: string;
  whatsappUrl: string;
}

export const ReportsScreen: React.FC = () => {
  const { colors } = useAppleTheme();
  const { hasPermission } = useAuth();
  const canSeeAudit = hasPermission('audit:read');
  const canReplayDlq = hasPermission('settings:manage');

  const [data, setData] = useState<DashboardData | null>(null);
  const [dlq, setDlq] = useState<DlqItem[]>([]);
  const [dteDocs, setDteDocs] = useState<DteDocumentRow[]>([]);
  const [dteProvider, setDteProvider] = useState<string>('SANDBOX');
  const [dailySummary, setDailySummary] = useState<DailyOwnerSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [dash, dteRes, summaryRes] = await Promise.all([
        bffClient.request<DashboardData>('/reports/dashboard'),
        bffClient.request<{ provider: string; items: DteDocumentRow[] }>('/integrations/dte?limit=12').catch(() => null),
        bffClient.request<DailyOwnerSummary>('/integrations/daily-summary').catch(() => null),
      ]);
      setData(dash);
      if (dteRes) {
        setDteProvider(dteRes.provider);
        setDteDocs(dteRes.items);
      }
      if (summaryRes) {
        setDailySummary(summaryRes);
      }
      if (canSeeAudit) {
        const dlqRes = await bffClient.request<{ items: DlqItem[] }>('/events/dlq');
        setDlq(dlqRes.items);
      }
    } catch (e) {
      setStatusMsg((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleCopySummary = async () => {
    if (!dailySummary) return;
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(dailySummary.messageText);
        setStatusMsg('Resumen diario copiado al portapapeles.');
      }
    } catch {
      setStatusMsg('No se pudo copiar automáticamente.');
    }
  };

  const handleOpenWhatsApp = async () => {
    if (!dailySummary) return;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(dailySummary.whatsappUrl, '_blank', 'noopener,noreferrer');
    } else {
      await Linking.openURL(dailySummary.whatsappUrl);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleReprocess = async (id: string) => {
    try {
      await bffClient.request(`/events/dlq/${id}/reprocess`, { method: 'POST' });
      setStatusMsg('Evento DLQ reprocesado correctamente.');
      await loadAll();
    } catch (e) {
      setStatusMsg((e as Error).message);
    }
  };

  const maxPayTotal = Math.max(1, ...(data?.byPaymentMethod.map((p) => p.total) ?? [1]));

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.container}>
      <View style={styles.headerRow}>
        <View>
          <AppleText size={24} weight="700">
            Reportes y Motor de Eventos
          </AppleText>
          <AppleText size={13} muted>
            Ventas, margen bruto real, rendimiento por cajero y salud del bus de eventos (Outbox / DLQ).
          </AppleText>
        </View>
        <AppleButton
          label="Actualizar"
          icon="refresh-outline"
          variant="secondary"
          loading={loading}
          onPress={loadAll}
        />
      </View>

      {statusMsg ? (
        <View style={[styles.banner, { backgroundColor: colors.accentSoft }]}>
          <AppleText size={13} weight="600" color={colors.accent}>{statusMsg}</AppleText>
        </View>
      ) : null}

      {/* Financial KPIs */}
      <View style={styles.kpiRow}>
        <AppleStatCard
          label={`Ventas Hoy (${data?.kpis.todayCount ?? 0})`}
          value={formatCLP(data?.kpis.todaySales ?? 0)}
          icon="today-outline"
          tone="accent"
        />
        <AppleStatCard
          label={`Ventas Acumuladas (${data?.kpis.salesCount ?? 0})`}
          value={formatCLP(data?.kpis.totalSales ?? 0)}
          icon="cash-outline"
          tone="success"
        />
        <AppleStatCard
          label={`Utilidad Bruta (${data?.kpis.marginPercent ?? 0}%)`}
          value={formatCLP(data?.kpis.grossProfit ?? 0)}
          icon="trending-up-outline"
          tone="success"
        />
        <AppleStatCard
          label="Ticket Promedio"
          value={formatCLP(data?.kpis.avgTicket ?? 0)}
          icon="receipt-outline"
          tone="accent"
        />
      </View>

      {/* Split Row: Payment Breakdown & Top Products */}
      <View style={styles.twoCol}>
        <AppleCard style={{ flex: 1, minWidth: 300, gap: 12 }}>
          <AppleText size={16} weight="700">
            Ingresos por Medio de Pago
          </AppleText>
          {data?.byPaymentMethod.map((pm) => {
            const pct = Math.max(4, Math.round((pm.total / maxPayTotal) * 100));
            return (
              <View key={pm.code} style={{ gap: 5 }}>
                <View style={styles.rowBetween}>
                  <AppleText size={13} weight="600">{pm.name}</AppleText>
                  <AppleText size={13} weight="700" tabular>
                    {formatCLP(pm.total)} <AppleText size={11} muted>({pm.count})</AppleText>
                  </AppleText>
                </View>
                <View style={[styles.barTrack, { backgroundColor: colors.surfaceSecondary }]}>
                  <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: colors.accent }]} />
                </View>
              </View>
            );
          })}

          <View style={{ marginTop: 8, gap: 8 }}>
            <AppleText size={15} weight="700">
              Ventas por Cajero
            </AppleText>
            {(data?.byCashier.length ?? 0) === 0 ? (
              <AppleText size={13} muted>Aún no hay ventas registradas.</AppleText>
            ) : (
              data?.byCashier.map((c) => (
                <View key={c.cashierName} style={[styles.listRow, { borderBottomColor: colors.borderSubtle }]}>
                  <AppleText size={13} weight="600">{c.cashierName}</AppleText>
                  <AppleText size={13} weight="700" tabular>
                    {formatCLP(c.totalSold)} <AppleText size={11} muted>({c.salesCount} boletas)</AppleText>
                  </AppleText>
                </View>
              ))
            )}
          </View>
        </AppleCard>

        <AppleCard style={{ flex: 1.2, minWidth: 320, gap: 10 }}>
          <AppleText size={16} weight="700">
            Productos Más Vendidos y Margen
          </AppleText>
          {(data?.topProducts.length ?? 0) === 0 ? (
            <AppleText size={13} muted>Realiza ventas en caja para ver el ranking de margen real.</AppleText>
          ) : (
            data?.topProducts.map((p) => (
              <View key={p.productId} style={[styles.listRow, { borderBottomColor: colors.borderSubtle }]}>
                <View style={{ flex: 1 }}>
                  <AppleText size={13} weight="600" numberOfLines={1}>{p.name}</AppleText>
                  <AppleText size={11} muted tabular>{p.sku} · {p.unitsSold} vendidos</AppleText>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <AppleText size={14} weight="700" tabular>{formatCLP(p.revenue)}</AppleText>
                  <AppleText size={11} color={colors.success} tabular>+{formatCLP(p.profit)} margen</AppleText>
                </View>
              </View>
            ))
          )}
        </AppleCard>
      </View>

      {/* Phase 3: Daily Owner WhatsApp Digest & SII Electronic Boleta DTE Panel */}
      <View style={[styles.twoCol, { marginTop: 16 }]}>
        {dailySummary ? (
          <AppleCard style={{ flex: 1, minWidth: 310, gap: 12 }}>
            <View style={styles.rowBetween}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="logo-whatsapp" size={20} color={colors.success} />
                <AppleText size={16} weight="700">
                  Resumen Diario WhatsApp ({dailySummary.date})
                </AppleText>
              </View>
              <AppleBadge label="Para el Dueño" tone="success" />
            </View>
            <View style={[styles.summaryPreview, { backgroundColor: colors.surfaceSecondary }]}>
              <AppleText size={12} style={{ lineHeight: 18 }}>
                {dailySummary.messageText}
              </AppleText>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <AppleButton
                label="Enviar por WhatsApp"
                icon="logo-whatsapp"
                variant="success"
                size="sm"
                onPress={handleOpenWhatsApp}
              />
              <AppleButton
                label="Copiar Texto"
                icon="copy-outline"
                variant="secondary"
                size="sm"
                onPress={handleCopySummary}
              />
            </View>
          </AppleCard>
        ) : null}

        <AppleCard style={{ flex: 1.2, minWidth: 320, gap: 10 }}>
          <View style={styles.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="document-lock-outline" size={19} color={colors.accent} />
              <AppleText size={16} weight="700">
                Boletas Electrónicas SII (DTE 39)
              </AppleText>
            </View>
            <AppleBadge label={`Motor: ${dteProvider}`} tone="accent" />
          </View>
          <AppleText size={12} muted>
            Emitidas automáticamente vía Transactional Outbox sin frenar la caja (tolerante a caídas del SII con DLQ).
          </AppleText>
          {dteDocs.length === 0 ? (
            <AppleText size={13} muted style={{ paddingVertical: 8 }}>
              Aún no hay boletas DTE emitidas. Realiza una venta en Caja para ver la emisión automática.
            </AppleText>
          ) : (
            dteDocs.map((doc) => (
              <View key={doc.id} style={[styles.listRow, { borderBottomColor: colors.borderSubtle }]}>
                <View style={{ flex: 1 }}>
                  <AppleText size={13} weight="700" tabular>
                    Folio SII #{doc.folio} · {doc.receiptNumber}
                  </AppleText>
                  <AppleText size={11} muted>
                    Track: {doc.trackId}
                  </AppleText>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 3 }}>
                  <AppleText size={13} weight="700" tabular>
                    {formatCLP(doc.totalAmount)}
                  </AppleText>
                  <AppleBadge label={doc.status} tone="success" />
                </View>
              </View>
            ))
          )}
        </AppleCard>
      </View>

      {/* EDA Outbox + Pub/Sub + DLQ Monitor */}
      {canSeeAudit && data?.eda ? (
        <AppleCard style={{ gap: 14, marginTop: 16 }}>
          <View style={styles.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name="git-network-outline" size={20} color={colors.accent} />
              <View>
                <AppleText size={17} weight="700">
                  Arquitectura de Eventos (Transactional Outbox · Pub/Sub · DLQ)
                </AppleText>
                <AppleText size={12} muted>
                  Broker activo: {data.eda.broker.transport}
                </AppleText>
              </View>
            </View>
            <AppleBadge
              label={data.eda.dlq.open === 0 ? 'Sistema Saludable (0 DLQ)' : `${data.eda.dlq.open} en DLQ`}
              tone={data.eda.dlq.open === 0 ? 'success' : 'danger'}
            />
          </View>

          <View style={styles.edaStrip}>
            <View style={[styles.edaPill, { backgroundColor: colors.surfaceSecondary }]}>
              <AppleText size={11} muted>Outbox Publicados</AppleText>
              <AppleText size={18} weight="700" tabular>{data.eda.outbox.published}</AppleText>
            </View>
            <View style={[styles.edaPill, { backgroundColor: colors.surfaceSecondary }]}>
              <AppleText size={11} muted>Pendientes</AppleText>
              <AppleText size={18} weight="700" tabular>{data.eda.outbox.pending}</AppleText>
            </View>
            <View style={[styles.edaPill, { backgroundColor: colors.surfaceSecondary }]}>
              <AppleText size={11} muted>Procesados Idempotentes</AppleText>
              <AppleText size={18} weight="700" color={colors.success} tabular>
                {data.eda.idempotentProcessedTotal}
              </AppleText>
            </View>
            <View style={[styles.edaPill, { backgroundColor: colors.surfaceSecondary }]}>
              <AppleText size={11} muted>DLQ Abiertos / Reprocesados</AppleText>
              <AppleText
                size={18}
                weight="700"
                color={data.eda.dlq.open > 0 ? colors.danger : colors.textPrimary}
                tabular
              >
                {data.eda.dlq.open} / {data.eda.dlq.reprocessed}
              </AppleText>
            </View>
          </View>

          {dlq.length > 0 ? (
            <View style={{ gap: 6 }}>
              <AppleText size={12} weight="700" muted>COLA DE FALLOS (DEAD LETTER QUEUE)</AppleText>
              {dlq.map((ev) => (
                <View key={ev.id} style={[styles.listRow, { borderBottomColor: colors.borderSubtle }]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                      <AppleBadge label={ev.topic} tone="neutral" />
                      <AppleBadge
                        label={ev.status}
                        tone={ev.status === 'OPEN' ? 'danger' : 'success'}
                      />
                    </View>
                    <AppleText size={12} weight="600">{ev.consumerName}: {ev.errorMessage}</AppleText>
                  </View>
                  {ev.status === 'OPEN' && canReplayDlq ? (
                    <AppleButton
                      label="Reprocesar"
                      icon="refresh-outline"
                      size="sm"
                      onPress={() => handleReprocess(ev.id)}
                    />
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}
        </AppleCard>
      ) : null}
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
  banner: { padding: 12, borderRadius: 12, marginBottom: 14 },
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 16 },
  twoCol: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  barTrack: { height: 7, borderRadius: 999, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 999 },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  edaStrip: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  edaPill: { flex: 1, minWidth: 140, padding: 12, borderRadius: 12, gap: 4 },
  summaryPreview: { padding: 12, borderRadius: 12 },
});
