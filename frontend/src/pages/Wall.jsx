import '../styles/staff.css';
import { useParams } from 'react-router';
import { clock, useNow } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { Logo } from '../ui/Icon';
import { Loaded } from '../ui/kit';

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
            <section className="wall-ready">
              <h1>Ready</h1>
              <ul>
                {ready.map((t) => (
                  <li key={t} className="num">
                    {t}
                  </li>
                ))}
              </ul>
              {!ready.length && <p>Nothing yet</p>}
            </section>
            <section>
              <h2>Cooking</h2>
              <ul>
                {preparing.map((t) => (
                  <li key={t} className="num">
                    {t}
                  </li>
                ))}
              </ul>
              {!preparing.length && <p>Nothing on the stove</p>}
            </section>
          </div>
        )}
      </Loaded>
    </main>
  );
}
