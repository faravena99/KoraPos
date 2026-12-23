import { Platform } from 'react-native';

const STORAGE_KEY = 'kora_pos_offline_sales_queue_v1';

export interface QueuedOfflineSale {
  idempotencyKey: string;
  localReceiptNumber: string;
  createdAt: string;
  body: {
    cashSessionId: string;
    items: Array<{ productId: string; quantity: number }>;
    payments: Array<{
      paymentMethodId: string;
      amount: number;
      tenderedAmount: number;
      referenceCode?: string;
    }>;
  };
  totalAmount: number;
}

export function isLikelyNetworkError(err: unknown): boolean {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  const msg = ((err as Error)?.message || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('network request failed') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('err_internet_disconnected')
  );
}

export function loadOfflineSalesQueue(): QueuedOfflineSale[] {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.localStorage) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineSalesQueue(queue: QueuedOfflineSale[]): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
  } catch {
    // Ignore quota errors
  }
}

export function enqueueOfflineSale(sale: QueuedOfflineSale): QueuedOfflineSale[] {
  const next = [...loadOfflineSalesQueue(), sale];
  saveOfflineSalesQueue(next);
  return next;
}

export function removeOfflineSale(idempotencyKey: string): QueuedOfflineSale[] {
  const next = loadOfflineSalesQueue().filter((s) => s.idempotencyKey !== idempotencyKey);
  saveOfflineSalesQueue(next);
  return next;
}
