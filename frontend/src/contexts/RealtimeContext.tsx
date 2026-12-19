import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import { authApi, onUnauthorized, tokenStorage } from '../api';
import { env } from '../lib/env';
import { REPORT_TYPE_META } from '../lib/reports';
import type {
  DeliveryCreatedEvent,
  DeliveryStatusUpdatedEvent,
  InventoryUpdatedEvent,
  ReportStatusUpdatedEvent,
} from '../types';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

export type RealtimeConnectionStatus = 'connected' | 'reconnecting' | 'disconnected';

type EventListener<T> = (payload: T) => void;

export interface RealtimeContextValue {
  connectionStatus: RealtimeConnectionStatus;
  subscribeDeliveryCreated: (listener: EventListener<DeliveryCreatedEvent>) => () => void;
  subscribeDeliveryStatusUpdated: (
    listener: EventListener<DeliveryStatusUpdatedEvent>,
  ) => () => void;
  subscribeInventoryUpdated: (listener: EventListener<InventoryUpdatedEvent>) => () => void;
  subscribeReportStatusUpdated: (
    listener: EventListener<ReportStatusUpdatedEvent>,
  ) => () => void;
}

const REALTIME_NAMESPACE = '/realtime';
const TOKEN_REFRESH_COOLDOWN_MS = 5000;

interface SocketConnectErrorData {
  code?: string;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

interface RealtimeProviderProps {
  children: ReactNode;
}

export function RealtimeProvider({ children }: RealtimeProviderProps) {
  const { isAuthenticated, user } = useAuth();
  const { showToast } = useToast();

  const [connectionStatus, setConnectionStatus] =
    useState<RealtimeConnectionStatus>('disconnected');

  const socketRef = useRef<Socket | null>(null);
  const lastRefreshAttemptRef = useRef(0);
  const refreshingRef = useRef(false);

  const deliveryCreatedListenersRef = useRef<Set<EventListener<DeliveryCreatedEvent>>>(new Set());
  const deliveryStatusListenersRef = useRef<Set<EventListener<DeliveryStatusUpdatedEvent>>>(
    new Set(),
  );
  const inventoryUpdatedListenersRef = useRef<Set<EventListener<InventoryUpdatedEvent>>>(new Set());
  const reportStatusListenersRef = useRef<Set<EventListener<ReportStatusUpdatedEvent>>>(
    new Set(),
  );

  const showToastRef = useRef(showToast);
  useEffect(() => {
    showToastRef.current = showToast;
  }, [showToast]);

  const disconnectSocket = useCallback(() => {
    const socket = socketRef.current;
    if (socket) {
      socket.removeAllListeners();
      socket.io.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    }
    setConnectionStatus('disconnected');
  }, []);

  useEffect(() => {
    return onUnauthorized(() => {
      disconnectSocket();
    });
  }, [disconnectSocket]);

  const userId = user?.id ?? null;
  const userBranchId = user?.branchId ?? null;
  const userRole = user?.role ?? null;

  useEffect(() => {
    if (!isAuthenticated || !userId) {
      disconnectSocket();
      return;
    }

    const socketUrl = `${env.socketUrl}${REALTIME_NAMESPACE}`;
    setConnectionStatus('reconnecting');

    const socket = io(socketUrl, {
      auth: (cb) => {
        const token = tokenStorage.getAccessToken();
        cb({ token: token ?? '' });
      },
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
    });

    socketRef.current = socket;

    const handleConnect = () => {
      setConnectionStatus('connected');
    };

    const handleDisconnect = (reason: Socket.DisconnectReason) => {
      if (reason === 'io server disconnect' || reason === 'io client disconnect') {
        setConnectionStatus('disconnected');
      } else {
        setConnectionStatus('reconnecting');
      }
    };

    const handleConnectError = (error: Error & { data?: SocketConnectErrorData }) => {
      setConnectionStatus('reconnecting');
      const code = error.data?.code;
      if (code === 'UNAUTHORIZED' && tokenStorage.getRefreshToken()) {
        const now = Date.now();
        if (!refreshingRef.current && now - lastRefreshAttemptRef.current >= TOKEN_REFRESH_COOLDOWN_MS) {
          refreshingRef.current = true;
          lastRefreshAttemptRef.current = now;
          authApi
            .getMe()
            .then(() => {
              if (socketRef.current === socket && !socket.connected) {
                socket.connect();
              }
            })
            .catch(() => {
              // Unauthorized flow is already handled by httpClient interceptor + onUnauthorized.
            })
            .finally(() => {
              refreshingRef.current = false;
            });
        }
      }
    };

    const handleReconnectAttempt = () => {
      setConnectionStatus('reconnecting');
    };

    const handleReconnectFailed = () => {
      setConnectionStatus('disconnected');
    };

    const handleDeliveryCreated = (payload: DeliveryCreatedEvent) => {
      deliveryCreatedListenersRef.current.forEach((listener) => {
        listener(payload);
      });
      showToastRef.current({
        type: 'info',
        title: `Đơn giao hàng mới: ${payload.orderCode}`,
        description: `Trạng thái khởi tạo: ${payload.status}`,
      });
    };

    const handleDeliveryStatusUpdated = (payload: DeliveryStatusUpdatedEvent) => {
      deliveryStatusListenersRef.current.forEach((listener) => {
        listener(payload);
      });
      const toastType =
        payload.toStatus === 'DELIVERED'
          ? 'success'
          : payload.toStatus === 'FAILED'
            ? 'error'
            : 'info';
      const detail =
        payload.toStatus === 'FAILED' && payload.failedReason
          ? `Lý do: ${payload.failedReason}`
          : payload.note
            ? payload.note
            : undefined;

      showToastRef.current({
        type: toastType,
        title: `Đơn ${payload.orderCode} chuyển ${payload.fromStatus} → ${payload.toStatus}`,
        description: detail,
      });
    };

    const handleInventoryUpdated = (payload: InventoryUpdatedEvent) => {
      inventoryUpdatedListenersRef.current.forEach((listener) => {
        listener(payload);
      });
    };

    const handleReportStatusUpdated = (payload: ReportStatusUpdatedEvent) => {
      reportStatusListenersRef.current.forEach((listener) => {
        listener(payload);
      });

      const typeLabel = REPORT_TYPE_META[payload.type]?.label ?? payload.type;

      if (payload.status === 'COMPLETED') {
        const detailParts: string[] = [];
        if (payload.fileName) {
          detailParts.push(payload.fileName);
        }
        if (typeof payload.totalRows === 'number') {
          detailParts.push(`${new Intl.NumberFormat('vi-VN').format(payload.totalRows)} dòng`);
        }

        showToastRef.current({
          type: 'success',
          title: `Báo cáo "${typeLabel}" (${payload.format}) đã hoàn tất`,
          description: detailParts.length > 0 ? detailParts.join(' · ') : undefined,
        });
      } else if (payload.status === 'FAILED') {
        showToastRef.current({
          type: 'error',
          title: `Xuất báo cáo "${typeLabel}" (${payload.format}) thất bại`,
          description: payload.errorMessage ?? 'Đã xảy ra lỗi trong quá trình xử lý nền.',
        });
      }
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleConnectError);
    socket.io.on('reconnect_attempt', handleReconnectAttempt);
    socket.io.on('reconnect_failed', handleReconnectFailed);
    socket.on('delivery.created', handleDeliveryCreated);
    socket.on('delivery.status_updated', handleDeliveryStatusUpdated);
    socket.on('inventory.updated', handleInventoryUpdated);
    socket.on('report.status_updated', handleReportStatusUpdated);

    return () => {
      socket.removeAllListeners();
      socket.io.removeAllListeners();
      socket.disconnect();
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
      setConnectionStatus('disconnected');
    };
  }, [isAuthenticated, userId, userBranchId, userRole, disconnectSocket]);

  const subscribeDeliveryCreated = useCallback(
    (listener: EventListener<DeliveryCreatedEvent>) => {
      deliveryCreatedListenersRef.current.add(listener);
      return () => {
        deliveryCreatedListenersRef.current.delete(listener);
      };
    },
    [],
  );

  const subscribeDeliveryStatusUpdated = useCallback(
    (listener: EventListener<DeliveryStatusUpdatedEvent>) => {
      deliveryStatusListenersRef.current.add(listener);
      return () => {
        deliveryStatusListenersRef.current.delete(listener);
      };
    },
    [],
  );

  const subscribeInventoryUpdated = useCallback(
    (listener: EventListener<InventoryUpdatedEvent>) => {
      inventoryUpdatedListenersRef.current.add(listener);
      return () => {
        inventoryUpdatedListenersRef.current.delete(listener);
      };
    },
    [],
  );

  const subscribeReportStatusUpdated = useCallback(
    (listener: EventListener<ReportStatusUpdatedEvent>) => {
      reportStatusListenersRef.current.add(listener);
      return () => {
        reportStatusListenersRef.current.delete(listener);
      };
    },
    [],
  );

  const value = useMemo<RealtimeContextValue>(
    () => ({
      connectionStatus,
      subscribeDeliveryCreated,
      subscribeDeliveryStatusUpdated,
      subscribeInventoryUpdated,
      subscribeReportStatusUpdated,
    }),
    [
      connectionStatus,
      subscribeDeliveryCreated,
      subscribeDeliveryStatusUpdated,
      subscribeInventoryUpdated,
      subscribeReportStatusUpdated,
    ],
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeContextValue {
  const context = useContext(RealtimeContext);
  if (!context) {
    throw new Error('useRealtime must be used within a RealtimeProvider');
  }
  return context;
}
