// Where the API lives. Empty in development: Vite proxies /api and /socket.io to the backend.
// In production set VITE_API_URL to the API origin, e.g. https://moderaai-api.onrender.com
export const API_ORIGIN = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '').replace(/\/api$/, '');

export const API_BASE = `${API_ORIGIN}/api`;

export const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || API_ORIGIN || undefined;

/** Turn an API-relative path (e.g. /api/submissions/…/images/0) into a loadable URL. */
export function apiUrl(path) {
  if (!path) return null;
  if (/^(https?:|blob:|data:)/.test(path)) return path;
  const origin = API_ORIGIN || (typeof window !== 'undefined' ? window.location.origin : '');
  return `${origin}${path.startsWith('/') ? path : `/${path}`}`;
}
