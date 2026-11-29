import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { profileOf } from '../lib/food';
import { ALLERGENS, rupees } from '../lib/format';
import { DAYS, nice, toMinutes } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { AccountSections } from '../ui/AccountSections';
import { Icon } from '../ui/Icon';
import { Button, Chips, Field, Loaded, Problem, Switch, toast, useAction } from '../ui/kit';

export default function Me() {
  const { user } = useAuth();
  useEffect(() => {
    if (location.hash) document.querySelector(location.hash)?.scrollIntoView({ block: 'start' });
  }, []);
  return (
    <div className="me">
      <header className="me-head">
        <h1>{user.name}</h1>
        <p className="muted">{user.roll_number ?? user.email}</p>
      </header>
      <Breaks />
      <Wellbeing />
      <FoodChoices />
      <AccountSections />
    </div>
  );
}

// ---- my interval ----
const START = 8 * 60;
const END = 20 * 60;
const at = (hm) =>
  `${((Math.min(END, Math.max(START, toMinutes(hm))) - START) / (END - START)) * 100}%`;

function Breaks() {
  const { user, setUser } = useAuth();
  const [days, setDays] = useState([0, 1, 2, 3, 4]);
  const [start, setStart] = useState('10:50');
  const [end, setEnd] = useState('11:10');
  const { run, busy, error, setError } = useAction(async (breaks) => {
    setUser((await api('/auth/me/breaks', { method: 'PUT', body: { breaks } })).user);
  });
  const add = async () => {
    if (end <= start) return setError({ message: 'A break must end after it starts.' });
    const clash = user.breaks.find((b) => days.includes(b.day) && b.start < end && start < b.end);
    if (clash)
      return setError({
        message: `That overlaps ${DAYS[clash.day]} ${nice(clash.start)} to ${nice(clash.end)}.`,
      });
    run([...user.breaks, ...days.map((day) => ({ day, start, end }))]);
  };
  const same = (a, b) => a.day === b.day && a.start === b.start;
  return (
    <section id="breaks" className="clay pad stack span2">
      <h2>My intervals</h2>
      <p className="muted">
        Your free gaps. The app suggests a pickup time inside them, so food is ready when you walk
        out of class.
      </p>
      {user.breaks.length > 0 && (
        <div className="week" role="img" aria-label="Your week, 8 am to 8 pm">
          {DAYS.map((name, day) => (
            <div key={name} className="week-day">
              <span>{name}</span>
              <div className="week-line">
                {user.breaks
                  .filter((b) => b.day === day)
                  .map((b) => (
                    <i
                      key={b.start}
                      style={{ left: at(b.start), right: `calc(100% - ${at(b.end)})` }}
                    />
                  ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <ul className="row wrap">
        {user.breaks.map((b) => (
          <li key={`${b.day}${b.start}`} className="tag break-tag">
            {DAYS[b.day]} {nice(b.start)} to {nice(b.end)}
            <button
              type="button"
              aria-label={`Remove ${DAYS[b.day]} ${nice(b.start)}`}
              disabled={busy}
              onClick={() => run(user.breaks.filter((x) => !same(x, b)))}
            >
              <Icon name="close" size={16} />
            </button>
          </li>
        ))}
      </ul>
      <div className="chips" role="group" aria-label="Days">
        {DAYS.map((name, d) => (
          <button
            type="button"
            key={name}
            className="chip"
            aria-pressed={days.includes(d)}
            onClick={() =>
              setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort())
            }
          >
            {name}
          </button>
        ))}
      </div>
      <div className="row wrap end">
        <Field label="From" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
        <Field label="To" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
        <Button
          icon="plus"
          busy={busy}
          disabled={busy || !days.length || !start || !end}
          onClick={add}
        >
          Add
        </Button>
      </div>
      <Problem error={error} />
    </section>
  );
}

// ---- money and food ----
function Wellbeing() {
  const load = useLoad('/reports/wellbeing');
  const { user } = useAuth();
  const { show_calories } = profileOf(user);
  return (
    <section className="clay pad stack">
      <h2>This month</h2>
      <Loaded load={load}>
        {(w) => {
          const part = w.budget ? Math.min(1, w.spent_this_month / w.budget) : 0;
          const top = Math.max(20, ...w.days.map((d) => d.protein));
          const eaten = w.days.some((d) => d.calories > 0);
          return (
            <>
              <div className="two">
                <p>
                  <strong className="figure num">{rupees(w.saved_this_month)}</strong>
                  <span className="muted small">saved with combos and last plates</span>
                </p>
                <p>
                  <strong className="figure num">{rupees(w.spent_this_month)}</strong>
                  <span className="muted small">
                    {w.budget ? `of ${rupees(w.budget)} you planned` : 'spent'}
                  </span>
                </p>
              </div>
              {w.budget && (
                <span className={`meter ${part >= 1 ? 'over' : ''}`} aria-hidden="true">
                  <i style={{ scale: `${part} 1` }} />
                </span>
              )}
              {eaten ? (
                <figure>
                  <figcaption className="small muted">
                    Protein from Interval food, last 7 days
                  </figcaption>
                  <ol className="bars7">
                    {w.days.map((d) => (
                      <li key={d.date}>
                        <span className="num small">{Math.round(d.protein)}</span>
                        <i style={{ height: `${(d.protein / top) * 72}px` }} />
                        <small className="muted">
                          {DAYS[(new Date(`${d.date}T12:00:00Z`).getUTCDay() + 6) % 7]}
                        </small>
                        {show_calories && (
                          <small className="muted num">{Math.round(d.calories)}</small>
                        )}
                      </li>
                    ))}
                  </ol>
                  {show_calories && <p className="small muted">Bottom row: kcal.</p>}
                </figure>
              ) : (
                <p className="muted">
                  Collect an order and your protein for the week shows up here.
                </p>
              )}
              <p className="small muted">{w.note}</p>
            </>
          );
        }}
      </Loaded>
      <Link to="/plan" viewTransition>
        See a sample week of meals
      </Link>
    </section>
  );
}

function FoodChoices() {
  const { user, setUser } = useAuth();
  const p = profileOf(user);
  const [budget, setBudget] = useState(p.monthly_budget ?? '');
  const { run, busy, error } = useAction(async (change) => {
    const r = await api('/auth/me/profile', { method: 'PUT', body: { ...p, ...change } });
    setUser(r.user);
    if ('monthly_budget' in change) toast('Saved');
  });
  const flip = (a) =>
    run({ avoid: p.avoid.includes(a) ? p.avoid.filter((x) => x !== a) : [...p.avoid, a] });
  return (
    <section className="clay pad stack">
      <h2>My food</h2>
      <Chips
        label="What I eat"
        value={p.diet}
        onChange={(diet) => run({ diet })}
        options={[
          ['all', 'Everything'],
          ['egg', 'Veg and egg'],
          ['veg', 'Veg only'],
        ]}
      />
      <div>
        <p>I avoid</p>
        <div className="chips" role="group" aria-label="I avoid">
          {ALLERGENS.map((a) => (
            <button
              type="button"
              key={a}
              className="chip"
              aria-pressed={p.avoid.includes(a)}
              disabled={busy}
              onClick={() => flip(a)}
            >
              {a}
            </button>
          ))}
        </div>
        <p className="hint">
          Used only to filter food and warn you. Staff never see it, and it goes when your account
          goes.
        </p>
      </div>
      <form
        className="row end"
        onSubmit={(e) => {
          e.preventDefault();
          run({ monthly_budget: budget === '' ? null : Math.round(Number(budget)) });
        }}
      >
        <Field
          label="Monthly food budget (₹)"
          type="number"
          inputMode="numeric"
          min="100"
          max="100000"
          placeholder="Not set"
          value={budget}
          onChange={(e) => setBudget(e.target.value)}
        />
        <Button type="submit" kind="soft" busy={busy}>
          Save
        </Button>
      </form>
      <Switch
        label="Suggest pairings and better swaps"
        checked={p.ideas}
        onChange={(ideas) => run({ ideas })}
      />
      <Switch
        label="Show calories"
        checked={p.show_calories}
        onChange={(show_calories) => run({ show_calories })}
      />
      <Problem error={error} />
    </section>
  );
}
