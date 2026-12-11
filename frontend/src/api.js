import axios from 'axios';

// Same-origin by default (single-service deploy: backend serves this frontend).
// Split deploy (e.g. Vercel frontend + Render API): set VITE_SERVER_URL to the
// API origin, e.g. VITE_SERVER_URL=https://campusconnect.onrender.com
export const SERVER_URL = (import.meta.env.VITE_SERVER_URL || '').replace(/\/$/, '');

const api = axios.create({
  baseURL: SERVER_URL ? `${SERVER_URL}/api` : '/api',
  timeout: 15000
});

export function getAnonToken() {
  try {
    let tok = localStorage.getItem('cc_anon_token');
    if (!tok || tok.length < 16) {
      const bytes = new Uint8Array(18);
      if (window.crypto?.getRandomValues) {
        window.crypto.getRandomValues(bytes);
      } else {
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
      }
      tok = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem('cc_anon_token', tok);
    }
    return tok;
  } catch {
    return '';
  }
}

api.interceptors.request.use((c) => {
  const t = localStorage.getItem('cc_token');
  if (t) c.headers.Authorization = `Bearer ${t}`;
  const anon = getAnonToken();
  if (anon) c.headers['X-Anon-Token'] = anon;
  return c;
});

function clearSession() {
  localStorage.removeItem('cc_token');
  localStorage.removeItem('cc_user');
  localStorage.removeItem('cc_admin');
  window.dispatchEvent(new CustomEvent('cc:unauthorized'));
}

api.interceptors.response.use(
  (r) => r,
  (err) => {
    const status = err.response?.status;
    const message = err.response?.data?.error || '';
    // Expired/invalid token → drop session via SPA event (no full page reload)
    if (status === 401 && localStorage.getItem('cc_token')) {
      clearSession();
    }
    // Banned account → end stale session cleanly
    if (status === 403 && /suspended/i.test(message) && localStorage.getItem('cc_token')) {
      clearSession();
    }
    return Promise.reject(err);
  }
);

// Login-gated download: plain <a href> can't carry a JWT, so verify via the
// API (counts the download) then save the file.
export async function downloadPyq(id) {
  const { data } = await api.get(`/pyq/${id}/download`);
  const url = data.url.startsWith('http') ? data.url : `${SERVER_URL}${data.url}`;
  const name = data.fileName || 'download';
  const res = await fetch(url, {
    signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(30000) : undefined
  });
  if (!res.ok) throw new Error('Could not download file.');
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}

export default api;
