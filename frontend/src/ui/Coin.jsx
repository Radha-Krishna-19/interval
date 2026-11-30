// The 3D token for one order. Any problem, or no 3D: the paper ticket is shown instead.
import { useEffect, useRef, useState } from 'react';
import { STATUS } from '../lib/format';
import { can3d } from '../lib/three';
import { clock } from '../lib/time';
import { Token } from './Token';
import '../styles/counter.css';

const DONE = ['CANCELLED', 'EXPIRED'];

export function Coin(props) {
  const { order, canteen } = props;
  // An order that was already over when you opened it is just a record: paper.
  const [paper, setPaper] = useState(
    () => !can3d() || [...DONE, 'COLLECTED'].includes(order.status),
  );
  const [back, setBack] = useState(false);
  const [lit, setLit] = useState(false);
  const view = useRef(null);
  const coin = useRef(null);
  const was = useRef(order.status);
  const ready = order.status === 'READY' && !!order.pickup_code;

  useEffect(() => {
    if (paper) return;
    let gone = false;
    import('../counter/engine')
      .then(({ createCoin }) =>
        gone
          ? null
          : createCoin({
              view: view.current,
              on: { lost: () => setPaper(true), gone: () => setPaper(true) },
            }),
      )
      .then((made) => {
        if (gone) return made?.dispose();
        coin.current = made;
        setLit(true);
      })
      .catch(() => !gone && setPaper(true));
    return () => {
      gone = true;
      coin.current?.dispose();
      coin.current = null;
    };
  }, [paper]);

  useEffect(() => {
    if (!lit || !coin.current) return;
    const c = coin.current;
    const changed = was.current !== order.status;
    was.current = order.status;
    if (DONE.includes(order.status)) return setPaper(true);
    if (order.status === 'COLLECTED') return c.crumble();
    c.stamp({
      number: order.token,
      place: canteen,
      status: order.status === 'READY' ? 'READY' : STATUS[order.status],
      code: ready ? order.pickup_code : null,
    });
    if (changed) c.spin(order.status === 'READY' ? 22 : 9); // news: it spins, then rests on the front
    if (!ready) setBack(false);
  }, [lit, order.status, order.token, order.pickup_code, canteen, ready]);
  useEffect(() => {
    coin.current?.show(back && ready ? 'back' : 'front');
  }, [back, ready, lit]);

  if (paper) return <Token {...props} />;
  const facts = `Token ${order.token}, ${canteen}, ${clock(order.slot_start)}. ${STATUS[order.status]}.`;
  // The box stays the same element whatever the status: the 3D canvas lives inside it.
  return (
    <>
      <div className="coin" ref={view} {...(!ready && { role: 'img', 'aria-label': facts })}>
        {ready && (
          <button
            type="button"
            className="coin-key"
            aria-expanded={back}
            onClick={(e) => {
              if (e.detail !== 0 && coin.current?.wasDrag) return;
              coin.current?.spin(6);
              setBack(!back);
            }}
          >
            <span className="sr">
              {back ? `Your code: ${[...order.pickup_code].join(' ')}` : `Tap for code. ${facts}`}
            </span>
          </button>
        )}
      </div>
      {ready && (
        <p className="center muted">
          {back ? 'Say this code at the counter' : 'Tap it for your code'}
        </p>
      )}
    </>
  );
}
