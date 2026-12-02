import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  EMPTY,
  canteensOf,
  cartStore,
  linesOf,
  payloadOf,
  saveCart,
  totalOf,
  useCart,
  withKey,
} from '../lib/cart';
import { rupees } from '../lib/format';
import { putOnPlate } from '../lib/plate';
import { clock, span } from '../lib/time';
import { clearCache, useLoad } from '../lib/useLoad';
import { Dish } from '../ui/Dish';
import { Icon } from '../ui/Icon';
import { Button, Empty, FoodMark, Loaded, Roll, Stepper, useAction } from '../ui/kit';

/** The server's price for this cart, asked again whenever the cart changes. */
function useQuote(cart) {
  const [state, setState] = useState({ quote: null, error: null });
  const body = useMemo(() => JSON.stringify(payloadOf(cart)), [cart]);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    const parts = JSON.parse(body).orders;
    if (!parts.length) return setState({});
    const stop = new AbortController();
    const wait = setTimeout(() => {
      api('/orders/quote', { method: 'POST', body: { orders: parts }, signal: stop.signal })
        .then((quote) => setState({ quote, error: null }))
        .catch((error) => error.name !== 'AbortError' && setState({ quote: null, error }));
    }, 250);
    return () => {
      clearTimeout(wait);
      stop.abort(); // an answer about an older cart must not win
    };
  }, [body, again]);
  return { ...state, refresh: () => setAgain((n) => n + 1) };
}

export function Plate() {
  const cart = useCart();
  const go = useNavigate();
  const canteens = useLoad('/canteens');
  const { user } = useAuth();
  const spent = useLoad('/reports/spending');
  const { quote, error: quoteError, refresh } = useQuote(cart);
  const ids = canteensOf(cart);
  const budget = user.profile?.monthly_budget;

  const { run, busy, error } = useAction(async () => {
    const ready = withKey(cartStore.get());
    saveCart(ready); // the key is kept BEFORE sending, so a retry after a crash can't order twice
    let r;
    try {
      r = await api('/orders/checkout', {
        method: 'POST',
        body: { ...payloadOf(ready), expected_total: quote.total },
        headers: { 'idempotency-key': ready.attempt.key },
      });
    } catch (e) {
      refresh();
      throw e;
    }
    // The food is now held for us; paying happens on the ticket, which also handles
    // "I closed the payment page" without losing anything.
    saveCart(EMPTY);
    clearCache();
    navigator.vibrate?.([15, 40, 30]);
    go(`/orders/${r.orders[0].id}`, {
      replace: true,
      viewTransition: true,
      state: { fresh: true, pay: r.payment },
    });
  });

  if (!ids.length)
    return (
      <Empty art={<Dish name="Full Meals" />} top title="Your plate is empty">
        <p>Add something from the menu and it lands here.</p>
        <Button to="/menu">See the menu</Button>
      </Empty>
    );

  const saved = quote?.saved ?? 0;
  const total = quote?.total ?? totalOf(cart);
  const over = budget && spent.data ? spent.data.month + total - budget : 0;
  const problem = error ?? quoteError;
  const badItems = new Set(problem?.details?.map?.((d) => d.item_id));
  const busyKitchens = new Map(
    problem?.code === 'KITCHEN_BUSY' ? problem.details.map((d) => [d.canteen_id, d]) : [],
  );

  return (
    <div className="plate-page">
      <div className="stack">
        <h1>Your plate</h1>
        <Loaded load={canteens}>
          {({ canteens: all }) =>
            ids.map((id) => (
              <Part
                key={id}
                canteen={all.find((c) => c.id === id) ?? { id, name: id }}
                cart={cart}
                badItems={badItems}
                quote={quote?.orders.find((o) => o.canteen_id === id)}
                busy={busyKitchens.get(id)}
              />
            ))
          }
        </Loaded>
      </div>
      <aside className="bill clay">
        <h2>Total</h2>
        {quote?.orders.flatMap((o) =>
          o.combos.map((c) => (
            <p key={o.canteen_id + c.name} className="row spread good">
              <span>
                {c.name}
                {c.times > 1 && ` × ${c.times}`}
              </span>
              <span className="num">−{rupees(c.saving)}</span>
            </p>
          )),
        )}
        <p className="row spread bill-total">
          <span>To pay</span>
          <Roll value={total} format={rupees} />
        </p>
        {saved > 0 && (
          <p className="tag tag-good saved">
            You save <Roll value={saved} format={rupees} />
          </p>
        )}
        {over > 0 && (
          <p className="small muted">
            This goes {rupees(over)} past the {rupees(budget)} you set for the month.
          </p>
        )}
        {problem && (
          <p className="problem" role="alert">
            {problem.message}
          </p>
        )}
        <Button className="wide big" busy={busy} disabled={busy || !quote} onClick={run}>
          {quote ? `Pay ${rupees(total)}` : 'Checking prices'}
        </Button>
        {quote && <p className="small muted refund-rule">{quote.refund_rule}</p>}
      </aside>
    </div>
  );
}

function Part({ canteen, cart, badItems, quote, busy }) {
  const id = canteen.id;
  const lines = linesOf(cart, id);
  const menu = useLoad(`/canteens/${id}/menu`);
  return (
    <section className="part clay">
      <header className="row spread wrap">
        <h2>{canteen.name}</h2>
        <ReadyIn quote={quote} busy={busy} />
      </header>
      <ul className="lines">
        {lines.map((l) => (
          <li key={l.id} className={badItems.has(l.id) ? 'line-bad' : ''}>
            <Dish name={l.name} category={l.category} />
            <span className="grow">
              <span className="row">
                <FoodMark type={l.food_type} />
                <b>{l.name}</b>
              </span>
              <span className="num muted">{rupees(l.price * l.qty)}</span>
            </span>
            <Stepper
              name={l.name}
              value={l.qty}
              onChange={(n) =>
                putOnPlate(menu.data?.items.find((i) => i.id === l.id) ?? l, n, null)
              }
            />
          </li>
        ))}
      </ul>
      <Ideas canteenId={id} lines={lines} menu={menu.data?.items} />
      {canteen.orders_paused && (
        <p className="problem">{canteen.name} has paused new orders for now.</p>
      )}
      <label className="note">
        <span className="small muted">Note for the kitchen (optional)</span>
        <input
          maxLength={140}
          placeholder="Less spicy, please"
          value={cart.notes[id] ?? ''}
          onChange={(e) => saveCart({ ...cart, notes: { ...cart.notes, [id]: e.target.value } })}
        />
      </label>
    </section>
  );
}

/** The honest wait: from the real queue, not a time you booked. */
function ReadyIn({ quote, busy }) {
  if (busy)
    return (
      <span className="tag tag-warn">
        <Icon name="clock" size={16} /> Kitchen full, about {span(busy.wait_minutes)} wait
      </span>
    );
  if (!quote) return null;
  const at = (m) => clock(new Date(Date.now() + m * 60_000));
  return (
    <span className="tag" title={`${quote.ahead} orders ahead of you`}>
      <Icon name="clock" size={16} /> Ready in {quote.ready_low_in}–{quote.ready_high_in} min
      <span className="muted">
        · {at(quote.ready_low_in)}–{at(quote.ready_high_in)}
      </span>
    </span>
  );
}

/** "People also order…", only when it suits them, and never added for them. */
function Ideas({ canteenId, lines, menu }) {
  const [data, setData] = useState(null);
  const [closed, setClosed] = useState(false);
  const key = lines
    .map((l) => l.id)
    .sort()
    .join(',');
  useEffect(() => {
    if (!key) return;
    let old = false;
    const wait = setTimeout(() => {
      api('/suggest/plate', {
        method: 'POST',
        body: { canteen_id: canteenId, item_ids: key.split(',') },
      })
        .then((d) => !old && setData(d))
        .catch(() => {}); // an idea that didn't load is no problem
    }, 300);
    return () => {
      old = true;
      clearTimeout(wait);
    };
  }, [canteenId, key]);

  const find = (id) => menu?.find((i) => i.id === id);
  if (closed || !data || !menu) return null;
  const pairs = data.pairs.filter((p) => find(p.item_id) && !lines.some((l) => l.id === p.item_id));
  if (!pairs.length) return null;
  return (
    <div className="ideas">
      <header className="row spread">
        <h3>Worth a thought</h3>
        <button
          type="button"
          className="round"
          aria-label="Hide ideas"
          onClick={() => setClosed(true)}
        >
          <Icon name="close" size={18} />
        </button>
      </header>
      <ul className="stack">
        {pairs.map((p) => {
          const item = find(p.item_id);
          return (
            <li key={p.item_id} className="idea">
              <Dish name={item.name} category={item.category} />
              <span className="grow">
                <b>
                  {item.name} <span className="num">{rupees(item.price)}</span>
                </b>
                <small className="muted">{p.why}</small>
                {p.benefits.length > 0 && (
                  <span className="row wrap tags">
                    {p.benefits.map((b) => (
                      <span key={b} className="tag tag-good">
                        {b}
                      </span>
                    ))}
                  </span>
                )}
              </span>
              <button
                type="button"
                className="add"
                aria-label={`Add ${item.name}`}
                onClick={(e) => putOnPlate(item, 1, e.currentTarget)}
              >
                <Icon name="plus" size={20} />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
