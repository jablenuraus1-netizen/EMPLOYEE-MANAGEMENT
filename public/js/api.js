/* TempoDesk Fetch Client with automatic Synchronizer CSRF token handling */
(function () {
  let csrfToken = '';

  function setCsrfToken(token) {
    if (typeof token === 'string' && token.length > 0) {
      csrfToken = token;
    }
  }

  async function ensureCsrf() {
    if (csrfToken) return csrfToken;
    const res = await fetch('/api/auth/csrf', { credentials: 'same-origin' });
    const data = await res.json();
    setCsrfToken(data.csrfToken);
    return csrfToken;
  }

  async function request(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = { ...(options.headers || {}) };

    if (options.body !== undefined && !(options.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
    }

    if (method !== 'GET' && method !== 'HEAD') {
      await ensureCsrf();
      headers['X-CSRF-Token'] = csrfToken;
    }

    const res = await fetch(path, {
      ...options,
      method,
      headers,
      credentials: 'same-origin',
      body:
        options.body !== undefined && typeof options.body !== 'string'
          ? JSON.stringify(options.body)
          : options.body,
    });

    const isJson = (res.headers.get('content-type') || '').includes('application/json');
    const data = isJson ? await res.json() : await res.text();

    if (!res.ok) {
      const msg = (data && data.error) || `Request failed (${res.status})`;
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  window.TD_API = {
    setCsrfToken,
    ensureCsrf,
    get: (path) => request(path, { method: 'GET' }),
    post: (path, body) => request(path, { method: 'POST', body }),
    patch: (path, body) => request(path, { method: 'PATCH', body }),
    del: (path) => request(path, { method: 'DELETE' }),
  };
})();
