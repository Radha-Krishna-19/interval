import { useLoad } from '../lib/useLoad';
import { Loaded } from '../ui/kit';

const STAGES = [
  ['PAYING', 'Paying'],
  ['PLACED', 'Waiting for a cook'],
  ['PREPARING', 'Cooking'],
  ['READY', 'Ready to collect'],
];

/** "Is everything alright right now?" Updates itself; shows what needs a person, in plain words. */
export default function Status() {
  const load = useLoad('/status', { every: 15_000 });
  return (
    <>
      <header className="head">
        <div>
          <h1>Status</h1>
          <p className="muted">Updates every 15 seconds.</p>
        </div>
      </header>
      <Loaded load={load}>{(d) => <Board data={d} />}</Loaded>
    </>
  );
}

export function Board({ data }) {
  const time = new Date(data.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="dash">
      {data.refunds_pending > 0 && (
        <section className="clay pad wide-card status-alert" role="alert">
          <h2>Refunds waiting</h2>
          <p>
            <strong className="figure num">{data.refunds_pending}</strong> refund
            {data.refunds_pending === 1 ? ' is' : 's are'} not finished yet. If this stays for more
            than 15 minutes, the payment service may be down.
          </p>
        </section>
      )}
      {data.canteens.map((c) => (
        <section key={c.id} className="clay pad wide-card status-card">
          <h2>{c.name}</h2>
          {c.attention.length ? (
            <ul className="status-alert" role="alert">
              {c.attention.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : (
            <p className="status-ok">All clear</p>
          )}
          <dl className="status-stages">
            {STAGES.map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd className="num">{c.stages[key]}</dd>
              </div>
            ))}
          </dl>
          <p className="muted">
            {c.on_time_share === null
              ? 'Not enough finished orders this week to judge the ready-time promises.'
              : `${Math.round(c.on_time_share * 100)}% of this week's orders were ready inside their promised range.`}
          </p>
        </section>
      ))}
      <p className="muted">Checked at {time}</p>
    </div>
  );
}
