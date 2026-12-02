import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { profileOf } from '../lib/food';
import { rupees } from '../lib/format';
import { useLoad } from '../lib/useLoad';
import { AccountSections } from '../ui/AccountSections';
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
      <Money />
      <FoodChoices />
      <AccountSections />
    </div>
  );
}

// ---- money ----
function Money() {
  const load = useLoad('/reports/spending');
  const { user } = useAuth();
  const budget = profileOf(user).monthly_budget;
  return (
    <section className="clay pad stack">
      <h2>Spent on food</h2>
      <Loaded load={load}>
        {(r) => {
          const part = budget ? Math.min(1, r.month / budget) : 0;
          return (
            <>
              <div className="three">
                {[
                  ['Today', r.today],
                  ['This week', r.week],
                  ['This month', r.month],
                ].map(([k, v]) => (
                  <p key={k}>
                    <strong className="figure num">{rupees(v)}</strong>
                    <span className="muted small">{k}</span>
                  </p>
                ))}
              </div>
              {budget && (
                <>
                  <span className={`meter ${part >= 1 ? 'over' : ''}`} aria-hidden="true">
                    <i style={{ scale: `${part} 1` }} />
                  </span>
                  <p className="small muted">
                    {r.month <= budget
                      ? `${rupees(budget - r.month)} left of the ${rupees(budget)} you planned`
                      : `${rupees(r.month - budget)} over the ${rupees(budget)} you planned`}
                  </p>
                </>
              )}
            </>
          );
        }}
      </Loaded>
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
  return (
    <section className="clay pad stack">
      <h2>My food</h2>
      <p className="small muted">Only you see these. Staff never do.</p>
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
        label="Suggest what goes well with my plate"
        checked={p.ideas}
        onChange={(ideas) => run({ ideas })}
      />
      <Problem error={error} />
    </section>
  );
}
