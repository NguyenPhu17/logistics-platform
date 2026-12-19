const DEFAULT_API_BASE_URL = 'http://localhost:3000/api/v1';

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function deriveSocketUrl(apiBaseUrl: string): string {
  const stripped = normalizeBaseUrl(apiBaseUrl.replace(/\/api\/v1\/?$/i, ''));
  if (stripped.length > 0) {
    return stripped;
  }
  return typeof window !== 'undefined' ? window.location.origin : '';
}

const rawApiBaseUrl = import.meta.env.VITE_API_BASE_URL;
const apiBaseUrl = normalizeBaseUrl(
  rawApiBaseUrl && rawApiBaseUrl.trim().length > 0 ? rawApiBaseUrl : DEFAULT_API_BASE_URL,
);

const rawSocketUrl = import.meta.env.VITE_SOCKET_URL;
const socketUrl =
  rawSocketUrl && rawSocketUrl.trim().length > 0
    ? normalizeBaseUrl(rawSocketUrl)
    : deriveSocketUrl(apiBaseUrl);

export const env = {
  apiBaseUrl,
  socketUrl,
} as const;
