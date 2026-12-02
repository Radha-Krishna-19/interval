import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { rupees } from '../lib/format';
import { local, nice } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { Button, Chips, Empty, Field, Loaded, Roll } from '../ui/kit';

const day = (ahead) => local(new Date(Date.now() + ahead * 86_400_000)).date;
const RANGES = {
  today: () => [day(0), day(0)],
  week: () => [day(-6), day(0)],
  month: () => [day(-29), day(0)],
};

export default function Sales() {
  const { user } = useAuth();
  const admin = user.role === 'admin';
  const { data: places } = useLoad(admin ? '/admin/canteens' : '/canteens');
  const [range, setRange] = useState('week');
  const [own, setOwn] = useState(RANGES.week);
  const [canteen, setCanteen] = useState('');
  const [start, end] = range === 'own' ? own : RANGES[range]();
  const query = `start=${start}&end=${end}${canteen ? `&canteen_id=${canteen}` : ''}`;
  const load = useLoad(`/reports/sales?${query}`);
  const nameOf = (id) => places?.canteens.find((c) => c.id === id)?.name ?? id;

  return (
    <>
      <header className="head">
        <h1>Sales</h1>
        {load.data && (
          <Button kind="soft" icon="down" onClick={() => saveCsv(load.data, start, end, nameOf)}>
            Download CSV
          </Button>
        )}
      </header>
      <div className="filters">
        <Chips
          label="Dates"
          value={range}
          onChange={setRange}
          options={[
            ['today', 'Today'],
            ['week', '7 days'],
            ['month', '30 days'],
            ['own', 'Choose'],
          ]}
        />
        {range === 'own' && (
          <div className="row end">
            <Field
              label="From"
              type="date"
              value={own[0]}
              max={own[1]}
              onChange={(e) => e.target.value && setOwn([e.target.value, own[1]])}
            />
            <Field
              label="To"
              type="date"
              value={own[1]}
              min={own[0]}
              onChange={(e) => e.target.value && setOwn([own[0], e.target.value])}
            />
          </div>
        )}
        {admin && places && (
          <select
            className="picker"
            aria-label="Canteen"
            value={canteen}
            onChange={(e) => setCanteen(e.target.value)}
          >
            <option value="">All canteens</option>
            {places.canteens.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <Loaded load={load}>
        {(r) =>
          r.orders === 0 ? (
            <Empty title="No sales in these dates">
              <p>Sales count food that was handed over. No-shows and refunds are listed apart.</p>
            </Empty>
          ) : (
            <div className="dash">
              <Stat label="Revenue" value={r.revenue} format={rupees} />
              <Stat label="Orders collected" value={r.orders} />
              <Stat label="Average order" value={Math.round(r.average)} format={rupees} />
              <Stat
                label={`Refunded (${r.refunds} ${r.refunds === 1 ? 'order' : 'orders'})`}
                value={r.refunded}
                format={rupees}
              />
              <Stat
                label={`Paid, not collected (${r.no_shows})`}
                value={r.no_show_money}
                format={rupees}
              />
              <Hours rows={r.by_hour} />
              <Ranked
                title="Top dishes"
                note="Dish prices before combo savings."
                rows={r.top_items.map((i) => ({
                  key: i.item_id,
                  name: i.name,
                  value: i.revenue,
                  extra: `${i.qty} sold`,
                }))}
              />
              {r.by_canteen.length > 1 && (
                <Ranked
                  title="By canteen"
                  rows={r.by_canteen.map((c) => ({
                    key: c.canteen_id,
                    name: nameOf(c.canteen_id),
                    value: c.revenue,
                    extra: `${c.orders} orders`,
                  }))}
                />
              )}
            </div>
          )
        }
      </Loaded>
    </>
  );
}

const Stat = ({ label, value, format }) => (
  <section className="stat clay pad">
    <h2>{label}</h2>
    <strong className="figure">
      <Roll value={value} format={format} />
    </strong>
  </section>
);

/** One series, so one colour and no legend. Each bar explains itself on hover or focus. */
function Hours({ rows }) {
  const [table, setTable] = useState(false);
  const first = rows[0].hour;
  const last = rows.at(-1).hour;
  const all = Array.from({ length: last - first + 1 }, (_, i) => {
    const hour = first + i; // hours with no sales still take their place
    return rows.find((r) => r.hour === hour) ?? { hour, revenue: 0, orders: 0 };
  });
  const top = Math.max(...all.map((r) => r.revenue));
  const peak = all.find((r) => r.revenue === top);
  const label = (h) => nice(`${String(h).padStart(2, '0')}:00`).replace(':00', '');
  return (
    <section className="clay pad chart">
      <header className="row spread">
        <h2>Revenue by hour ordered</h2>
        <Button kind="plain" onClick={() => setTable(!table)}>
          {table ? 'Show chart' : 'Show table'}
        </Button>
      </header>
      {table ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Hour</th>
              <th scope="col">Orders</th>
              <th scope="col">Revenue</th>
            </tr>
          </thead>
          <tbody>
            {all.map((r) => (
              <tr key={r.hour}>
                <th scope="row">{label(r.hour)}</th>
                <td className="num">{r.orders}</td>
                <td className="num">{rupees(r.revenue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <ol className="hours">
          {all.map((r) => (
            <li
              key={r.hour}
              tabIndex={0}
              aria-label={`${label(r.hour)}: ${rupees(r.revenue)}, ${r.orders} orders`}
            >
              <span className="bar-zone">
                <i style={{ height: `${(r.revenue / top) * 100}%` }}>
                  {r === peak && <b className="num">{rupees(r.revenue)}</b>}
                </i>
              </span>
              <small className="muted">{label(r.hour)}</small>
              <span className="tip" aria-hidden="true">
                <b className="num">{rupees(r.revenue)}</b>
                {r.orders} orders
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Ranked({ title, note, rows }) {
  const top = Math.max(...rows.map((r) => r.value));
  return (
    <section className="clay pad chart">
      <h2>{title}</h2>
      {note && <p className="muted small">{note}</p>}
      <ol className="ranked">
        {rows.map((r) => (
          <li key={r.key}>
            <span className="row spread">
              <span>{r.name}</span>
              <span className="num">
                <b>{rupees(r.value)}</b> <small className="muted">{r.extra}</small>
              </span>
            </span>
            <i style={{ width: `${(r.value / top) * 100}%` }} />
          </li>
        ))}
      </ol>
    </section>
  );
}

// A cell starting with = + - @ would run as a formula in Excel, and dish names are typed by people.
export const csvCell = (v) => {
  const text = String(v);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};

function saveCsv(r, start, end, nameOf) {
  const rows = [
    ['Interval sales', `${start} to ${end}`],
    ['Orders', r.orders],
    ['Revenue', r.revenue],
    [],
    ['Dish', 'Sold', 'Before combo savings'],
    ...r.top_items.map((i) => [i.name, i.qty, i.revenue]),
    [],
    ['Hour', 'Orders', 'Revenue'],
    ...r.by_hour.map((h) => [h.hour, h.orders, h.revenue]),
    [],
    ['Canteen', 'Orders', 'Revenue'],
    ...r.by_canteen.map((c) => [nameOf(c.canteen_id), c.orders, c.revenue]),
  ];
  const text = '﻿' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `interval-sales-${start}-to-${end}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
