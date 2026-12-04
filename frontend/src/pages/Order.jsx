import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { api } from '../lib/api';
import { useConfig } from '../lib/config';
import { rupees } from '../lib/format';
import { useLive } from '../lib/live';
import { orderAgain } from '../lib/plate';
import { setPrefs, usePrefs } from '../lib/prefs';
import { chime } from '../lib/motion';
import { clock, dateText, minutesUntil, span, useNow } from '../lib/time';
import { clearCache, useLoad } from '../lib/useLoad';
import { Dish } from '../ui/Dish';
import { Icon } from '../ui/Icon';
import { Pay } from '../ui/Pay';
import { Token, Track } from '../ui/Token';
import { Button, Loaded, Problem, Sheet, toast, useAction } from '../ui/kit';

export function Order() {
  const { orderId } = useParams();
  // Live messages are instant; the timer is the safety net when the socket can't connect.
  const load = useLoad(`/orders/${orderId}`, { every: 30_000 });
  useLive((m) => (!m || m.order_id === orderId) && load.reload());
  return <Loaded load={load}>{({ order }) => <Ticket order={order} load={load} />}</Loaded>;
}

function headline(order, now) {
  const min = minutesUntil(order.ready_by, now);
  const why = order.history.at(-1)?.reason;
  switch (order.status) {
    case 'PAYING':
      return 'Pay to send it to the kitchen';
    case 'PLACED':
    case 'PREPARING': {
      const behind = order.running_late_by;
      if (order.late || behind) return `Running about ${span(Math.max(2, behind))} late`;
      if (order.status === 'PREPARING' && min <= 1) return 'Almost ready';
      const what = order.status === 'PLACED' ? 'In the queue' : 'Cooking';
      return `${what}. Ready ${clock(order.ready_low)} to ${clock(order.ready_high)}`;
    }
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
  const { org_name } = useConfig();
  // Fresh from checkout, the payment comes with us; opened later, it is asked for.
  const [payment, setPayment] = useState(state?.pay ?? null);
  const [paying, setPaying] = useState(!!state?.pay);
  useEffect(() => {
    if (order.status !== 'PAYING' || payment) return;
    api(`/payments/${order.payment_id}`).then(
      (r) => setPayment(r.payment),
      () => {},
    );
  }, [order.status, order.payment_id, payment]);
  const paid = (r) => {
    setPaying(false);
    const mine = r.orders.find((o) => o.id === order.id);
    if (mine) load.setData({ order: mine });
    toast(
      r.orders.length > 1
        ? `Paid. ${r.orders.length} orders sent to the kitchens`
        : 'Paid. Sent to the kitchen',
    );
    clearCache();
  };
  const canteen = data?.canteens.find((c) => c.id === order.canteen_id)?.name ?? '';
  const cancel = useAction(async () => {
    try {
      const r = await api(`/orders/${order.id}/cancel`, { method: 'POST', body: {} });
      load.setData(r);
      toast(r.order.refund ? `Cancelled. ${rupees(r.order.total)} refunded` : 'Order cancelled');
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
  const canCancel = order.status === 'PLACED' || order.status === 'PAYING';
  return (
    <div className="order-page stack">
      <h1 className="order-head" aria-live="polite">
        {headline(order, now)}
      </h1>
      <div
        className={`token-wrap ${state?.fresh ? 'printing' : ''}`}
        style={{ viewTransitionName: `token-${order.id.slice(-8)}` }}
      >
        <Token order={order} canteen={canteen} big />
        {order.status === 'COLLECTED' && (
          <span className={`stamp ${slam ? 'slam' : ''}`} aria-hidden="true">
            Eaten
          </span>
        )}
      </div>
      {order.status === 'PAYING' && payment && (
        <PayNow payment={payment} now={now} onPay={() => setPaying(true)} />
      )}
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
          <span>{order.paid ? 'Paid in the app' : 'To pay'}</span>
          <span className="num">{rupees(order.total)}</span>
        </p>
        {order.refund && (
          <p className={`tag ${order.refund.status === 'done' ? 'tag-good' : 'tag-warn'}`}>
            {order.refund.status === 'done'
              ? `${rupees(order.refund.amount)} refunded to how you paid`
              : `Refund of ${rupees(order.refund.amount)} on its way`}
          </p>
        )}
        {order.status === 'EXPIRED' && order.paid && (
          <p className="small muted">
            Not collected within 30 minutes of being ready, so it was not refunded.
          </p>
        )}
        {order.saved > 0 && <p className="tag tag-good">You saved {rupees(order.saved)}</p>}
        {order.note && <p className="muted small">Note: {order.note}</p>}
        <p className="muted small">
          Ordered {dateText(order.created_at)}, {clock(order.created_at)}
        </p>
      </section>
      {order.status === 'COLLECTED' && !order.rated && <Rate order={order} load={load} />}
      {order.rated && <p className="muted center">Thanks for rating this order.</p>}
      <Problem error={cancel.error ?? again.error} />
      {canCancel && (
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
          <p>
            {order.paid
              ? `The kitchen hasn't started, so all ${rupees(order.total)} comes back to you.`
              : 'Nothing was paid, so nothing is charged. The food goes back on sale.'}
          </p>
          <Button kind="bad" className="wide" busy={cancel.busy} onClick={cancel.run}>
            Yes, cancel it
          </Button>
          <Button kind="soft" className="wide" onClick={() => setSure(false)}>
            Keep it
          </Button>
        </div>
      </Sheet>
      <Pay
        payment={order.status === 'PAYING' ? payment : null}
        open={paying}
        org={org_name}
        onPaid={paid}
        onClose={(e) => {
          setPaying(false);
          if (e) toast(e.message, { kind: 'bad' });
          load.reload();
        }}
      />
    </div>
  );
}

function PayNow({ payment, now, onPay }) {
  const left = minutesUntil(payment.pay_by, now);
  return (
    <div className="nudge pay-now">
      <Icon name="clock" />
      <span className="grow">
        <b>Not paid yet.</b>{' '}
        {left > 0 ? `Your food is held for ${span(left)} more.` : 'Your hold is ending.'}
      </span>
      <Button onClick={onPay}>Pay {rupees(payment.amount)}</Button>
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
