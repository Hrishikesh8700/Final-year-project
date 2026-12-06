const API_BASE_URL_STORAGE_KEY = 'avma_python_api_base_url';

export const DEFAULT_API_BASE_URL: string = (
  import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:8000'
)
  .trim()
  .replace(/\/+$/, '');

export function normalizeApiBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

export function getStoredApiBaseUrl(): string {
  try {
    const saved = localStorage.getItem(API_BASE_URL_STORAGE_KEY);
    if (saved !== null) {
      return normalizeApiBaseUrl(saved);
    }
  } catch {
    // ignore storage read failures
  }
  return DEFAULT_API_BASE_URL;
}

export function setStoredApiBaseUrl(url: string): string {
  const normalized = normalizeApiBaseUrl(url);
  try {
    localStorage.setItem(API_BASE_URL_STORAGE_KEY, normalized);
  } catch {
    // ignore storage write failures
  }
  return normalized;
}

export function resetStoredApiBaseUrl(): string {
  try {
    localStorage.removeItem(API_BASE_URL_STORAGE_KEY);
  } catch {
    // ignore storage remove failures
  }
  return DEFAULT_API_BASE_URL;
}

export function buildHttpUrl(baseUrl: string, path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const cleanBase = normalizeApiBaseUrl(baseUrl);
  if (!cleanBase) {
    return normalizedPath;
  }
  return `${cleanBase}${normalizedPath}`;
}

export function buildWsUrl(baseUrl: string, path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const cleanBase = normalizeApiBaseUrl(baseUrl);

  if (!cleanBase) {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}${normalizedPath}`;
  }

  if (cleanBase.startsWith('https://')) {
    return `wss://${cleanBase.slice('https://'.length)}${normalizedPath}`;
  }
  if (cleanBase.startsWith('http://')) {
    return `ws://${cleanBase.slice('http://'.length)}${normalizedPath}`;
  }
  if (cleanBase.startsWith('wss://') || cleanBase.startsWith('ws://')) {
    return `${cleanBase}${normalizedPath}`;
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${cleanBase}${normalizedPath}`;
}
