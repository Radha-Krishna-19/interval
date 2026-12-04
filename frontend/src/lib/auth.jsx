import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, whenSignedOut } from './api';
import { openCart } from './cart';
import { clearCache } from './useLoad';
import { disk } from './store';
import { disconnect } from './live';

// The login itself lives in httpOnly cookies that this code can't read. All we keep is
// WHO is signed in, for showing the right screens. The server checks every request again.
const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export const homeOf = (user) =>
  ({ customer: '/menu', crew: '/kitchen', manager: '/kitchen', admin: '/manage/sales' })[
    user.role
  ] ?? '/';

export function AuthProvider({ children }) {
  // undefined = not known yet, null = signed out
  const [user, setUser] = useState(undefined);

  const enter = useCallback((next) => {
    openCart(next.role === 'customer' ? next.id : null);
    disk.write('iv_session', 1);
    setUser(next);
    return next;
  }, []);

  const leave = useCallback(() => {
    disconnect();
    clearCache(); // nothing of this person stays in memory for the next one
    openCart(null);
    disk.write('iv_session', null);
    setUser(null);
  }, []);

  useEffect(() => {
    whenSignedOut(leave);
    // A first-time visitor has no session, so don't ask for one.
    if (!disk.read('iv_session', null)) return leave();
    let gone = false;
    const ask = () =>
      api('/auth/me')
        .then((r) => !gone && enter(r.user))
        .catch((e) => {
          if (gone) return;
          if (e.status === 401 || e.status === 403) leave();
          else setTimeout(() => !gone && ask(), 3000); // offline: keep trying
        });
    ask();
    return () => (gone = true);
  }, [enter, leave]);

  const value = useMemo(
    () => ({
      user,
      setUser,
      enter,
      leave,
      // Right password but two-step sign-in is on: no session yet, the code comes next.
      async login(email, password) {
        const r = await api('/auth/login', { method: 'POST', body: { email, password } });
        return r.mfa_required ? { ticket: r.ticket } : enter(r.user);
      },
      async verifyMfa(ticket, code) {
        return enter(
          (await api('/auth/mfa/verify', { method: 'POST', body: { ticket, code } })).user,
        );
      },
      async refreshMe() {
        return setUser((await api('/auth/me')).user);
      },
      async logout(everywhere = false) {
        await api(everywhere ? '/auth/logout-all' : '/auth/logout', { method: 'POST' });
        leave();
      },
    }),
    [user, enter, leave],
  );
  return <AuthContext value={value}>{children}</AuthContext>;
}
