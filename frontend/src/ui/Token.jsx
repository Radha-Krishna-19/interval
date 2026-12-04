// The pickup token: a ticket with two sides. Front: where things are. Back: the code.
// The code stays on the BACK so nobody can read it over your shoulder in the queue.
import { useEffect, useRef, useState } from 'react';
import { clock } from '../lib/time';
import { STATUS } from '../lib/format';

export function Token({ order, canteen, label, big = false, flip = true }) {
  const ready = order.status === 'READY';
  const [back, setBack] = useState(false);
  const was = useRef(order.status);
  const [wipe, setWipe] = useState(false);

  // READY arriving while you watch is the one big moment: turmeric floods the ticket.
  // It doesn't turn over by itself: the code is shown when its owner chooses.
  useEffect(() => {
    const arrived = ready && was.current !== 'READY';
    was.current = order.status;
    if (!ready) setBack(false);
    if (arrived) setWipe(true);
  }, [ready, order.status]);

  const canFlip = flip && ready && order.pickup_code;
  const front = (
    <div className="face front" aria-hidden={back}>
      <i className={`flood ${ready ? 'on' : ''} ${wipe ? 'wipe' : ''}`} />
      <div className="face-in">
        <div className="row spread">
          <span>{canteen}</span>
          <time>{order.status === 'PAYING' ? 'Unpaid' : clock(order.ready_by)}</time>
        </div>
        <strong className="num">{order.token}</strong>
        <div className="row spread">
          <span>{label ?? STATUS[order.status]}</span>
          {canFlip && <span className="turn">Tap for code</span>}
        </div>
      </div>
    </div>
  );
  if (!canFlip) return <div className={`token ${big ? 'big' : ''} s-${order.status}`}>{front}</div>;
  return (
    <button
      type="button"
      className={`token flips ${big ? 'big' : ''} s-READY ${back ? 'turned' : ''}`}
      onClick={() => setBack(!back)}
      aria-expanded={back}
    >
      {front}
      <div className="face rear" aria-hidden={!back}>
        <div className="face-in">
          <span>Say this code at the counter</span>
          {back && <span className="sr">{[...order.pickup_code].join(' ')}</span>}
          <strong className="code num" aria-hidden="true">
            {back ? (
              [...order.pickup_code].map((d, i) => (
                <span key={i} style={{ '--i': i }}>
                  {d}
                </span>
              ))
            ) : (
              <span>••••••</span>
            )}
          </strong>
          <span>Token {order.token}</span>
        </div>
      </div>
    </button>
  );
}

const STEPS = ['PLACED', 'PREPARING', 'READY', 'COLLECTED'];
const NAMES = ['Paid', 'Cooking', 'Ready', 'Collected'];

export function Track({ order }) {
  const at = STEPS.indexOf(order.status);
  if (at < 0) return null;
  const times = Object.fromEntries(order.history.map((h) => [h.status, h.at]));
  return (
    <ol className="track" style={{ '--at': at }}>
      {STEPS.map((s, i) => (
        <li
          key={s}
          className={i < at ? 'done' : i === at ? 'now' : ''}
          aria-current={i === at ? 'step' : undefined}
        >
          <i aria-hidden="true" />
          <b>{NAMES[i]}</b>
          <time>{i <= at && times[s] ? clock(times[s]) : ' '}</time>
        </li>
      ))}
    </ol>
  );
}
