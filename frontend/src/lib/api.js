// Every call to our server goes through api().

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status; // 0 = we never reached the server
    this.code = code;
    this.details = details;
  }
}

async function send(path, { method = 'GET', body, headers, signal } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      signal,
      credentials: 'same-origin', // send our httpOnly login cookies
      headers: { ...(body && { 'content-type': 'application/json' }), ...headers },
      body: body && JSON.stringify(body),
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError(0, 'OFFLINE', "Can't reach the server. Check your connection.");
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (res.ok) return data;
  const err = data?.error ?? {};
  throw new ApiError(
    res.status,
    err.code ?? 'HTTP_ERROR',
    err.message ?? 'Something went wrong. Please try again.',
    err.details,
  );
}

// ---- keeping the login fresh ----
let refreshing = null;
let onSignedOut = () => {};
export const whenSignedOut = (fn) => (onSignedOut = fn);

/** Ten requests can find the access token expired together. They share ONE refresh. */
export function refresh() {
  refreshing ??= send('/auth/refresh', { method: 'POST' })
    .catch((e) => {
      // Another tab renewed a moment ago, and its new cookie is ours too.
      if (e.code !== 'REFRESH_RACE') throw e;
    })
    .finally(() => (refreshing = null));
  return refreshing;
}

const OPEN = ['/auth/login', '/auth/register', '/auth/complete', '/auth/forgot-password'];

export async function api(path, options) {
  try {
    return await send(path, options);
  } catch (e) {
    if (e.status !== 401 || OPEN.includes(path)) throw e;
    try {
      await refresh();
    } catch (r) {
      // Only a real "no" means signed out. A dropped connection must not log anyone out.
      if (r.status === 401) onSignedOut();
      throw r.status === 401 ? e : r;
    }
    return send(path, options);
  }
}
