import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../lib/api';
import { STATUS, isActive, rupees } from '../lib/format';
import { useLive } from '../lib/live';
import { orderAgain } from '../lib/plate';
import { dateText, minutesUntil, span, useNow } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { Dish } from '../ui/Dish';
import { Token } from '../ui/Token';
import { Button, Empty, Loaded, useAction } from '../ui/kit';

const PAGE = 20;

export function Orders() {
  const load = useLoad('/orders/mine', { every: 60_000 });
  useLive(() => load.reload());
  return (
    <div className="stack">
      <h1>Orders</h1>
      <Loaded load={load}>{({ orders }) => <List orders={orders} />}</Loaded>
    </div>
  );
}

function List({ orders }) {
  const now = useNow();
  const { data } = useLoad('/canteens');
  const name = (id) => data?.canteens.find((c) => c.id === id)?.name ?? '';
  const [older, setOlder] = useState([]);
  const [end, setEnd] = useState(orders.length < PAGE);
  const more = useAction(async () => {
    const r = await api(`/orders/mine?skip=${orders.length + older.length}`);
    const seen = new Set([...orders, ...older].map((o) => o.id));
    setOlder([...older, ...r.orders.filter((o) => !seen.has(o.id))]);
    setEnd(r.orders.length < PAGE);
  });
  const active = orders.filter(isActive);
  const past = [...orders.filter((o) => !isActive(o)), ...older];

  if (!orders.length)
    return (
      <Empty art={<Dish name="Masala Dosa" />} title="No orders yet">
        <p>Your tickets will be here, with the pickup code when food is ready.</p>
        <Button to="/menu">See the menu</Button>
      </Empty>
    );
  return (
    <>
      <div className="tokens">
        {active.map((o) => (
          <Link
            key={o.id}
            to={`/orders/${o.id}`}
            viewTransition
            className="token-link"
            style={{ viewTransitionName: `token-${o.id.slice(-8)}` }}
          >
            <Token
              order={o}
              canteen={name(o.canteen_id)}
              flip={false}
              label={
                o.status === 'READY'
                  ? 'Ready. Tap for your code'
                  : o.status === 'PAYING'
                    ? 'Not paid yet. Tap to pay'
                    : o.late
                      ? `${STATUS[o.status]}, running late`
                      : minutesUntil(o.ready_by, now) > 0
                        ? `${STATUS[o.status]}, about ${span(minutesUntil(o.ready_by, now))}`
                        : STATUS[o.status]
              }
            />
          </Link>
        ))}
      </div>
      {past.length > 0 && (
        <section className="stack">
          <h2>Earlier</h2>
          <ul className="past">
            {past.map((o) => (
              <Past key={o.id} order={o} canteen={name(o.canteen_id)} />
            ))}
          </ul>
          {!end && (
            <Button kind="soft" busy={more.busy} onClick={more.run}>
              Show more
            </Button>
          )}
        </section>
      )}
    </>
  );
}

function Past({ order, canteen }) {
  const go = useNavigate();
  const again = useAction(async () => {
    if (await orderAgain(order)) go('/plate', { viewTransition: true });
  });
  return (
    <li className="clay">
      <Link to={`/orders/${order.id}`} viewTransition className="past-open">
        <span className="past-art">
          {order.items.slice(0, 3).map((l) => (
            <Dish key={l.item_id} name={l.name} />
          ))}
        </span>
        <span className="grow">
          <b>{order.items.map((l) => l.name).join(', ')}</b>
          <small className="muted">
            {canteen}, {dateText(order.created_at)}, {rupees(order.total)}
            {order.status !== 'COLLECTED' && `, ${STATUS[order.status].toLowerCase()}`}
          </small>
        </span>
      </Link>
      <Button kind="soft" busy={again.busy} onClick={again.run}>
        Again
      </Button>
    </li>
  );
}
