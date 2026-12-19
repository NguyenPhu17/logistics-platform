import axios, {
  AxiosError,
  AxiosHeaders,
  type AxiosInstance,
  type InternalAxiosRequestConfig,
} from 'axios';
import { env } from '../lib/env';
import type { RefreshTokenResponse } from '../types';
import { notifyUnauthorized } from './authEvents';
import { tokenStorage } from './tokenStorage';

interface RetriableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

const AUTH_BYPASS_REFRESH_PATHS = ['/auth/login', '/auth/refresh', '/auth/logout'] as const;

function extractPathname(url: string | undefined): string {
  if (!url) {
    return '';
  }
  try {
    const parsed = new URL(url, env.apiBaseUrl);
    return parsed.pathname.replace(/\/+$/, '');
  } catch {
    return url.split('?')[0].replace(/\/+$/, '');
  }
}

function shouldBypassRefresh(url: string | undefined): boolean {
  const pathname = extractPathname(url);
  return AUTH_BYPASS_REFRESH_PATHS.some((authPath) => pathname.endsWith(authPath));
}

function extractBearerToken(config: InternalAxiosRequestConfig): string | null {
  const headers = AxiosHeaders.from(config.headers);
  const authHeader = headers.get('Authorization');
  if (typeof authHeader !== 'string') {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match ? match[1] : null;
}

function setAuthorizationHeader(config: InternalAxiosRequestConfig, token: string): void {
  const headers = AxiosHeaders.from(config.headers);
  headers.set('Authorization', `Bearer ${token}`);
  config.headers = headers;
}

const refreshClient: AxiosInstance = axios.create({
  baseURL: env.apiBaseUrl,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
});

export const httpClient: AxiosInstance = axios.create({
  baseURL: env.apiBaseUrl,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
});

let refreshPromise: Promise<string> | null = null;

async function refreshAccessToken(): Promise<string> {
  if (refreshPromise) {
    return refreshPromise;
  }

  const refreshToken = tokenStorage.getRefreshToken();
  if (!refreshToken) {
    tokenStorage.clearTokens();
    notifyUnauthorized();
    return Promise.reject(new Error('Missing refresh token'));
  }

  refreshPromise = refreshClient
    .post<RefreshTokenResponse>('/auth/refresh', { refreshToken })
    .then(({ data }) => {
      if (!data?.accessToken) {
        throw new Error('Refresh response missing accessToken');
      }
      tokenStorage.setTokens({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken ?? refreshToken,
      });
      return data.accessToken;
    })
    .catch((error: unknown) => {
      tokenStorage.clearTokens();
      notifyUnauthorized();
      throw error;
    })
    .finally(() => {
      refreshPromise = null;
    });

  return refreshPromise;
}

httpClient.interceptors.request.use((config) => {
  const accessToken = tokenStorage.getAccessToken();
  if (accessToken) {
    const headers = AxiosHeaders.from(config.headers);
    if (!headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${accessToken}`);
      config.headers = headers;
    }
  }
  return config;
});

httpClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetriableRequestConfig | undefined;
    const status = error.response?.status;

    if (
      status !== 401 ||
      !originalRequest ||
      originalRequest._retry ||
      shouldBypassRefresh(originalRequest.url)
    ) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    const currentAccessToken = tokenStorage.getAccessToken();
    const requestAccessToken = extractBearerToken(originalRequest);
    if (currentAccessToken && requestAccessToken && currentAccessToken !== requestAccessToken) {
      setAuthorizationHeader(originalRequest, currentAccessToken);
      return httpClient(originalRequest);
    }

    const newAccessToken = await refreshAccessToken();
    setAuthorizationHeader(originalRequest, newAccessToken);
    return httpClient(originalRequest);
  },
);
