// ── API client: every call to the Express server goes through here ──────────
window.Api = (function () {
  const KEY = 'servicehubSession';
  let session = null;
  try { session = JSON.parse(sessionStorage.getItem(KEY)); } catch { session = null; }

  async function request(method, url, body) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (session && session.token) headers.Authorization = 'Bearer ' + session.token;
    const res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    let data = null;
    if (res.status !== 204) { try { data = await res.json(); } catch { data = null; } }
    if (res.status === 401 && session) { setSession(null); }
    if (!res.ok) {
      const err = new Error((data && data.error) || `Request failed (${res.status})`);
      err.status = res.status; err.details = data && data.details;
      throw err;
    }
    return data;
  }

  function setSession(s) {
    session = s;
    if (s) sessionStorage.setItem(KEY, JSON.stringify(s)); else sessionStorage.removeItem(KEY);
    window.dispatchEvent(new CustomEvent('session-changed'));
  }

  const qs = params => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '' && v !== 'All') p.set(k, v);
    const s = p.toString(); return s ? '?' + s : '';
  };

  return {
    user: () => (session ? session.user : null),
    async login(username, password) {
      const s = await request('POST', '/api/auth/login', { username, password });
      setSession(s); return s.user;
    },
    async logout() { try { await request('POST', '/api/auth/logout'); } catch { /* ignore */ } setSession(null); },
    checkSession: () => request('GET', '/api/auth/me'),
    getRecords: (filters = {}) => request('GET', '/api/records' + qs(filters)),
    getStats: () => request('GET', '/api/records/stats'),
    createPrediction: payload => request('POST', '/api/predictions', payload),
    listPredictions: (status) => request('GET', '/api/predictions' + qs({ status })),
    getPrediction: id => request('GET', '/api/predictions/' + encodeURIComponent(id)),
    reviewPrediction: (id, status, note) => request('PATCH', `/api/predictions/${encodeURIComponent(id)}/review`, { status, note }),
    deletePrediction: id => request('DELETE', '/api/predictions/' + encodeURIComponent(id)),
  };
})();
