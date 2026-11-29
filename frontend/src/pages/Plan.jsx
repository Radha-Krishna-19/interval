import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { profileOf } from '../lib/food';
import { Dish } from '../ui/Dish';
import { Button, Field, Problem, useAction } from '../ui/kit';

const GOALS = { protein_goal: 60, carbs_goal: 250, calories_goal: 2000 };

export default function Plan() {
  const { user } = useAuth();
  const { show_calories } = profileOf(user);
  const [plan, setPlan] = useState(null);
  const { run, busy, error } = useAction(async (form) => {
    const body = { ...GOALS };
    for (const [k, v] of Object.entries(form)) body[k] = Math.round(Number(v));
    setPlan(await api('/assistant/week', { method: 'POST', body }));
  });
  return (
    <div className="stack">
      <h1>A sample week</h1>
      <p className="muted">
        Built from today's menus, highest protein first and without anything you avoid. Fixed rules,
        not AI.
      </p>
      <form
        className="row wrap end"
        onSubmit={(e) => {
          e.preventDefault();
          run(Object.fromEntries(new FormData(e.currentTarget)));
        }}
      >
        <Field
          label="Protein goal (g a day)"
          name="protein_goal"
          type="number"
          min="20"
          max="400"
          defaultValue={GOALS.protein_goal}
          required
        />
        {show_calories && (
          <Field
            label="Energy goal (kcal a day)"
            name="calories_goal"
            type="number"
            min="800"
            max="6000"
            defaultValue={GOALS.calories_goal}
            required
          />
        )}
        <Button type="submit" busy={busy}>
          Make a week
        </Button>
      </form>
      <Problem error={error} />
      {plan && (
        <ol className="plan">
          {Object.entries(plan.plan).map(([day, meals], i) => (
            <li key={day} className="clay pad" style={{ '--i': i }}>
              <h2>{day[0].toUpperCase() + day.slice(1)}</h2>
              <ul className="lines">
                {Object.entries(meals).map(([meal, d]) => (
                  <li key={meal}>
                    <Dish name={d.name} />
                    <span className="grow">
                      <small className="muted">{meal}</small>
                      <b>{d.name}</b>
                      <small className="muted">{d.about}</small>
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
      {plan && <p className="small muted">{plan.note}</p>}
    </div>
  );
}
