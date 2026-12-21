import { Platform } from 'react-native';

export const BFF_URL = process.env.EXPO_PUBLIC_BFF_URL || 'http://localhost:3001/api/v1';

interface SessionHandlers {
  getNativeRefreshToken?: () => Promise<string | null>;
  onTokenRefreshed?: (tokens: { accessToken: string; refreshToken?: string }) => Promise<void> | void;
  onSessionExpired?: () => void;
}

class BffClient {
  private accessToken: string | null = null;
  private refreshPromise: Promise<boolean> | null = null;
  private handlers: SessionHandlers = {};

  setAccessToken(token: string | null) {
    this.accessToken = token;
  }

  configureSessionHandlers(handlers: SessionHandlers) {
    this.handlers = handlers;
  }

  private buildHeaders(idempotencyKey?: string): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'KoraPOS',
      'X-Client-Platform': Platform.OS === 'web' ? 'web' : 'native',
    };

    if (this.accessToken) {
      headers['Authorization'] = `Bearer ${this.accessToken}`;
    }
    if (idempotencyKey) {
      headers['Idempotency-Key'] = idempotencyKey;
    }
    return headers;
  }

  private async trySilentRefresh(): Promise<boolean> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      try {
        const nativeRefresh =
          Platform.OS !== 'web' && this.handlers.getNativeRefreshToken
            ? await this.handlers.getNativeRefreshToken()
            : null;

        const res = await fetch(`${BFF_URL}/auth/refresh`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'KoraPOS',
            'X-Client-Platform': Platform.OS === 'web' ? 'web' : 'native',
          },
          credentials: 'include',
          body: JSON.stringify(nativeRefresh ? { refreshToken: nativeRefresh } : {}),
        });

        if (!res.ok) return false;
        const data = (await res.json().catch(() => null)) as {
          accessToken?: string;
          refreshToken?: string;
        } | null;

        if (!data?.accessToken) return false;
        this.accessToken = data.accessToken;
        if (this.handlers.onTokenRefreshed) {
          await this.handlers.onTokenRefreshed({
            accessToken: data.accessToken,
            refreshToken: data.refreshToken,
          });
        }
        return true;
      } catch {
        return false;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  async request<T>(
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      body?: unknown;
      idempotencyKey?: string;
      skipAutoRefresh?: boolean;
    } = {},
  ): Promise<T> {
    const execute = () =>
      fetch(`${BFF_URL}${path}`, {
        method: options.method || 'GET',
        headers: this.buildHeaders(options.idempotencyKey),
        credentials: 'include',
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });

    let res = await execute();

    const isAuthRoute =
      path.startsWith('/auth/login') || path.startsWith('/auth/refresh') || path.startsWith('/auth/logout');

    if (res.status === 401 && !isAuthRoute && !options.skipAutoRefresh) {
      const refreshed = await this.trySilentRefresh();
      if (refreshed) {
        res = await execute();
      } else {
        this.accessToken = null;
        this.handlers.onSessionExpired?.();
      }
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = Array.isArray(data?.message) ? data.message.join(', ') : data?.message;
      throw new Error(msg || `Error HTTP ${res.status}`);
    }
    return data as T;
  }

  /**
   * Opens an authenticated SSE stream using a short-lived single-use ticket (no long-lived JWT in URL).
   */
  openAuthenticatedEventSource(topics: string[], onEvent: () => void): () => void {
    if (Platform.OS !== 'web' || typeof EventSource === 'undefined') {
      return () => {};
    }

    let cancelled = false;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = async () => {
      if (cancelled) return;
      try {
        const { ticket } = await this.request<{ ticket: string }>('/events/stream-ticket', {
          method: 'POST',
          body: {},
        });
        if (cancelled) return;

        es = new EventSource(`${BFF_URL}/events/stream?ticket=${encodeURIComponent(ticket)}`);
        for (const topic of topics) {
          es.addEventListener(topic, onEvent);
        }
        es.onerror = () => {
          es?.close();
          es = null;
          if (!cancelled) {
            reconnectTimer = setTimeout(connect, 5000);
          }
        };
      } catch {
        if (!cancelled) {
          reconnectTimer = setTimeout(connect, 10000);
        }
      }
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (es) {
        for (const topic of topics) {
          es.removeEventListener(topic, onEvent);
        }
        es.close();
      }
    };
  }
}

export const bffClient = new BffClient();

export function formatCLP(amount: number): string {
  return `$${Math.round(amount).toLocaleString('es-CL')}`;
}
