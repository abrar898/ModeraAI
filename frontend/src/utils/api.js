import axios from 'axios';
import { API_BASE } from './config';

const api = axios.create({ baseURL: API_BASE, timeout: 90_000 });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const url = err.config?.url || '';
    // A wrong password is a 401 too — let the form show the error instead of reloading.
    const isAuthForm = url.includes('/auth/login') || url.includes('/auth/register');
    if (err.response?.status === 401 && !isAuthForm) {
      localStorage.removeItem('token');
      if (!['/login', '/register', '/'].includes(window.location.pathname)) {
        window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
      }
    }
    return Promise.reject(err);
  }
);

/** Best human-readable message from an API error. */
export function errorMessage(err, fallback = 'Something went wrong') {
  if (!err?.response) return err?.code === 'ECONNABORTED' ? 'The server took too long to respond' : 'Cannot reach the server';
  return err.response.data?.message || fallback;
}

export default api;
