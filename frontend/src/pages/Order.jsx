import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { api } from '../lib/api';
import { rupees } from '../lib/format';
import { useLive } from '../lib/live';
import { orderAgain } from '../lib/plate';
import { setPrefs, usePrefs } from '../lib/prefs';
import { chime } from '../lib/motion';
import { clock, dateText, minutesUntil, span, useNow } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { Dish } from '../ui/Dish';
import { Icon } from '../ui/Icon';
import { Coin } from '../ui/Coin';
import { Track } from '../ui/Token';
import { Button, Loaded, Problem, Sheet, toast, useAction } from '../ui/kit';

export function Order() {
  const { orderId } = useParams();
  // Live messages are instant; the timer is the safety net when the socket can't connect.
  const load = useLoad(`/orders/${orderId}`, { every: 30_000 });
  useLive((m) => (!m || m.order_id === orderId) && load.reload());
  return <Loaded load={load}>{({ order }) => <Ticket order={order} load={load} />}</Loaded>;
}

function headline(order, now) {
  const min = minutesUntil(order.slot_start, now);
  const why = order.history.at(-1)?.reason;
  switch (order.status) {
    case 'PLACED':
      return min > 0 ? `Collect at ${clock(order.slot_start)}, in ${span(min)}` : 'Starting soon';
    case 'PREPARING':
      return min > 0 ? `On the stove. Ready around ${clock(order.slot_start)}` : 'Almost there';
    case 'READY':
      return 'Come and get it';
    case 'COLLECTED':
      return 'Enjoy your meal';
    case 'EXPIRED':
      return 'This order was not collected in time';
    default:
      return why ? `Cancelled: ${why}` : 'You cancelled this order';
  }
}

function Ticket({ order, load }) {
  const now = useNow();
  const go = useNavigate();
  const { state } = useLocation();
  const { data } = useLoad('/canteens');
  const { sound } = usePrefs();
  const [sure, setSure] = useState(false);
  const canteen = data?.canteens.find((c) => c.id === order.canteen_id)?.name ?? '';
  const cancel = useAction(async () => {
    try {
      load.setData(await api(`/orders/${order.id}/cancel`, { method: 'POST', body: {} }));
      toast('Order cancelled');
    } finally {
      setSure(false);
      load.reload();
    }
  });
  const again = useAction(async () => {
    if (await orderAgain(order)) go('/plate', { viewTransition: true });
  });

  // The stamp only slams when you SEE it happen, not every time you reopen the page.
  const first = useRef(order.status);
  const slam = order.status === 'COLLECTED' && first.current !== 'COLLECTED';
  useEffect(() => {
    if (slam) navigator.vibrate?.(40);
  }, [slam]);

  const waiting = order.status === 'PLACED' || order.status === 'PREPARING';
  return (
    <div className="order-page stack">
      <h1 className="order-head" aria-live="polite">
        {headline(order, now)}
      </h1>
      <div
        className={`token-wrap ${state?.fresh ? 'printing' : ''}`}
        style={{ viewTransitionName: `token-${order.id.slice(-8)}` }}
      >
        <Coin order={order} canteen={canteen} big />
        {order.status === 'COLLECTED' && (
          <span className={`stamp ${slam ? 'slam' : ''}`} aria-hidden="true">
            Eaten
          </span>
        )}
      </div>
      <Track order={order} />
      {waiting && <Nudge sound={sound} />}
      <section className="clay pad stack">
        <ul className="lines">
          {order.items.map((l) => (
            <li key={l.item_id}>
              <Dish name={l.name} />
              <span className="grow">
                <b>{l.name}</b>
                <span className="muted small num">
                  {rupees(l.price)} × {l.qty}
                </span>
              </span>
              <span className="num">{rupees(l.price * l.qty)}</span>
            </li>
          ))}
        </ul>
        {order.combos.map((c) => (
          <p key={c.name} className="row spread good">
            <span>{c.name}</span>
            <span className="num">−{rupees(c.saving)}</span>
          </p>
        ))}
        <p className="row spread bill-total">
          <span>{order.paid ? 'Paid' : 'Pay at the counter'}</span>
          <span className="num">{rupees(order.total)}</span>
        </p>
        {order.saved > 0 && <p className="tag tag-good">You saved {rupees(order.saved)}</p>}
        {order.note && <p className="muted small">Note: {order.note}</p>}
        <p className="muted small">
          Ordered {dateText(order.created_at)}, {clock(order.created_at)}
        </p>
      </section>
      {order.status === 'COLLECTED' && !order.rated && <Rate order={order} load={load} />}
      {order.rated && <p className="muted center">Thanks for rating this order.</p>}
      <Problem error={cancel.error ?? again.error} />
      {order.status === 'PLACED' && (
        <Button kind="plain" onClick={() => setSure(true)}>
          Cancel order
        </Button>
      )}
      {!waiting && order.status !== 'READY' && (
        <Button kind="soft" icon="undo" busy={again.busy} onClick={again.run}>
          Order this again
        </Button>
      )}
      <Sheet open={sure} onClose={() => setSure(false)} title="Cancel this order?">
        <div className="stack">
          <p>Your pickup time and food go back to others. Nothing was charged.</p>
          <Button kind="bad" className="wide" busy={cancel.busy} onClick={cancel.run}>
            Yes, cancel it
          </Button>
          <Button kind="soft" className="wide" onClick={() => setSure(false)}>
            Keep it
          </Button>
        </div>
      </Sheet>
    </div>
  );
}

/** Asks for sound and notifications only here, where the reason is obvious. */
function Nudge({ sound }) {
  const can = 'Notification' in window && Notification.permission === 'default';
  if (sound && !can) return null;
  return (
    <div className="nudge">
      <Icon name="bell" />
      <span className="grow">Want to hear when it's ready?</span>
      <Button
        kind="soft"
        onClick={async () => {
          setPrefs({ sound: true });
          chime();
          if (can) await Notification.requestPermission();
          toast("We'll let you know");
        }}
      >
        Turn on
      </Button>
    </div>
  );
}

function Rate({ order, load }) {
  const [stars, setStars] = useState({});
  const { run, busy, error } = useAction(async () => {
    const ratings = Object.entries(stars).map(([item_id, n]) => ({ item_id, stars: n }));
    load.setData(await api(`/orders/${order.id}/rate`, { method: 'POST', body: { ratings } }));
  });
  return (
    <section className="clay pad stack">
      <h2>How was it?</h2>
      {order.items.map((l) => (
        <fieldset key={l.item_id} className="rate">
          <legend>{l.name}</legend>
          <div className="rate-stars">
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className={n <= (stars[l.item_id] ?? 0) ? 'on' : ''}>
                <input
                  type="radio"
                  className="sr"
                  name={l.item_id}
                  checked={stars[l.item_id] === n}
                  onChange={() => setStars({ ...stars, [l.item_id]: n })}
                />
                <span className="sr">{n} stars</span>
                <Icon name="star" size={30} fill={n <= (stars[l.item_id] ?? 0)} />
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <Problem error={error} />
      <Button busy={busy} disabled={busy || !Object.keys(stars).length} onClick={run}>
        Send rating
      </Button>
    </section>
  );
}
