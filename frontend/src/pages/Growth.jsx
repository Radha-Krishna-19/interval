import { useState } from 'react';
import { api } from '../lib/api';
import { rupees } from '../lib/format';
import { CanteenPicker, useStaffCanteen } from '../lib/staff';
import { useLoad } from '../lib/useLoad';
import { Dish } from '../ui/Dish';
import { Button, Field, Loaded, Problem, Sheet, toast, useAction } from '../ui/kit';

/** What the orders suggest: combos worth making, food about to be wasted, tomorrow's stock. */
export default function Growth() {
  const staff = useStaffCanteen();
  const load = useLoad(staff.id && `/reports/insights?canteen_id=${staff.id}`);
  const combos = useLoad(staff.id && `/canteens/${staff.id}/combos/all`);
  const menu = useLoad(staff.id && `/canteens/${staff.id}/menu`);
  const [combo, setCombo] = useState(null);
  const [deal, setDeal] = useState(null);
  const refresh = () => {
    load.reload();
    combos.reload();
    menu.reload();
  };
  const name = (id) => menu.data?.items.find((i) => i.id === id)?.name ?? 'Removed dish';
  return (
    <>
      <header className="head">
        <div className="row wrap">
          <h1>Growth</h1>
          <CanteenPicker staff={staff} />
        </div>
      </header>
      <Loaded load={load}>
        {(d) => (
          <div className="dash">
            <section className="clay pad wide-card estimate-card">
              <h2>Ready-time promises, last 7 days</h2>
              {d.estimate.orders ? (
                <p>
                  <strong className="figure num">{Math.round(d.estimate.share * 100)}%</strong> of{' '}
                  {d.estimate.orders} orders were ready inside the time range students were shown.
                </p>
              ) : (
                <p className="muted">Nothing cooked yet this week.</p>
              )}
              <p className="small muted">
                The range learns from how long each dish really took (start cooking to ready), so it
                improves as the crew taps those buttons on time.
              </p>
            </section>
            <section className="clay pad wide-card">
              <h2>Ordered together</h2>
              <p className="muted">
                From collected orders in the last 60 days. A combo a little under the normal price
                sells both dishes more often, and students save.
              </p>
              <ul className="stack gap">
                {d.combo_ideas.map((c) => (
                  <li key={c.item_ids.join()} className="idea">
                    <span className="combo-art">
                      {c.names.map((n) => (
                        <Dish key={n} name={n} />
                      ))}
                    </span>
                    <span className="grow">
                      <b>{c.names.join(' + ')}</b>
                      <small className="muted">
                        {c.together} orders, {c.lift} times more often than chance. Separately{' '}
                        {rupees(c.normal_price)}.
                      </small>
                    </span>
                    <Button kind="soft" onClick={() => setCombo(c)}>
                      Make a combo
                    </Button>
                  </li>
                ))}
              </ul>
              {!d.combo_ideas.length && (
                <p className="muted">
                  No strong pairs yet. It needs at least 5 orders with the same two dishes.
                </p>
              )}
            </section>

            <section className="clay pad">
              <header className="row spread">
                <h2>Your combos</h2>
                <Button kind="plain" onClick={() => setCombo({ item_ids: [], names: [] })}>
                  New
                </Button>
              </header>
              <ul className="stack gap">
                {combos.data?.combos.map((c) => (
                  <li key={c.id} className="row spread">
                    <span>
                      <b>{c.name}</b> <span className="num">{rupees(c.price)}</span>
                      <small className="muted block">{c.item_ids.map(name).join(' + ')}</small>
                    </span>
                    <Remove id={c.id} label={c.name} done={refresh} />
                  </li>
                ))}
              </ul>
              {combos.data?.combos.length === 0 && <p className="muted">None yet.</p>}
            </section>

            <section className="clay pad">
              <h2>Last plates</h2>
              <p className="muted">
                Still mostly unsold today. A lower price now beats throwing it away.
              </p>
              <ul className="stack gap">
                {menu.data?.items
                  .filter((i) => i.was)
                  .map((i) => (
                    <li key={i.id} className="row spread">
                      <span>
                        <b>{i.name}</b>{' '}
                        <span className="tag tag-accent">{rupees(i.price)} now</span>
                      </span>
                      <EndDeal item={i} done={refresh} />
                    </li>
                  ))}
                {d.last_plates.map((i) => (
                  <li key={i.item_id} className="row spread">
                    <span>
                      <b>{i.name}</b>
                      <small className="muted block num">
                        {i.left} left, {rupees(i.price)}
                      </small>
                    </span>
                    <Button kind="soft" onClick={() => setDeal(i)}>
                      Lower price
                    </Button>
                  </li>
                ))}
              </ul>
              {!d.last_plates.length && <p className="muted">Nothing is piling up.</p>}
            </section>

            <section className="clay pad wide-card">
              <h2>Tomorrow</h2>
              <p className="muted">
                The same weekday over the last four weeks, newest counting most, plus 10% spare.
              </p>
              {d.forecast.length ? (
                <div className="scroll-x">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Dish</th>
                        <th scope="col">Expected</th>
                        <th scope="col">Suggested stock</th>
                        <th scope="col">Set now</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.forecast.map((f) => (
                        <tr key={f.item_id}>
                          <th scope="row">{f.name}</th>
                          <td className="num">{f.expected}</td>
                          <td className="num">
                            <b>{f.suggested_stock}</b>
                          </td>
                          <td className="num">
                            {f.stock_now}{' '}
                            {f.stock_now > f.suggested_stock * 1.25 && (
                              <span className="tag tag-warn">likely waste</span>
                            )}
                            {f.stock_now < f.suggested_stock * 0.9 && (
                              <span className="tag tag-bad">may run out</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted">Needs at least two weeks of sales.</p>
              )}
            </section>
          </div>
        )}
      </Loaded>
      <Sheet open={!!combo} onClose={() => setCombo(null)} title="New combo">
        {combo && menu.data && (
          <ComboForm
            idea={combo}
            items={menu.data.items}
            canteenId={staff.id}
            done={() => {
              setCombo(null);
              refresh();
            }}
          />
        )}
      </Sheet>
      <Sheet open={!!deal} onClose={() => setDeal(null)} title={deal?.name ?? ''}>
        {deal && (
          <DealForm
            item={deal}
            done={() => {
              setDeal(null);
              refresh();
            }}
          />
        )}
      </Sheet>
    </>
  );
}

function Remove({ id, label, done }) {
  const { run, busy } = useAction(async () => {
    await api(`/combos/${id}`, { method: 'DELETE' });
    toast(`${label} removed`);
    done();
  });
  return (
    <Button kind="plain" busy={busy} onClick={run}>
      Remove
    </Button>
  );
}

function EndDeal({ item, done }) {
  const { run, busy } = useAction(async () => {
    await api(`/menu/${item.id}/deal`, { method: 'DELETE' });
    done();
  });
  return (
    <Button kind="plain" busy={busy} onClick={run}>
      End
    </Button>
  );
}

function ComboForm({ idea, items, canteenId, done }) {
  const [ids, setIds] = useState(idea.item_ids);
  const normal = items.filter((i) => ids.includes(i.id)).reduce((s, i) => s + i.full_price, 0);
  const { run, busy, error } = useAction(async (f) => {
    const body = { name: f.name, price: Math.round(Number(f.price)), item_ids: ids };
    await api(`/canteens/${canteenId}/combos`, { method: 'POST', body });
    toast('Combo is live');
    done();
  });
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      <div className="chips" role="group" aria-label="Dishes">
        {items.map((i) => (
          <button
            type="button"
            key={i.id}
            className="chip"
            aria-pressed={ids.includes(i.id)}
            disabled={!ids.includes(i.id) && ids.length >= 4}
            onClick={() =>
              setIds(ids.includes(i.id) ? ids.filter((x) => x !== i.id) : [...ids, i.id])
            }
          >
            {i.name}
          </button>
        ))}
      </div>
      <Field
        label="Name"
        name="name"
        maxLength={80}
        required
        defaultValue={idea.names.join(' and ')}
      />
      <Field
        label="Combo price (₹)"
        name="price"
        type="number"
        min="1"
        max={Math.max(1, normal - 1)}
        required
        defaultValue={idea.suggested_price}
        hint={normal ? `Separately ${rupees(normal)}` : 'Choose 2 to 4 dishes'}
      />
      <Problem error={error} />
      <Button type="submit" busy={busy} disabled={busy || ids.length < 2}>
        Start selling it
      </Button>
    </form>
  );
}

function DealForm({ item, done }) {
  const { run, busy, error } = useAction(async (f) => {
    const body = { price: Math.round(Number(f.price)), minutes: Number(f.minutes) };
    await api(`/menu/${item.item_id}/deal`, { method: 'POST', body });
    toast(`${item.name} is now ${rupees(body.price)}`);
    done();
  });
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      <p className="muted">Normally {rupees(item.price)}. It goes back by itself.</p>
      <Field
        label="Last-plates price (₹)"
        name="price"
        type="number"
        min="1"
        max={item.price - 1}
        required
        defaultValue={Math.max(1, Math.round((item.price * 0.75) / 5) * 5)}
      />
      <Field as="select" label="For" name="minutes" defaultValue="60">
        <option value="30">30 minutes</option>
        <option value="60">1 hour</option>
        <option value="120">2 hours</option>
        <option value="240">4 hours</option>
      </Field>
      <Problem error={error} />
      <Button type="submit" busy={busy}>
        Lower the price
      </Button>
    </form>
  );
}
