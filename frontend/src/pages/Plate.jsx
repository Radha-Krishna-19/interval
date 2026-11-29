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
import { slotsInBreaks, suggestSlot } from '../lib/interval';
import { putOnPlate } from '../lib/plate';
import { clock, useNow } from '../lib/time';
import { clearCache, useLoad } from '../lib/useLoad';
import { Dish } from '../ui/Dish';
import { Icon } from '../ui/Icon';
import { Wheel } from '../ui/Wheel';
import { Button, Empty, FoodMark, Loaded, Roll, Sheet, Stepper, useAction } from '../ui/kit';

const setSlot = (id, start) => {
  const cart = cartStore.get();
  saveCart({ ...cart, slots: { ...cart.slots, [id]: start } });
};

/** The server's price for this cart, asked again whenever the cart changes. */
function useQuote(cart) {
  const [state, setState] = useState({ quote: null, error: null });
  const body = useMemo(() => JSON.stringify(payloadOf(cart)), [cart]);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    const parts = JSON.parse(body).orders;
    if (!parts.length || parts.some((p) => !p.slot_start)) return setState({});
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
  const month = useLoad('/reports/wellbeing');
  const { quote, error: quoteError, refresh } = useQuote(cart);
  const [checkAllergy, setCheckAllergy] = useState(false);
  const ids = canteensOf(cart);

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
      if (e.code === 'SLOT_UNAVAILABLE' || e.code === 'SLOT_FULL')
        saveCart({ ...cartStore.get(), slots: {} }); // choose again from fresh times
      refresh();
      throw e;
    } finally {
      setCheckAllergy(false);
    }
    saveCart(EMPTY);
    clearCache();
    navigator.vibrate?.([15, 40, 30]);
    go(r.orders.length === 1 ? `/orders/${r.orders[0].id}` : '/orders', {
      replace: true,
      viewTransition: true,
      state: { fresh: true },
    });
  });

  if (!ids.length)
    return (
      <Empty art={<Dish name="Full Meals" />} top title="Your plate is empty">
        <p>Add something from the menu and it lands here.</p>
        <Button to="/menu">See the menu</Button>
      </Empty>
    );

  const warnings = quote?.orders.flatMap((o) => o.warnings) ?? [];
  const saved = quote?.saved ?? 0;
  const total = quote?.total ?? totalOf(cart);
  const over = month.data?.budget ? month.data.spent_this_month + total - month.data.budget : 0;
  const problem = error ?? quoteError;
  const badItems = new Set(problem?.details?.map?.((d) => d.item_id));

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
          <span>Pay at the counter</span>
          <Roll value={total} format={rupees} />
        </p>
        {saved > 0 && (
          <p className="tag tag-good saved">
            You save <Roll value={saved} format={rupees} />
          </p>
        )}
        {over > 0 && (
          <p className="small muted">
            This goes {rupees(over)} past the {rupees(month.data.budget)} you set for the month.
          </p>
        )}
        {warnings.map((w) => (
          <p key={w.item_id} className="problem">
            {w.name} contains {w.contains.join(', ')}, which you avoid.
          </p>
        ))}
        {problem && (
          <p className="problem" role="alert">
            {problem.message}
          </p>
        )}
        <Button
          className="wide big"
          busy={busy}
          disabled={busy || !quote}
          onClick={() => (warnings.length ? setCheckAllergy(true) : run())}
        >
          Place order
        </Button>
        <p className="small muted">You can cancel until the kitchen starts cooking.</p>
      </aside>
      <Sheet
        open={checkAllergy}
        onClose={() => setCheckAllergy(false)}
        title="Check before you order"
      >
        <div className="stack">
          <p>
            {warnings.map((w) => `${w.name} contains ${w.contains.join(', ')}`).join('. ')}. You
            told us you avoid that.
          </p>
          <Button className="wide" onClick={() => setCheckAllergy(false)}>
            Go back
          </Button>
          <Button kind="bad" className="wide" busy={busy} onClick={run}>
            Order it anyway
          </Button>
        </div>
      </Sheet>
    </div>
  );
}

function Part({ canteen, cart, badItems }) {
  const { user } = useAuth();
  const now = useNow(30_000);
  const id = canteen.id;
  const lines = linesOf(cart, id);
  const slots = useLoad(`/canteens/${id}/slots`, { every: 30_000 });
  const menu = useLoad(`/canteens/${id}/menu`);
  const chosen = cart.slots[id];
  const list = slots.data?.slots;
  const inside = useMemo(
    () => slotsInBreaks(list ?? [], user.breaks, now),
    [list, user.breaks, now],
  );

  // Choose a time for them: the first free one inside their break. They can turn the wheel.
  useEffect(() => {
    if (!list) return;
    const still = list.find((s) => s.start === chosen);
    if (still?.available) return;
    const next = suggestSlot(list, user.breaks, new Date());
    if (next && next !== chosen) setSlot(id, next);
    else if (!next && chosen && !still) setSlot(id, undefined);
  }, [list, chosen, id, user.breaks]);

  const picked = list?.find((s) => s.start === chosen);
  return (
    <section className="part clay">
      <header className="row spread wrap">
        <h2>{canteen.name}</h2>
        {picked && (
          <span className={`tag ${inside.has(chosen) ? 'tag-accent' : ''}`}>
            <Icon name="clock" size={16} /> {clock(chosen)}
          </span>
        )}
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
      <h3>Pickup time</h3>
      <Loaded load={slots}>
        {(s) =>
          s.orders_paused ? (
            <p className="problem">{canteen.name} has paused new orders for now.</p>
          ) : s.slots.length ? (
            <Wheel
              slots={s.slots}
              value={chosen}
              onChange={(start) => setSlot(id, start)}
              inside={inside}
              capacity={s.capacity}
              label={`Pickup time at ${canteen.name}`}
            />
          ) : (
            <p className="problem">No pickup times left today at {canteen.name}.</p>
          )
        }
      </Loaded>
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
  const swap =
    data.swap && lines.some((l) => l.id === data.swap.instead_of) && find(data.swap.item_id);
  if (!pairs.length && !swap) return null;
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
        {swap && (
          <li className="idea">
            <Dish name={swap.name} category={swap.category} />
            <span className="grow">
              <b>{swap.name} instead?</b>
              <small className="muted">
                In place of {lines.find((l) => l.id === data.swap.instead_of).name}
              </small>
              <span className="row wrap tags">
                {data.swap.why.map((w) => (
                  <span key={w} className="tag tag-good">
                    {w}
                  </span>
                ))}
              </span>
            </span>
            <Button
              kind="soft"
              onClick={() => {
                const old = lines.find((l) => l.id === data.swap.instead_of);
                putOnPlate(swap, Math.min(old.qty, swap.stock_left ?? old.qty), null);
                putOnPlate(old, 0, null);
              }}
            >
              Swap
            </Button>
          </li>
        )}
      </ul>
    </div>
  );
}
