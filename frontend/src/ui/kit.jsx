// The small shared pieces every screen is built from.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { createStore, useStore } from '../lib/store';
import { calm } from '../lib/motion';
import { Icon } from './Icon';

/** A button that shows it is working and can't be pressed twice meanwhile. */
export function Button({ kind = 'main', busy, icon, children, className = '', to, ...rest }) {
  const cls = `btn btn-${kind} ${className}`;
  const inside = (
    <>
      {icon && <Icon name={icon} size={20} />}
      <span>{children}</span>
    </>
  );
  if (to)
    return (
      <Link className={cls} to={to} viewTransition {...rest}>
        {inside}
      </Link>
    );
  return (
    <button type="button" className={cls} aria-busy={busy || undefined} disabled={busy} {...rest}>
      {inside}
      {busy && <i className="spinner" />}
    </button>
  );
}

/** Runs an async action once at a time and remembers its error. */
export function useAction(fn) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const running = useRef(false);
  const latest = useRef(fn);
  useEffect(() => void (latest.current = fn));
  const run = useCallback(async (...args) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      return await latest.current(...args);
    } catch (e) {
      setError(e);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { run, busy, error, setError };
}

export function Field({ label, hint, error, as: As = 'input', children, ...rest }) {
  const id = useId();
  const note = error || hint;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <As
        id={id}
        aria-invalid={!!error || undefined}
        aria-describedby={note ? `${id}-note` : undefined}
        {...rest}
      >
        {children}
      </As>
      {note && (
        <p id={`${id}-note`} className={error ? 'bad' : 'hint'}>
          {note}
        </p>
      )}
    </div>
  );
}

/** Which field did the server complain about? */
export const fieldError = (error, name) =>
  error?.details
    ?.find?.((d) => d.field === name || d.field?.endsWith(`.${name}`))
    ?.message.replace(/^Value error, /, '');

export const Problem = ({ error, children }) =>
  error ? (
    <p className="problem" role="alert">
      {children ?? error.message}
    </p>
  ) : null;

export const Switch = ({ label, checked, onChange, disabled }) => (
  <button
    type="button"
    className="switch"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => onChange(!checked)}
  >
    <span>{label}</span>
    <i aria-hidden="true" />
  </button>
);

export const Chips = ({ options, value, onChange, label }) => (
  <div className="chips" role="group" aria-label={label}>
    {options.map(([key, text]) => (
      <button
        type="button"
        key={key}
        className="chip"
        aria-pressed={value === key}
        onClick={() => onChange(key)}
      >
        {text}
      </button>
    ))}
  </div>
);

const FOOD = { veg: 'Veg', egg: 'Contains egg', 'non-veg': 'Non-veg' };
export const FoodMark = ({ type }) => (
  <span className={`mark mark-${type}`} role="img" aria-label={FOOD[type]} title={FOOD[type]} />
);

export const Stepper = ({ value, onChange, name, max = 10, compact }) => (
  <div
    className={`stepper ${compact ? 'compact' : ''}`}
    role="group"
    aria-label={`How many ${name}`}
  >
    <button type="button" onClick={(e) => onChange(value - 1, e)} aria-label={`One less ${name}`}>
      <Icon name="minus" size={18} />
    </button>
    <output key={value} aria-live="polite">
      {value}
    </output>
    <button
      type="button"
      onClick={(e) => onChange(value + 1, e)}
      disabled={value >= max}
      aria-label={`One more ${name}`}
    >
      <Icon name="plus" size={18} />
    </button>
  </div>
);

export const Empty = ({ art, title, children, top }) => (
  <div className="empty">
    {art}
    {top ? <h1>{title}</h1> : <h2>{title}</h2>}
    {children}
  </div>
);

export const Skeleton = ({ n = 3, className = '' }) => (
  <div className={`skeletons ${className}`} role="status" aria-label="Loading">
    {Array.from({ length: n }, (_, i) => (
      <i key={i} className="skeleton" />
    ))}
  </div>
);

/** Loading, failed, or ready: the three things every screen must handle. */
export function Loaded({ load, skeleton, children }) {
  if (load.data) return children(load.data);
  if (load.error)
    return (
      <Empty title={load.error.status === 404 ? 'Not found' : "That didn't load"}>
        <p>{load.error.message}</p>
        <Button kind="soft" onClick={load.reload}>
          Try again
        </Button>
      </Empty>
    );
  return skeleton ?? <Skeleton />;
}

// ---- sheet: slides up on a phone, opens from where you tapped on a bigger screen ----
let lastTap = { x: 0, y: 0 };
if (typeof window !== 'undefined')
  window.addEventListener('pointerdown', (e) => (lastTap = { x: e.clientX, y: e.clientY }), {
    capture: true,
    passive: true,
  });

export function Sheet({ open, onClose, title, children, className = '' }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current;
    if (!open) return;
    el.style.setProperty('--ox', `${lastTap.x - innerWidth / 2}px`);
    el.style.setProperty('--oy', `${lastTap.y - innerHeight / 2}px`);
    el.style.translate = '';
    if (!el.open) el.showModal(); // the browser traps focus, handles Esc, hides the page behind
    return () => el.close();
  }, [open]);

  // Pull down to close. Pulling up resists, like a rubber band.
  const pull = useRef(null);
  const down = (e) => {
    pull.current = { y: e.clientY, at: e.timeStamp };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    if (!pull.current) return;
    const d = e.clientY - pull.current.y;
    ref.current.style.transition = 'none';
    ref.current.style.translate = `0 ${d > 0 ? d : d / 6}px`;
  };
  const up = (e) => {
    if (!pull.current) return;
    const d = e.clientY - pull.current.y;
    const speed = d / Math.max(1, e.timeStamp - pull.current.at);
    pull.current = null;
    ref.current.style.transition = '';
    if (d > 120 || speed > 0.6) onClose();
    else ref.current.style.translate = '';
  };

  return (
    <dialog
      ref={ref}
      className={`sheet ${className}`}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      {open && (
        <div className="sheet-in">
          <div
            className="grip"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          >
            <i />
          </div>
          <header>
            <h2 id={id}>{title}</h2>
            <button type="button" className="round" onClick={onClose} aria-label="Close">
              <Icon name="close" size={20} />
            </button>
          </header>
          <div className="sheet-body">{children}</div>
        </div>
      )}
    </dialog>
  );
}

// ---- toasts ----
const toasts = createStore([]);
let nextId = 1;
export function toast(text, { kind = 'info', action, ms = 4000 } = {}) {
  const id = nextId++;
  toasts.set((all) => [...all.slice(-2), { id, text, kind, action, ms }]);
  setTimeout(() => dropToast(id), ms);
  return id;
}
export const dropToast = (id) => toasts.set((all) => all.filter((t) => t.id !== id));

export function Toasts() {
  const all = useStore(toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {all.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} style={{ '--ms': `${t.ms}ms` }}>
          <span>{t.text}</span>
          {t.action && (
            <button
              type="button"
              onClick={() => {
                dropToast(t.id);
                t.action.run();
              }}
            >
              {t.action.label}
            </button>
          )}
          {t.action && <i className="fuse" />}
        </div>
      ))}
    </div>
  );
}

/** A number that rolls to its new value. */
export function Roll({ value, format = String }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (calm() || from.current === value) {
      from.current = value;
      return setShown(value);
    }
    const a = from.current;
    const t0 = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, (now - t0) / 420);
      const eased = 1 - (1 - t) ** 4;
      from.current = Math.round(a + (value - a) * eased);
      setShown(from.current);
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span className="num">{format(shown)}</span>;
}
