import '../styles/landing.css';
import { useEffect, useState } from 'react';
import { homeOf, useAuth } from '../lib/auth';
import { useConfig } from '../lib/config';
import { calm, useSeen } from '../lib/motion';
import { opensNext } from '../lib/opening';
import { clock, useNow } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { Brand } from '../ui/Brand';
import { Dish } from '../ui/Dish';
import { Icon } from '../ui/Icon';
import { Token } from '../ui/Token';
import { Button } from '../ui/kit';

// The landing page shows the PRODUCT: every picture on it is the app's own component,
// fed with example data. Nothing is drawn just for marketing.

export default function Landing() {
  const { user } = useAuth();
  const { org_name } = useConfig();
  const start = user ? (
    <Button to={homeOf(user)} className="big">
      Open the app
    </Button>
  ) : (
    <Button to="/register" className="big">
      Start ordering
    </Button>
  );
  return (
    <div className="landing">
      <header className="top">
        <Brand to="/welcome" />
        <nav aria-label="Page">
          <a href="#how">How it works</a>
          <a href="#canteens">For canteens</a>
          {!user && (
            <Button to="/login" kind="soft">
              Sign in
            </Button>
          )}
        </nav>
      </header>
      <main id="main">
        <Hero start={start} org={org_name} />
        <How />
        <ForCanteens />
        <Trust />
        <Places org={org_name} />
        <section className="last">
          <h2>The queue moves without you in it.</h2>
          {start}
        </section>
      </main>
      <footer className="foot">
        <span>Interval</span>
        <span className="muted">
          {org_name ? `Running at ${org_name}. ` : ''}Payments are in test mode: no real money moves
          yet.
        </span>
      </footer>
    </div>
  );
}

function Hero({ start, org }) {
  return (
    <section className="hero">
      <div className="hero-copy">
        <h1>Skip the canteen queue.</h1>
        <p className="lede">
          Order and pay from your phone, see exactly how long the kitchen will take, and pick up
          with a code. For college, office and hospital canteens.
        </p>
        <div className="row wrap">
          {start}
          <a className="btn btn-plain" href="#canteens">
            I run a canteen
          </a>
        </div>
        {org && <p className="small muted">Set up for {org}.</p>}
      </div>
      <Showcase />
    </section>
  );
}

const minutes = (n) => new Date(Date.now() + n * 60_000).toISOString();

/** One order, start to finish, on a loop: the token turns yellow when it's ready. */
function Showcase() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (calm()) return setReady(true);
    let on = false;
    const t = setInterval(() => setReady((on = !on)), 3800);
    const first = setTimeout(() => setReady((on = true)), 1400);
    return () => {
      clearInterval(t);
      clearTimeout(first);
    };
  }, []);
  const order = {
    id: 'example',
    token: 42,
    status: ready ? 'READY' : 'PREPARING',
    ready_by: minutes(6),
  };
  return (
    <div className="showcase" aria-label="Example order in the app" role="img">
      <div className="screen">
        <p className="screen-strip">
          <Icon name="clock" size={18} />
          <span>
            <b>{ready ? 'Ready. Show your code' : 'Cooking. About 6 min'}</b>
            <small>2 orders ahead of yours</small>
          </span>
        </p>
        <Token order={order} canteen="Main Canteen" flip={false} />
        <ul className="screen-lines">
          <li>
            <Dish name="Masala Dosa" />
            <span>Masala Dosa</span>
            <b className="num">₹45</b>
          </li>
          <li>
            <Dish name="Filter Coffee" />
            <span>Filter Coffee</span>
            <b className="num">₹15</b>
          </li>
          <li className="screen-paid">
            <span>Paid in the app</span>
            <b className="num">₹55</b>
          </li>
        </ul>
      </div>
      <div className="slip" aria-hidden="true">
        <strong className="num">42</strong>
        <span>
          <b>1</b> Masala Dosa
          <br />
          <b>1</b> Filter Coffee
        </span>
        <i className={ready ? 'done' : ''}>{ready ? 'Ready' : 'Cooking'}</i>
      </div>
    </div>
  );
}

const STEPS = [
  {
    title: 'Order and pay',
    text: 'Pick from the live menu and pay in the app. What you see is what the canteen has: sold-out dishes disappear on their own.',
    art: (
      <div className="mini mini-pay">
        <span className="num">₹55</span>
        <i className="btn btn-main">Pay ₹55</i>
      </div>
    ),
  },
  {
    title: 'Know the real wait',
    text: 'No booked time slots that everyone picks at once. You see the orders ahead of you and an honest ready time, updated as the kitchen works.',
    art: (
      <div className="mini mini-queue">
        <span>
          <b className="num">3</b> ahead
        </span>
        <span>
          ready around <b className="num">11:04</b>
        </span>
      </div>
    ),
  },
  {
    title: 'Show the code',
    text: 'Your phone buzzes when it is ready. Read six digits at the counter and take your food. Nobody else can see your code.',
    art: (
      <div className="mini mini-code num" aria-label="An example code">
        {'481920'.split('').map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
    ),
  },
];

function How() {
  const [ref, seen] = useSeen();
  return (
    <section id="how" ref={ref} className={`how ${seen ? 'seen' : ''}`}>
      <h2 className="title">Three steps, no line.</h2>
      <ol>
        {STEPS.map((s, i) => (
          <li key={s.title} style={{ '--i': i }}>
            {s.art}
            <h3>{s.title}</h3>
            <p>{s.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

const TICKETS = [
  [17, 'late', ['2 Idli', '1 Filter Coffee'], 'Late by 2 min'],
  [18, '', ['1 Masala Dosa'], 'Due 11:02'],
  [19, '', ['1 Poori Bhaji', '2 Tea'], 'Due 11:05'],
];

function ForCanteens() {
  return (
    <section id="canteens" className="kitchen-side">
      <div className="kitchen-copy">
        <h2 className="title">Built for the people behind the counter too.</h2>
        <ul className="kfacts">
          <li>
            <b>Only paid orders reach the kitchen.</b> Nothing is cooked for someone who never
            comes.
          </li>
          <li>
            <b>A limit you set.</b> When the wait passes it, new orders stop until the queue
            shrinks. The rush can't bury you.
          </li>
          <li>
            <b>Refunds without arguments.</b> Cancel before cooking and the money goes back by
            itself, exactly once.
          </li>
          <li>
            <b>Less waste.</b> Tomorrow's stock from four weeks of real sales, and cheaper last
            plates near closing.
          </li>
        </ul>
      </div>
      <div className="board" aria-hidden="true">
        {TICKETS.map(([n, heat, lines, when]) => (
          <div key={n} className={`board-ticket ${heat}`}>
            <header>
              <strong className="num">{n}</strong>
              <small>{when}</small>
            </header>
            <p>
              {lines.map((l) => (
                <span key={l}>{l}</span>
              ))}
            </p>
            <i className="btn btn-main">Start cooking</i>
          </div>
        ))}
      </div>
    </section>
  );
}

function Trust() {
  return (
    <section className="trust">
      <h2 className="title">Fair to both sides, in writing.</h2>
      <dl>
        <div>
          <dt>Cancel before cooking</dt>
          <dd>Full refund, automatically.</dd>
        </div>
        <div>
          <dt>The canteen cancels</dt>
          <dd>Full refund, with their reason.</dd>
        </div>
        <div>
          <dt>Not collected in 30 minutes</dt>
          <dd>No refund. You are told before you pay.</dd>
        </div>
        <div>
          <dt>Your diet and budget</dt>
          <dd>Seen only by you. Staff never see them.</dd>
        </div>
      </dl>
    </section>
  );
}

function Places({ org }) {
  const { data } = useLoad('/canteens');
  const now = useNow(60_000);
  if (!data?.canteens.length) return null;
  return (
    <section className="places">
      <h2 className="title">{org ? `Canteens at ${org}` : 'Canteens'}</h2>
      <ul>
        {data.canteens.map((c) => (
          <li key={c.id}>
            <i className={`lamp ${c.open_now ? 'on' : ''}`} />
            <b>{c.name}</b>
            <span className="muted">{c.description}</span>
            <small>
              {c.open_now ? `Open now, ${clock(now)}` : `Opens ${opensNext(c, now) ?? 'later'}`}
            </small>
          </li>
        ))}
      </ul>
    </section>
  );
}
