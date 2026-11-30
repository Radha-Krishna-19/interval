// Walk along one canteen's counter in 3D. Same menu, rules, cart and checkout as the list:
// this screen only shows them differently, and the list is always one tap away.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { fullness, faceOf } from '../counter/shapes';
import { useAuth } from '../lib/auth';
import { canteensOf, cartStore, linesOf, setQty, saveCart, useCart } from '../lib/cart';
import { placeOrder, setSlot, useQuote } from '../lib/checkout';
import { avoided, profileOf, suits } from '../lib/food';
import { rupees } from '../lib/format';
import { nextBreak, slotsInBreaks, suggestSlot } from '../lib/interval';
import { putOnPlate } from '../lib/plate';
import { can3d } from '../lib/three';
import { clock, local, toMinutes, useNow } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { Button, Empty, FoodMark, Loaded, Roll, Sheet, Stepper, toast, useAction } from '../ui/kit';
import '../styles/counter.css';

export default function Counter() {
  const { canteenId } = useParams();
  const canteens = useLoad('/canteens', { every: 60_000 });
  const menu = useLoad(`/canteens/${canteenId}/menu`, { every: 20_000 });
  if (!can3d()) return <Navigate to={`/menu/${canteenId}`} replace />;
  return (
    <Loaded load={canteens}>
      {({ canteens: all }) => {
        const canteen = all.find((c) => c.id === canteenId);
        if (!canteen) return <Navigate to="/menu" replace />;
        return (
          <Loaded load={menu}>
            {({ items }) =>
              items.length ? (
                // another set of dishes is another counter: build it again
                <Walk
                  key={canteen.id + items.map((i) => i.id).join()}
                  canteen={canteen}
                  items={items}
                  menu={menu}
                />
              ) : (
                <Empty top title="Nothing on this counter yet">
                  <Button to="/menu">See the other canteens</Button>
                </Empty>
              )
            }
          </Loaded>
        );
      }}
    </Loaded>
  );
}

function Walk({ canteen, items, menu }) {
  const { user } = useAuth();
  const cart = useCart();
  const go = useNavigate();
  const now = useNow(30_000);
  const profile = profileOf(user);
  const view = useRef(null);
  const scroller = useRef(null);
  const engine = useRef(null);
  const buttons = useRef(new Map());
  const frozen = useRef(false); // the tray being sent must not empty itself when the cart does
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState('counter'); // counter, window, sending
  const [open, setOpen] = useState(false); // what is on the tray
  const [ask, setAsk] = useState(false); // the allergy question

  const id = canteen.id;
  const lines = linesOf(cart, id);
  const others = canteensOf(cart).filter((c) => c !== id).length;
  const count = lines.reduce((n, l) => n + l.qty, 0);
  const faces = useMemo(
    () => items.map((i) => faceOf(i, avoided(i, profile), suits(i, profile))),
    [items, profile],
  );

  /* ---- the engine: made once, told about changes ---- */
  const latest = useRef({});
  useEffect(() => {
    latest.current = { faces, lines, breaks: user.breaks, onSlot, failed };
  });
  const failed = useCallback(() => {
    toast('3D stopped on this device. Here is the list, your tray is kept.');
    go(`/menu/${id}`, { replace: true });
  }, [go, id]);
  useEffect(() => {
    let gone = false;
    import('../counter/engine')
      .then(({ createCounter }) =>
        gone
          ? null
          : createCounter({
              view: view.current,
              scroller: scroller.current,
              name: canteen.name,
              menu: latest.current.faces,
              clockNow: () => {
                const date = new Date();
                const b = nextBreak(latest.current.breaks ?? [], date);
                const soon = b && b.ahead === 0 && (b.on || b.wait < 60);
                return {
                  minutes: toMinutes(local(date).hm),
                  seconds: date.getSeconds(),
                  arc: soon ? [toMinutes(b.start), toMinutes(b.end)] : null,
                };
              },
              on: {
                lost: () => latest.current.failed(),
                slot: (i) => latest.current.onSlot(i),
                token: () => setTimeout(() => setStep('done'), 2600),
                place: (spots, w, h) => {
                  for (const s of spots) {
                    const b = buttons.current.get(s.id);
                    if (!b) continue;
                    b.style.width = `${w}px`;
                    b.style.height = `${h}px`;
                    b.style.transform = `translate(${s.x - w / 2}px, ${s.y - h / 2}px)`;
                    b.style.pointerEvents = s.on ? 'auto' : 'none';
                  }
                },
              },
            }),
      )
      .then((made) => {
        if (gone) return made?.dispose();
        engine.current = made;
        made.setTray(latest.current.lines);
        setReady(true);
      })
      .catch(() => !gone && latest.current.failed());
    return () => {
      gone = true;
      engine.current?.dispose();
      engine.current = null;
    };
  }, [canteen.name]);
  useEffect(() => engine.current?.setMenu(faces), [faces]);
  useEffect(() => {
    if (!frozen.current) engine.current?.setTray(linesOf(cart, id));
  }, [cart, id]);

  /* ---- pickup times ---- */
  const slots = useLoad(step === 'counter' ? null : `/canteens/${id}/slots`, { every: 20_000 });
  const list = slots.data?.slots;
  const chosen = cart.slots[id];
  const inside = useMemo(
    () => slotsInBreaks(list ?? [], user.breaks, now),
    [list, user.breaks, now],
  );
  useEffect(() => {
    if (!list || frozen.current) return;
    const still = list.find((s) => s.start === chosen);
    const next = still?.available ? chosen : suggestSlot(list, user.breaks, new Date());
    if (next !== chosen) setSlot(id, next ?? undefined);
    engine.current?.setSlots(
      list.map((s) => ({
        label: clock(s.start),
        available: s.available,
        mine: inside.has(s.start),
      })),
      list.findIndex((s) => s.start === next),
    );
  }, [list, chosen, inside, id, user.breaks, ready]);
  function onSlot(i) {
    const s = list?.[i];
    if (s?.available && s.start !== chosen && !frozen.current) setSlot(id, s.start);
  }
  const turn = (n) => {
    const at = list.findIndex((s) => s.start === chosen);
    for (let i = at + n; i >= 0 && i < list.length; i += n)
      if (list[i].available) return setSlot(id, list[i].start);
  };

  /* ---- the order ---- */
  const { quote, error: quoteError, refresh } = useQuote(cart);
  const warnings = quote?.orders.flatMap((o) => o.warnings) ?? [];
  const order = useAction(async () => {
    setAsk(false);
    frozen.current = true;
    let made;
    try {
      made = await placeOrder(quote.total);
    } catch (e) {
      frozen.current = false;
      refresh();
      menu.reload();
      slots.reload();
      throw e;
    }
    const mine = made.find((o) => o.canteen_id === id) ?? made[0];
    setStep('sending');
    engine.current?.send({
      number: mine.token,
      place: canteen.name,
      status: clock(mine.slot_start),
      code: null, // the server gives the code only when the food is ready
    });
    done.current = made.length === 1 ? `/orders/${mine.id}` : '/orders';
  });
  const done = useRef(null);
  useEffect(() => {
    if (step === 'done')
      go(done.current, { replace: true, viewTransition: true, state: { fresh: true } });
  }, [step, go]);

  const problem = order.error ?? quoteError;
  const picked = list?.find((s) => s.start === chosen);
  return (
    <div className="walk" data-step={step}>
      <h1 className="sr">{canteen.name}, the counter</h1>
      <div className="walk-scroll" ref={scroller} tabIndex={-1}>
        <div className="walk-view" ref={view}>
          <div className="walk-keys" hidden={step !== 'counter'}>
            {items.map((item, i) => {
              const f = faces[i];
              const left = fullness(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  ref={(el) =>
                    el ? buttons.current.set(item.id, el) : buttons.current.delete(item.id)
                  }
                  disabled={f.state !== 'ok'}
                  aria-label={
                    f.state === 'ok'
                      ? `Add ${item.name}, ${rupees(item.price)}${left < 0.2 ? ', nearly gone' : ''}`
                      : `${item.name}: ${f.note}`
                  }
                  onClick={(e) => {
                    if (e.detail !== 0 && engine.current?.wasDrag) return;
                    putOnPlate(item, '+1', null);
                  }}
                  onFocus={(e) =>
                    e.currentTarget.matches(':focus-visible') && engine.current?.scrollTo(item.id)
                  }
                />
              );
            })}
          </div>
        </div>
        <div style={{ height: `${items.length * 46}vh` }} />
      </div>
      {!ready && <p className="walk-wait">Lifting the lids</p>}

      <nav className="walk-top" aria-label="This screen">
        <Link
          to={`/menu/${id}`}
          className="plaque"
          aria-label="See this menu as a list"
          viewTransition
        >
          List
        </Link>
      </nav>

      {step === 'counter' && (
        <section className="walk-bar" aria-label="Your tray">
          <output className="walk-sum">
            <Roll value={lines.reduce((n, l) => n + l.price * l.qty, 0)} format={rupees} />
          </output>
          <button type="button" className="plaque" disabled={!count} onClick={() => setOpen(true)}>
            On the tray: {count}
          </button>
          <button
            type="button"
            className="plaque red"
            disabled={!count || !ready}
            onClick={() => {
              setStep('window');
              engine.current?.toWindow();
            }}
          >
            To the token window
          </button>
        </section>
      )}

      {step === 'window' && (
        <section className="walk-bar" aria-label="Pickup time and order">
          {slots.data && !list.length && <p>No pickup times left today.</p>}
          {slots.data?.orders_paused && <p>{canteen.name} has paused new orders for now.</p>}
          {list?.length > 0 && (
            <div className="walk-time">
              <button type="button" className="plaque" onClick={() => turn(-1)}>
                Earlier
              </button>
              <output aria-live="polite">
                {picked ? clock(picked.start) : 'Choose a time'}
                {inside.has(chosen) && <small>in your break</small>}
              </output>
              <button type="button" className="plaque" onClick={() => turn(1)}>
                Later
              </button>
            </div>
          )}
          {quote && (
            <p>
              Pay {rupees(quote.total)} at the counter
              {quote.saved > 0 && `, you save ${rupees(quote.saved)}`}
              {others > 0 && `. Includes food from ${others} other canteen${others > 1 ? 's' : ''}`}
            </p>
          )}
          {problem && (
            <p className="walk-problem" role="alert">
              {problem.message}
            </p>
          )}
          <div className="walk-time">
            <button
              type="button"
              className="plaque"
              disabled={order.busy}
              onClick={() => {
                setStep('counter');
                engine.current?.toCounter();
              }}
            >
              Back
            </button>
            <button
              type="button"
              className="plaque red"
              disabled={!quote || order.busy}
              onClick={() => (warnings.length ? setAsk(true) : order.run())}
            >
              {order.busy ? 'Ordering' : 'Send the tray'}
            </button>
          </div>
        </section>
      )}
      <p className="sr" role="status">
        {step === 'sending' ? 'Order placed. Opening your token.' : ''}
      </p>

      <Sheet open={open && count > 0} onClose={() => setOpen(false)} title="On your tray">
        <ul className="lines">
          {lines.map((l) => (
            <li key={l.id}>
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
                onChange={(n) => {
                  const item = items.find((i) => i.id === l.id) ?? l;
                  const r = setQty(cartStore.get(), item, n);
                  if (r.refused) toast(r.refused, { kind: 'bad' });
                  else saveCart(r.cart);
                }}
              />
            </li>
          ))}
        </ul>
      </Sheet>
      <Sheet open={ask} onClose={() => setAsk(false)} title="Check before you order">
        <div className="stack">
          <p>
            {warnings.map((w) => `${w.name} contains ${w.contains.join(', ')}`).join('. ')}. You
            told us you avoid that.
          </p>
          <Button className="wide" onClick={() => setAsk(false)}>
            Go back
          </Button>
          <Button kind="bad" className="wide" busy={order.busy} onClick={order.run}>
            Order it anyway
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
