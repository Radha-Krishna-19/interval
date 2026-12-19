import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { STATUS, plural, rupees } from '../lib/format';
import { useLive } from '../lib/live';
import { chime } from '../lib/motion';
import { prefs } from '../lib/prefs';
import { CanteenPicker, useStaffCanteen } from '../lib/staff';
import { clock, minutesUntil, span, useNow } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { Icon } from '../ui/Icon';
import { Button, Field, Loaded, Problem, Sheet, Switch, toast, useAction } from '../ui/kit';

const LANES = [
  ['PLACED', 'New', 'PREPARING', 'Start cooking'],
  ['PREPARING', 'Cooking', 'READY', 'Mark ready'],
  ['READY', 'Ready', null, 'Hand over'],
];

export default function Kitchen() {
  const staff = useStaffCanteen();
  const load = useLoad(staff.id && `/orders/board/${staff.id}`, { every: 20_000 });
  const queue = useLoad(staff.id && `/canteens/${staff.id}/kitchen`, { every: 20_000 });
  const [lane, setLane] = useState('PLACED'); // only matters on a phone: one lane at a time
  const [code, setCode] = useState(null);
  const [drop, setDrop] = useState(null);
  const [prep, setPrep] = useState(false);
  const known = useRef(null);

  useLive((m) => {
    if (m && m.canteen_id !== staff.id) return;
    load.reload();
    queue.reload();
  });
  useAwake();

  // Ring for orders that weren't on the board a moment ago.
  const orders = load.data?.orders;
  const board = staff.id;
  useEffect(() => {
    if (!orders) return;
    const ids = new Set(orders.map((o) => o.id));
    const fresh =
      known.current?.board === board && orders.some((o) => !known.current.ids.has(o.id));
    known.current = { board, ids };
    if (fresh && prefs.get().sound) chime([659, 880]);
  }, [orders, board]);

  const act = async (order, path, body) => {
    try {
      const r = await api(`/orders/${order.id}/${path}`, { method: 'POST', body });
      load.setData({
        orders: load.data.orders
          .map((o) => (o.id === order.id ? r.order : o))
          .filter((o) => STATUS[o.status] && ['PLACED', 'PREPARING', 'READY'].includes(o.status)),
      });
      return r.order;
    } catch (e) {
      load.reload();
      throw e;
    }
  };
  const move = async (order, to) => {
    try {
      await act(order, 'advance', { to });
      toast(`Token ${order.token}: ${to === 'READY' ? 'ready' : 'cooking'}`, {
        ms: 9000, // the server allows 10 seconds
        action: {
          label: 'Undo',
          run: () => act(order, 'undo').catch((e) => toast(e.message, { kind: 'bad' })),
        },
      });
    } catch (e) {
      toast(e.message, { kind: 'bad' });
    }
  };

  return (
    <div className="kitchen">
      <header className="head">
        <div className="row wrap">
          <h1>Kitchen</h1>
          <CanteenPicker staff={staff} />
          {queue.data && staff.canteen && <QueueState q={queue.data} canteen={staff.canteen} />}
        </div>
        <div className="row wrap">
          <Button kind="soft" icon="menu" onClick={() => setPrep(true)}>
            Cook next
          </Button>
          <Link className="btn btn-soft" to={`/wall/${staff.id}`} target="_blank">
            <Icon name="screen" size={20} />
            <span>TV screen</span>
          </Link>
          {staff.canteen && <Pause staff={staff} />}
        </div>
      </header>
      <Loaded load={load}>
        {({ orders: all }) => (
          <>
            <div className="lane-tabs" role="group" aria-label="Show">
              {LANES.map(([s, name]) => (
                <button
                  key={s}
                  type="button"
                  className="chip"
                  aria-pressed={lane === s}
                  onClick={() => setLane(s)}
                >
                  {name} <b className="num">{all.filter((o) => o.status === s).length}</b>
                </button>
              ))}
            </div>
            <div className="lanes">
              {LANES.map(([status, name, to, verb]) => {
                const list = all.filter((o) => o.status === status);
                return (
                  <section
                    key={status}
                    className={`lane ${lane === status ? 'here' : ''}`}
                    aria-label={name}
                  >
                    <h2>
                      {name} <span className="count num">{list.length}</span>
                    </h2>
                    <ul>
                      {list.map((o) => (
                        <TicketCard
                          key={o.id}
                          order={o}
                          verb={verb}
                          onGo={() => (to ? move(o, to) : setCode(o))}
                          onDrop={() => setDrop(o)}
                        />
                      ))}
                    </ul>
                    {!list.length && <p className="lane-empty">{QUIET[status]}</p>}
                  </section>
                );
              })}
            </div>
          </>
        )}
      </Loaded>
      <Sheet
        open={!!code}
        onClose={() => setCode(null)}
        title={`Token ${code?.token ?? ''}`}
        className="pad-sheet"
      >
        {code && <CodePad order={code} act={act} onDone={() => setCode(null)} />}
      </Sheet>
      <Sheet
        open={!!drop}
        onClose={() => setDrop(null)}
        title={`Cancel token ${drop?.token ?? ''}?`}
      >
        {drop && <CancelForm order={drop} act={act} onDone={() => setDrop(null)} />}
      </Sheet>
      <Sheet open={prep} onClose={() => setPrep(false)} title="Cook next">
        {prep && <CookNext orders={load.data?.orders ?? []} />}
      </Sheet>
    </div>
  );
}

/** What a student sees on the menu right now, so the crew knows what was promised. */
function QueueState({ q, canteen }) {
  if (canteen.orders_paused) return <span className="tag tag-warn">Paused by you</span>;
  if (q.busy)
    return (
      <span className="tag tag-bad">
        Full: new orders refused until the wait drops under {canteen.max_wait_minutes} min
      </span>
    );
  return (
    <span className="tag">
      New orders wait about <b className="num">{span(q.wait_minutes)}</b>
    </span>
  );
}

const QUIET = {
  PLACED: 'No new orders',
  PREPARING: 'Nothing on the stove',
  READY: 'Nothing waiting',
};

/** Keep the tablet's screen on while the board is open. */
function useAwake() {
  useEffect(() => {
    let lock;
    const ask = async () => {
      try {
        if (document.visibilityState === 'visible')
          lock = await navigator.wakeLock?.request('screen');
      } catch {
        /* battery saver: fine */
      }
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      document.removeEventListener('visibilitychange', ask);
      lock?.release().catch(() => {});
    };
  }, []);
}

function Pause({ staff }) {
  const { run, busy, error } = useAction(async (paused) => {
    await api(`/canteens/${staff.id}/pause`, { method: 'POST', body: { paused } });
    await staff.reload();
    toast(paused ? 'New orders are paused' : 'Taking orders again');
  });
  useEffect(() => {
    if (error) toast(error.message, { kind: 'bad' });
  }, [error]);
  return (
    <Switch
      label="Taking orders"
      checked={!staff.canteen.orders_paused}
      disabled={busy}
      onChange={(on) => run(!on)}
    />
  );
}

const paidAt = (o) => o.history.find((h) => h.status === 'PLACED')?.at ?? o.created_at;

function TicketCard({ order, verb, onGo, onDrop }) {
  const now = useNow(15_000);
  const min = minutesUntil(order.ready_by, now);
  const waited = -minutesUntil(paidAt(order), now);
  const heat = order.status === 'READY' ? '' : order.late ? 'late' : min <= 2 ? 'soon' : '';
  const [busy, setBusy] = useState(false);
  return (
    <li className={`ticket clay ${heat} t-${order.status}`}>
      <header className="row spread">
        <strong className="num">{order.token}</strong>
        <span className="ticket-time">
          <b className="num">
            {order.status === 'READY' ? 'Waiting' : `Due ${clock(order.ready_by)}`}
          </b>
          <small>
            {order.status === 'READY'
              ? `ready ${span(-minutesUntil(order.history.at(-1).at, now))} ago`
              : heat === 'late'
                ? `late by ${span(Math.max(1, -min))}`
                : `ordered ${span(Math.max(0, waited))} ago`}
          </small>
        </span>
      </header>
      {order.status !== 'READY' && (
        // How much of the promised time is used up: fills toward the due time, red when late.
        <div className="ticket-clock" aria-hidden="true">
          <i
            style={{
              '--p': Math.min(1, Math.max(0.04, waited / Math.max(1, waited + Math.max(0, min)))),
            }}
          />
        </div>
      )}
      <ul className="ticket-lines">
        {order.items.map((l) => (
          <li key={l.item_id}>
            <b className="num">{l.qty}</b> {l.name}
          </li>
        ))}
      </ul>
      {order.note && <p className="ticket-note">{order.note}</p>}
      {order.code_locked && <p className="tag tag-bad">Code locked: ask a manager</p>}
      <footer className="row">
        <Button
          className="grow"
          kind={order.status === 'READY' ? 'leaf' : 'main'}
          busy={busy}
          onClick={async () => {
            setBusy(true);
            await onGo();
            setBusy(false);
          }}
        >
          {verb}
        </Button>
        {order.status !== 'READY' && (
          <button
            type="button"
            className="round"
            aria-label={`Cancel token ${order.token}`}
            onClick={onDrop}
          >
            <Icon name="close" size={20} />
          </button>
        )}
      </footer>
    </li>
  );
}

function CodePad({ order, act, onDone }) {
  const { user } = useAuth();
  const [digits, setDigits] = useState('');
  const [manual, setManual] = useState(false);
  const { run, busy, error, setError } = useAction(async (code) => {
    try {
      await act(order, 'collect', { code });
    } catch (e) {
      setDigits('');
      throw e;
    }
    toast(`Token ${order.token} handed over`);
    onDone();
  });
  const override = useAction(async (f) => {
    await act(order, 'collect-without-code', { reason: f.reason });
    onDone();
  });
  const press = (d) => {
    if (busy || digits.length >= 6) return;
    setError(null);
    const next = digits + d;
    setDigits(next);
    if (next.length === 6) run(next);
  };
  const latest = useRef(press);
  useEffect(() => void (latest.current = press));
  useEffect(() => {
    if (manual) return;
    const key = (e) => {
      if (/^\d$/.test(e.key)) latest.current(e.key);
      else if (e.key === 'Backspace') setDigits((d) => d.slice(0, -1));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [manual]);

  if (manual)
    return (
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          override.run(Object.fromEntries(new FormData(e.currentTarget)));
        }}
      >
        <p>Check who they are first. Your name and the reason are kept with the order.</p>
        <Field
          label="Why without a code?"
          name="reason"
          minLength={3}
          maxLength={150}
          required
          autoFocus
        />
        <Problem error={override.error} />
        <Button type="submit" busy={override.busy}>
          Hand over
        </Button>
      </form>
    );
  return (
    <div className="stack pad-box">
      <p>Paid in the app ({rupees(order.total)}). Type the code they read out.</p>
      <div
        role="img"
        className={`dots ${error ? 'wrong' : ''}`}
        aria-label={`${digits.length} of 6 digits`}
      >
        {Array.from({ length: 6 }, (_, i) => (
          <i key={i}>{digits[i] ?? ''}</i>
        ))}
      </div>
      <Problem error={error} />
      <div className="keys">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => (
          <button key={d} type="button" onClick={() => press(String(d))}>
            {d}
          </button>
        ))}
        <button type="button" aria-label="Clear" onClick={() => setDigits('')}>
          <Icon name="close" />
        </button>
        <button type="button" onClick={() => press('0')}>
          0
        </button>
        <button
          type="button"
          aria-label="Delete last digit"
          onClick={() => setDigits(digits.slice(0, -1))}
        >
          <Icon name="back" />
        </button>
      </div>
      {user.role !== 'crew' && (
        <Button kind="plain" onClick={() => setManual(true)}>
          They can't show a code
        </Button>
      )}
    </div>
  );
}

function CancelForm({ order, act, onDone }) {
  const [reason, setReason] = useState('');
  const { run, busy, error } = useAction(async () => {
    await act(order, 'cancel', { reason });
    toast(`Token ${order.token} cancelled`);
    onDone();
  });
  return (
    <div className="stack">
      <p>
        The customer sees this reason at once and gets all {rupees(order.total)} back automatically.
      </p>
      <div className="chips">
        {['Ran out of it', 'Kitchen is closing', 'Equipment problem'].map((r) => (
          <button
            key={r}
            type="button"
            className="chip"
            aria-pressed={reason === r}
            onClick={() => setReason(r)}
          >
            {r}
          </button>
        ))}
      </div>
      <Field
        label="Reason"
        value={reason}
        maxLength={200}
        onChange={(e) => setReason(e.target.value)}
      />
      <Problem error={error} />
      <Button kind="bad" busy={busy} disabled={busy || reason.trim().length < 3} onClick={run}>
        Cancel the order
      </Button>
    </div>
  );
}

/** Adds up every order still to cook, so ten separate dosas become "10 dosas". */
function CookNext({ orders }) {
  const now = useNow(30_000);
  const groups = useMemo(() => {
    const out = new Map();
    for (const o of orders) {
      if (o.status === 'READY') continue;
      const min = minutesUntil(o.ready_by, now);
      const when = o.late ? 'Late' : min <= 10 ? 'Due in 10 minutes' : 'After that';
      if (!out.has(when)) out.set(when, new Map());
      for (const l of o.items) {
        const g = out.get(when);
        g.set(l.name, (g.get(l.name) ?? 0) + l.qty);
      }
    }
    return [...out];
  }, [orders, now]);
  if (!groups.length) return <p className="muted">Nothing to cook right now.</p>;
  return (
    <div className="stack">
      {groups.map(([when, dishes]) => (
        <section key={when}>
          <h3>{when}</h3>
          <ul className="cook">
            {[...dishes]
              .sort((a, b) => b[1] - a[1])
              .map(([name, n]) => (
                <li key={name}>
                  <b className="num">{n}</b> {name}
                </li>
              ))}
          </ul>
        </section>
      ))}
      <p className="small muted">
        {plural(orders.filter((o) => o.status !== 'READY').length, 'order')} not cooked yet.
      </p>
    </div>
  );
}
