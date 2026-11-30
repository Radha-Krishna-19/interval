import { Link, useLocation } from 'react-router';
import { countOf, totalOf, useCart } from '../lib/cart';
import { isActive, plural, rupees } from '../lib/format';
import { useLive } from '../lib/live';
import { chime } from '../lib/motion';
import { prefs } from '../lib/prefs';
import { useLoad } from '../lib/useLoad';
import { Brand, Tab } from './Brand';
import { Icon } from './Icon';
import { Roll, toast } from './kit';

export function StudentShell({ children }) {
  const cart = useCart();
  const { pathname } = useLocation();
  const { data, reload } = useLoad('/orders/mine');
  const count = countOf(cart);

  useReadyNews(reload);

  return (
    <div className="student">
      <header className="top">
        <Brand to="/menu" />
      </header>
      <main id="main">{children}</main>
      <nav className="tabs" aria-label="Main">
        <Tab to="/menu" icon="menu">
          Menu
        </Tab>
        <Tab to="/orders" icon="ticket" badge={data?.orders.filter(isActive).length}>
          Orders
        </Tab>
        <Tab to="/me" icon="user">
          You
        </Tab>
      </nav>
      {pathname.startsWith('/menu') && (
        <aside aria-label="Your plate">
          <Link
            to="/plate"
            viewTransition
            className={`platebar ${count ? 'has' : ''}`}
            tabIndex={count ? 0 : -1}
            aria-hidden={!count}
          >
            <span className="platebar-plate" data-plate>
              <svg viewBox="0 0 48 48" aria-hidden="true">
                <circle cx="24" cy="24" r="22" fill="#c3ccc6" />
                <circle cx="24" cy="24" r="20" fill="#eef2ef" />
                <circle cx="24" cy="24" r="14" fill="#d6ded9" />
              </svg>
              <b>
                <Roll value={count} />
              </b>
            </span>
            <span>
              {plural(count, 'dish')}
              <small>
                <Roll value={totalOf(cart)} format={rupees} />
              </small>
            </span>
            <span className="go">
              Pick a time <Icon name="next" size={20} />
            </span>
          </Link>
        </aside>
      )}
    </div>
  );
}

/** Food can become ready while ANY screen is open, so the shells listen, not one page. */
function useReadyNews(reload) {
  const { pathname } = useLocation();
  useLive((m) => {
    reload?.();
    if (m?.status !== 'READY') return;
    if (prefs.get().sound) chime();
    navigator.vibrate?.([80, 60, 160]);
    if (document.visibilityState === 'hidden') notify();
    else if (!pathname.endsWith(m.order_id)) toast('Your food is ready');
  });
}

/** A screen that fills the window (the 3D counter): no header, no tabs. */
export function BareShell({ children }) {
  useReadyNews();
  return <main id="main">{children}</main>;
}

function notify() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    new Notification('Your food is ready', {
      body: 'Open Interval for your pickup code.',
      icon: '/icon.svg',
      tag: 'ready',
    });
  } catch {
    /* some phones only allow this from a service worker */
  }
}
