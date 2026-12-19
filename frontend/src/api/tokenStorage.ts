import type { AuthTokens } from '../types';

const ACCESS_TOKEN_KEY = 'logiflow_access_token';
const REFRESH_TOKEN_KEY = 'logiflow_refresh_token';

function readStorage(key: string): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(key, value);
  } catch {
    return;
  }
}

function removeStorage(key: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.removeItem(key);
  } catch {
    return;
  }
}

export const tokenStorage = {
  getAccessToken(): string | null {
    return readStorage(ACCESS_TOKEN_KEY);
  },

  getRefreshToken(): string | null {
    return readStorage(REFRESH_TOKEN_KEY);
  },

  setTokens(tokens: AuthTokens): void {
    writeStorage(ACCESS_TOKEN_KEY, tokens.accessToken);
    writeStorage(REFRESH_TOKEN_KEY, tokens.refreshToken);
  },

  setAccessToken(accessToken: string): void {
    writeStorage(ACCESS_TOKEN_KEY, accessToken);
  },

  clearTokens(): void {
    removeStorage(ACCESS_TOKEN_KEY);
    removeStorage(REFRESH_TOKEN_KEY);
  },
};
