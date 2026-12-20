export function getServerBaseUrl() {
  const envUrl = import.meta.env.VITE_SERVER_URL;
  if (envUrl && typeof envUrl === 'string' && envUrl.trim()) {
    return envUrl.trim().replace(/\/+$/, '');
  }
  return '';
}

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${getServerBaseUrl()}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  getPublicConfig: () => request('/api/config/public'),
  getIceServers: () => request('/api/ice-servers'),
  register: (payload) =>
    request('/api/auth/register', { method: 'POST', body: payload }),
  login: (payload) =>
    request('/api/auth/login', { method: 'POST', body: payload }),
  me: (token) => request('/api/auth/me', { token }),
  getHistory: (token) => request('/api/history', { token }),
  clearHistory: (token) =>
    request('/api/history', { method: 'DELETE', token }),

  adminLogin: (passcode) =>
    request('/api/admin/login', { method: 'POST', body: { passcode } }),
  adminOverview: (token) => request('/api/admin/overview', { token }),
  adminUpdateConfig: (token, config) =>
    request('/api/admin/config', { method: 'PUT', token, body: config }),
  adminReportAction: (token, reportId, payload) =>
    request(`/api/admin/reports/${encodeURIComponent(reportId)}/action`, {
      method: 'POST',
      token,
      body: payload,
    }),
  adminAddBan: (token, payload) =>
    request('/api/admin/bans', { method: 'POST', token, body: payload }),
  adminDeleteBan: (token, banId) =>
    request(`/api/admin/bans/${encodeURIComponent(banId)}`, {
      method: 'DELETE',
      token,
    }),
};
