// Обёртка над fetch: JSON, cookie-сессии, понятные ошибки.
async function request(method, path, body, isForm = false) {
  const opts = { method, credentials: 'same-origin', headers: {} };
  if (body !== undefined && !isForm) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  if (isForm) opts.body = body; // FormData (загрузка файлов)
  const res = await fetch('/api' + path, opts);
  if (res.status === 401 && !path.startsWith('/auth')) {
    location.hash = '#/login';
    throw new Error('Не авторизован');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || ('Ошибка ' + res.status));
  return data;
}

export const api = {
  get: (p) => request('GET', p),
  post: (p, b) => request('POST', p, b),
  patch: (p, b) => request('PATCH', p, b),
  put: (p, b) => request('PUT', p, b),
  del: (p) => request('DELETE', p),
  upload: (p, formData) => request('POST', p, formData, true),
};
