const DEFAULT_API_BASE_URL = 'http://localhost:3000/api/v1';

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

const rawApiBaseUrl = import.meta.env.VITE_API_BASE_URL;

export const env = {
  apiBaseUrl: normalizeBaseUrl(
    rawApiBaseUrl && rawApiBaseUrl.trim().length > 0 ? rawApiBaseUrl : DEFAULT_API_BASE_URL,
  ),
} as const;
