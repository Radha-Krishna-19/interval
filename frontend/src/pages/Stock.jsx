import { useState } from 'react';
import { api } from '../lib/api';
import { CanteenPicker, useStaffCanteen } from '../lib/staff';
import { useLoad } from '../lib/useLoad';
import { Picture } from '../ui/Picture';
import { Button, FoodMark, Loaded, Switch, toast } from '../ui/kit';

/** During service: what's left, what's off, and what was sold at the counter. */
export default function Stock() {
  const staff = useStaffCanteen();
  const load = useLoad(staff.id && `/canteens/${staff.id}/menu`, { every: 30_000 });
  return (
    <>
      <header className="head">
        <div className="row wrap">
          <h1>Stock today</h1>
          <CanteenPicker staff={staff} />
        </div>
      </header>
      <Loaded load={load}>
        {({ items }) => (
          <ul className="stock">
            {items.map((i) => (
              <StockRow key={i.id} item={i} load={load} />
            ))}
          </ul>
        )}
      </Loaded>
    </>
  );
}

function StockRow({ item, load }) {
  const [busy, setBusy] = useState(false);
  const act = async (path, body, done) => {
    setBusy(true);
    try {
      const r = await api(`/menu/${item.id}/${path}`, { method: 'POST', body });
      load.setData({ items: load.data.items.map((i) => (i.id === item.id ? r.item : i)) });
      if (done) toast(done);
    } catch (e) {
      toast(e.message, { kind: 'bad' });
      load.reload();
    } finally {
      setBusy(false);
    }
  };
  const part = item.daily_stock ? item.stock_left / item.daily_stock : 1;
  return (
    <li className={`clay pad stock-row ${item.sold_out ? 'gone' : ''}`}>
      <Picture item={item} />
      <div className="grow">
        <p className="row">
          <FoodMark type={item.food_type} />
          <b>{item.name}</b>
        </p>
        {item.daily_stock === null ? (
          <p className="muted small">No daily limit</p>
        ) : (
          <>
            <p className="muted small num">
              {item.stock_left} of {item.daily_stock} left
            </p>
            <span className={`meter ${part < 0.15 ? 'over' : ''}`} aria-hidden="true">
              <i style={{ scale: `${part} 1` }} />
            </span>
          </>
        )}
      </div>
      {item.daily_stock !== null && (
        <div className="row">
          {[1, 5].map((n) => (
            <Button
              key={n}
              kind="soft"
              busy={busy}
              disabled={busy || item.stock_left < n}
              onClick={() =>
                act('counter-sale', { qty: n }, `${n} ${item.name} sold at the counter`)
              }
              aria-label={`${n} ${item.name} sold at the counter`}
            >
              Sold {n}
            </Button>
          ))}
        </div>
      )}
      <div className="stock-switch">
        <Switch
          label="On the menu"
          checked={item.available}
          disabled={busy}
          onChange={(available) => act('availability', { available })}
        />
      </div>
    </li>
  );
}
