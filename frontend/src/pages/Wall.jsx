import '../styles/staff.css';
import { useParams } from 'react-router';
import { clock, useNow } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { Logo } from '../ui/Icon';
import { Loaded } from '../ui/kit';

/** One printed token, the same paper stub students hold on their phones. */
const Stub = ({ n, ready }) => (
  <li className={`stub${ready ? ' stub-ready' : ''}`}>
    <span className="num">{n}</span>
  </li>
);

/** For a TV above the counter: token numbers only, nothing about people. */
export default function Wall() {
  const { canteenId } = useParams();
  const now = useNow(1000);
  const load = useLoad(`/canteens/${canteenId}/now`, { every: 5000 });
  const { data } = useLoad('/canteens');
  const name = data?.canteens.find((c) => c.id === canteenId)?.name ?? '';
  return (
    <main className="wall" id="main">
      <header className="row spread">
        <p className="row">
          <Logo size={44} open /> <b>{name}</b>
        </p>
        <time className="num">{clock(now)}</time>
      </header>
      <Loaded load={load}>
        {({ ready, preparing }) => (
          <div className="wall-cols">
            <section className="wall-ready" aria-live="polite">
              <h1>
                Ready <span className="wall-count num">{ready.length}</span>
              </h1>
              <ul>
                {ready.map((t) => (
                  <Stub key={t} n={t} ready />
                ))}
              </ul>
              {!ready.length && <p className="wall-empty">Nothing waiting at the counter</p>}
            </section>
            <section className="wall-cooking">
              <h2>
                Cooking <span className="wall-count num">{preparing.length}</span>
              </h2>
              <ul>
                {preparing.map((t) => (
                  <Stub key={t} n={t} />
                ))}
              </ul>
              {!preparing.length && <p className="wall-empty">Nothing on the stove</p>}
            </section>
          </div>
        )}
      </Loaded>
      <footer className="wall-foot">Show your 6-digit code at the counter to collect.</footer>
    </main>
  );
}
