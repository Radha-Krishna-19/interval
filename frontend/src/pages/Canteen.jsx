import { useState } from 'react';
import { api } from '../lib/api';
import { CanteenPicker, useStaffCanteen } from '../lib/staff';
import { DAYS } from '../lib/time';
import { Icon } from '../ui/Icon';
import {
  Button,
  Field,
  Problem,
  Sheet,
  Skeleton,
  Switch,
  fieldError,
  toast,
  useAction,
} from '../ui/kit';

export default function Canteen() {
  const staff = useStaffCanteen();
  const [adding, setAdding] = useState(false);
  return (
    <>
      <header className="head">
        <div className="row wrap">
          <h1>Canteen</h1>
          <CanteenPicker staff={staff} />
        </div>
        {staff.admin && (
          <Button icon="plus" onClick={() => setAdding(true)}>
            New canteen
          </Button>
        )}
      </header>
      {staff.canteen ? (
        <Settings key={staff.canteen.id} canteen={staff.canteen} staff={staff} />
      ) : (
        <Skeleton n={3} />
      )}
      <Sheet open={adding} onClose={() => setAdding(false)} title="New canteen">
        <NewCanteen
          done={(id) => {
            setAdding(false);
            staff.reload();
            staff.setPicked(id);
          }}
        />
      </Sheet>
    </>
  );
}

function Settings({ canteen, staff }) {
  const [hours, setHours] = useState(canteen.hours);
  const [holidays, setHolidays] = useState(canteen.holidays);
  const [off, setOff] = useState('');
  const { run, busy, error } = useAction(async (f) => {
    const body = {
      name: f.name,
      description: f.description,
      hours,
      holidays,
      slot_minutes: Number(f.slot_minutes),
      lead_minutes: Number(f.lead_minutes),
      slot_capacity: Number(f.slot_capacity),
    };
    await api(`/canteens/${canteen.id}`, { method: 'PATCH', body });
    await staff.reload();
    toast('Saved');
  });
  const close = useAction(async (active) => {
    await api(`/canteens/${canteen.id}`, { method: 'PATCH', body: { active } });
    await staff.reload();
  });
  const change = (i, key, value) =>
    setHours(hours.map((h, n) => (n === i ? { ...h, [key]: value } : h)));
  return (
    <form
      className="dash"
      onSubmit={(e) => {
        e.preventDefault();
        run(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      <section className="clay pad stack">
        <h2>About</h2>
        <Field
          label="Name"
          name="name"
          defaultValue={canteen.name}
          maxLength={80}
          required
          error={fieldError(error, 'name')}
        />
        <Field
          label="One line about it"
          name="description"
          defaultValue={canteen.description}
          maxLength={200}
        />
        {staff.admin && (
          <>
            <Switch
              label="Canteen is in use"
              checked={canteen.active}
              disabled={close.busy}
              onChange={close.run}
            />
            <Problem error={close.error} />
          </>
        )}
      </section>
      <section className="clay pad stack">
        <h2>Pickup times</h2>
        <Field
          as="select"
          label="A new time every"
          name="slot_minutes"
          defaultValue={canteen.slot_minutes}
        >
          {[5, 10, 15, 20, 30].map((n) => (
            <option key={n} value={n}>
              {n} minutes
            </option>
          ))}
        </Field>
        <Field
          label="Orders per time"
          name="slot_capacity"
          type="number"
          min="1"
          max="500"
          required
          defaultValue={canteen.slot_capacity}
          hint="What the kitchen can really finish. This is what stops the rush."
        />
        <Field
          label="Earliest pickup (minutes from now)"
          name="lead_minutes"
          type="number"
          min="0"
          max="180"
          required
          defaultValue={canteen.lead_minutes}
        />
      </section>
      <section className="clay pad stack">
        <h2>Opening hours</h2>
        <ul className="stack">
          {hours.map((h, i) => (
            <li key={i} className="hours-row">
              <select
                aria-label="Day"
                value={h.day}
                onChange={(e) => change(i, 'day', Number(e.target.value))}
              >
                {DAYS.map((d, n) => (
                  <option key={d} value={n}>
                    {d}
                  </option>
                ))}
              </select>
              <input
                type="time"
                aria-label="Opens"
                value={h.open}
                required
                onChange={(e) => change(i, 'open', e.target.value)}
              />
              <input
                type="time"
                aria-label="Closes"
                value={h.close}
                required
                onChange={(e) => change(i, 'close', e.target.value)}
              />
              <button
                type="button"
                className="round"
                aria-label="Remove these hours"
                onClick={() => setHours(hours.filter((_, n) => n !== i))}
              >
                <Icon name="close" size={18} />
              </button>
            </li>
          ))}
        </ul>
        <Button
          kind="soft"
          icon="plus"
          onClick={() => {
            const day = DAYS.findIndex((_, d) => !hours.some((h) => h.day === d));
            setHours([...hours, { day: Math.max(0, day), open: '08:00', close: '18:00' }]);
          }}
        >
          Add hours
        </Button>
      </section>
      <section className="clay pad stack">
        <h2>Closed on</h2>
        <ul className="row wrap">
          {holidays.map((d) => (
            <li key={d} className="tag break-tag">
              {d}
              <button
                type="button"
                aria-label={`Open on ${d}`}
                onClick={() => setHolidays(holidays.filter((x) => x !== d))}
              >
                <Icon name="close" size={16} />
              </button>
            </li>
          ))}
        </ul>
        <div className="row end">
          <Field label="Date" type="date" value={off} onChange={(e) => setOff(e.target.value)} />
          <Button
            kind="soft"
            disabled={!off || holidays.includes(off)}
            onClick={() => {
              setHolidays([...holidays, off].sort());
              setOff('');
            }}
          >
            Add
          </Button>
        </div>
      </section>
      <div className="wide-card stack">
        <Problem error={error}>
          {error?.details?.map?.((d) => d.message.replace('Value error, ', '')).join('. ') ||
            error?.message}
        </Problem>
        <Button type="submit" busy={busy}>
          Save changes
        </Button>
      </div>
    </form>
  );
}

function NewCanteen({ done }) {
  const { run, busy, error } = useAction(async (f) => {
    const id = f.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    const hours = DAYS.slice(0, 6).map((_, day) => ({ day, open: '08:00', close: '18:00' }));
    const body = { id, name: f.name, description: f.description, hours };
    const r = await api('/canteens', { method: 'POST', body });
    toast(`${f.name} added. Check its hours next.`);
    done(r.canteen.id);
  });
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      <Field label="Name" name="name" maxLength={40} required pattern=".*[A-Za-z0-9].*" />
      <Field label="One line about it" name="description" maxLength={200} />
      <Problem error={error} />
      <Button type="submit" busy={busy}>
        Add canteen
      </Button>
    </form>
  );
}
