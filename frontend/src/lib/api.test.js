import { vi } from 'vitest';
import { api, whenSignedOut } from './api';

const reply = (status, body) => ({ status, ok: status < 400, json: async () => body });
const no = reply(401, { error: { code: 'UNAUTHENTICATED', message: 'Please sign in' } });

function server(answer) {
  const calls = [];
  vi.stubGlobal('fetch', async (url) => {
    calls.push(url);
    return answer(url, calls);
  });
  return calls;
}

test('an expired login is renewed once and the request repeated', async () => {
  let fresh = false;
  const calls = server((url) => {
    if (url.endsWith('/auth/refresh')) {
      fresh = true;
      return reply(204);
    }
    return fresh ? reply(200, { ok: 1 }) : no;
  });
  const all = await Promise.all([api('/a'), api('/b'), api('/c')]);
  expect(all).toEqual([{ ok: 1 }, { ok: 1 }, { ok: 1 }]);
  expect(calls.filter((u) => u.endsWith('/auth/refresh'))).toHaveLength(1); // shared
});

test('a refused renewal means signed out', async () => {
  const out = vi.fn();
  whenSignedOut(out);
  server(() => no);
  await expect(api('/a')).rejects.toMatchObject({ status: 401 });
  expect(out).toHaveBeenCalledOnce();
});

test('a dropped connection during renewal must NOT sign anyone out', async () => {
  const out = vi.fn();
  whenSignedOut(out);
  server((url) => {
    if (url.endsWith('/auth/refresh')) throw new TypeError('network');
    return no;
  });
  await expect(api('/a')).rejects.toMatchObject({ code: 'OFFLINE' });
  expect(out).not.toHaveBeenCalled();
});

test('a wrong password is not an expired login', async () => {
  const calls = server(() => no);
  await expect(api('/auth/login', { method: 'POST', body: {} })).rejects.toMatchObject({
    status: 401,
  });
  expect(calls).toHaveLength(1);
});

test('a broken reply still gives a readable message', async () => {
  server(() => ({ status: 502, ok: false, json: async () => JSON.parse('<html>') }));
  await expect(api('/a')).rejects.toMatchObject({
    status: 502,
    message: expect.stringMatching('try again'),
  });
});

test('two tabs renewing together: the second one just carries on', async () => {
  const out = vi.fn();
  whenSignedOut(out);
  let asked = 0;
  server((url) => {
    if (url.endsWith('/auth/refresh'))
      return reply(409, { error: { code: 'REFRESH_RACE', message: 'Already refreshed' } });
    return ++asked === 1 ? no : reply(200, { ok: 1 });
  });
  expect(await api('/a')).toEqual({ ok: 1 });
  expect(out).not.toHaveBeenCalled();
});
