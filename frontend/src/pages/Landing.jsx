import '../styles/landing.css';
import { useState } from 'react';
import { homeOf, useAuth } from '../lib/auth';
import { useConfig } from '../lib/config';
import { opensNext } from '../lib/opening';
import { flyToPlate, useSeen, useSpin } from '../lib/motion';
import { clock, useNow } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { Brand } from '../ui/Brand';
import { Dish } from '../ui/Dish';
import { Icon, Logo } from '../ui/Icon';
import { Token } from '../ui/Token';
import { Button, Roll } from '../ui/kit';

export default function Landing() {
  const { user } = useAuth();
  const { org_name } = useConfig();
  const start = user ? (
    <Button to={homeOf(user)} className="big">
      Open the app
    </Button>
  ) : (
    <Button to="/register" className="big">
      Join {org_name || 'now'}
    </Button>
  );
  return (
    <div className="landing">
      <Hero start={start} signedIn={!!user} />
      <main id="main">
        <TryIt />
        <Day />
        <Kitchens />
        <Canteens />
        <section className="end">
          <Logo size={72} />
          <h2>Next class ends soon.</h2>
          {start}
        </section>
      </main>
      <footer className="foot">
        <span>Interval{org_name && ` at ${org_name}`}</span>
        <span className="muted">Payments are in test mode: no real money moves yet.</span>
      </footer>
    </div>
  );
}

/** Two classes slide apart. The gap between them is the product. */
function Hero({ start, signedIn }) {
  const spin = useSpin();
  return (
    <header className="hero">
      <div className="hero-nav">
        <Brand to="/welcome" />
        {!signedIn && (
          <Button to="/login" kind="soft">
            Sign in
          </Button>
        )}
      </div>
      <div className="stage">
        <div className="block block-a" aria-hidden="true">
          <span>9:00 to 10:50</span>
          <b>Operating Systems</b>
        </div>
        <div className="gap-panel">
          <div className="gap-text">
            <p className="gap-time">10:50 to 11:10</p>
            <h1>Spend the break eating.</h1>
            <p>
              Order and pay before the bell. You see the real queue and an honest ready time, and
              you collect with a code instead of standing in line.
            </p>
            {start}
          </div>
          <div className="gap-art" aria-hidden="true">
            <span ref={spin} className="spin">
              <Dish name="Masala Dosa" />
            </span>
            <Dish name="Filter Coffee" className="side-dish" />
          </div>
        </div>
        <div className="block block-b" aria-hidden="true">
          <span>11:10 to 12:50</span>
          <b>Compiler Design</b>
        </div>
      </div>
    </header>
  );
}

// ---- the real parts of the app, playable without an account ----
const DISHES = [
  ['Idli', 20],
  ['Veg Biryani', 70],
  ['Mango Lassi', 50],
];

function TryIt() {
  const [ref, seen] = useSeen();
  return (
    <section ref={ref} className={`try ${seen ? 'seen' : ''}`} id="try">
      <h2 className="big-title">Three taps. Try them.</h2>
      <div className="try-grid">
        <TapDemo />
        <QueueDemo />
        <TicketDemo />
      </div>
    </section>
  );
}

function TapDemo() {
  const [n, setN] = useState(0);
  const [sum, setSum] = useState(0);
  return (
    <article className="demo clay">
      <h3>Pick your food</h3>
      <ul className="demo-dishes">
        {DISHES.map(([name, price]) => (
          <li key={name} className="tile">
            <Dish name={name} />
            <b>{name}</b>
            <button
              type="button"
              className="add"
              aria-label={`Add ${name}`}
              onClick={(e) => {
                setN(n + 1);
                setSum(sum + price);
                flyToPlate(e.currentTarget.closest('.tile').querySelector('.dish'));
              }}
            >
              <Icon name="plus" size={20} />
            </button>
          </li>
        ))}
      </ul>
      <p className="demo-plate">
        <span data-plate className="platebar-plate">
          <svg viewBox="0 0 48 48" aria-hidden="true">
            <circle cx="24" cy="24" r="22" fill="#c3ccc6" />
            <circle cx="24" cy="24" r="20" fill="#eef2ef" />
            <circle cx="24" cy="24" r="14" fill="#d6ded9" />
          </svg>
          <b>
            <Roll value={n} />
          </b>
        </span>
        <span>
          <Roll value={sum} format={(v) => `₹${v}`} />
        </span>
      </p>
    </article>
  );
}

/** The kitchen's real arithmetic, small enough to play with. */
function QueueDemo() {
  const [ahead, setAhead] = useState(6);
  const lanes = 3;
  const wait = Math.ceil((ahead * 5) / lanes);
  const at = new Date(Date.now() + (wait + 6) * 60_000);
  return (
    <article className="demo clay">
      <h3>See the real wait</h3>
      <p className="demo-queue">
        <strong className="num">{ahead}</strong> orders ahead, {lanes} cooking at once
      </p>
      <input
        type="range"
        min="0"
        max="15"
        value={ahead}
        aria-label="Orders ahead"
        onChange={(e) => setAhead(Number(e.target.value))}
      />
      <p>
        Ready around <b className="num">{clock(at)}</b>
      </p>
      <p className="muted small">
        No booked times that everyone picks at once. When the wait gets too long, the canteen stops
        taking orders instead of making you late for class.
      </p>
    </article>
  );
}

const STEPS = [
  ['PLACED', 'Let the kitchen start'],
  ['PREPARING', 'Mark it ready'],
  ['READY', 'Collect it'],
  ['COLLECTED', 'Order another'],
];

function TicketDemo() {
  const [step, setStep] = useState(0);
  const [slot] = useState(() => new Date(Date.now() + 1_200_000).toISOString());
  const order = {
    id: 'demo',
    token: 42,
    status: STEPS[step][0],
    ready_by: slot,
    ...(step === 2 && { pickup_code: '481920' }),
  };
  return (
    <article className="demo clay">
      <h3>Show the code, take the food</h3>
      <div className="token-wrap">
        <Token order={order} canteen="Example canteen" />
        {step === 3 && (
          <span className="stamp slam" aria-hidden="true">
            Eaten
          </span>
        )}
      </div>
      <Button kind="soft" onClick={() => setStep((step + 1) % 4)}>
        {STEPS[step][1]}
      </Button>
      <p className="muted small">The code is on the back, so nobody reads it over your shoulder.</p>
    </article>
  );
}

// ---- a day that flies towards you as you scroll ----
const DAY = [
  ['9:00', 'Operating Systems'],
  ['10:50', 'Dosa and coffee', 'Ordered in class time. Ready when you walk out.'],
  ['11:10', 'Compiler Design'],
  ['12:50', 'Full meals', 'You see the queue before you pay, so lunch is not a gamble.'],
  ['1:40', 'Networks lab'],
  ['3:20', 'Last plates', 'What is left goes cheaper, instead of in the bin.'],
];

function Day() {
  return (
    <section className="day">
      <h2 className="big-title">Classes stay. Queues go.</h2>
      <ol>
        {DAY.map(([time, name, why]) => (
          <li key={time} className={why ? 'is-gap' : ''}>
            <time>{time}</time>
            <span>
              <b>{name}</b>
              {why && <small>{why}</small>}
            </span>
            {why && <Dish name={name} />}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Kitchens() {
  return (
    <section className="both">
      <h2 className="big-title">Good for the student. Good for the canteen.</h2>
      <div className="both-grid">
        <article className="clay wide-cell">
          <Dish name="Full Meals" />
          <div>
            <h3>Paid means cooked</h3>
            <p>
              The kitchen only sees paid orders, so nothing is cooked for someone who never comes.
              Cancel before cooking starts and every rupee comes back by itself.
            </p>
          </div>
        </article>
        <article className="clay">
          <h3>Savings that are real</h3>
          <p>Combos and last plates come off by themselves, worked out by the server.</p>
        </article>
        <article className="clay">
          <h3>Less waste</h3>
          <p>Tomorrow's stock is worked out from the last four weeks of real sales.</p>
        </article>
        <article className="clay">
          <h3>No double-selling</h3>
          <p>Two people can never buy the last dosa, even in the same second.</p>
        </article>
        <article className="clay">
          <h3>Your food, your code</h3>
          <p>Six digits, five tries, and the kitchen can't see your code.</p>
        </article>
      </div>
    </section>
  );
}

function Canteens() {
  const { data } = useLoad('/canteens');
  const now = useNow(60_000);
  if (!data?.canteens.length) return null;
  return (
    <section className="places">
      <h2 className="big-title">Where you can order</h2>
      <ul>
        {data.canteens.map((c) => (
          <li key={c.id} className="clay">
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
