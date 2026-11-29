import { useDeferredValue, useMemo, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useCart } from '../lib/cart';
import { putOnPlate } from '../lib/plate';
import { useConfig } from '../lib/config';
import { avoided, profileOf, sections, suits } from '../lib/food';
import { rupees } from '../lib/format';
import { describeBreak, nextBreak, opensNext } from '../lib/interval';
import { useSpin } from '../lib/motion';
import { setPrefs, usePrefs } from '../lib/prefs';
import { disk } from '../lib/store';
import { minutesUntil, span, useNow } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { Dish } from '../ui/Dish';
import { Icon } from '../ui/Icon';
import {
  Button,
  Empty,
  FoodMark,
  Loaded,
  Problem,
  Sheet,
  Skeleton,
  Stepper,
  useAction,
} from '../ui/kit';

export const Picture = ({ item, ...rest }) =>
  item.image_url ? (
    <img className="dish photo" src={item.image_url} alt="" loading="lazy" {...rest} />
  ) : (
    <Dish name={item.name} category={item.category} {...rest} />
  );

export const Price = ({ item }) => (
  <span className="price num">
    {item.was && (
      <s>
        <span className="sr">Normally </span>
        {rupees(item.was)}
      </s>
    )}{' '}
    {rupees(item.price)}
  </span>
);

export function Menu() {
  const { canteenId } = useParams();
  const load = useLoad('/canteens', { every: 60_000 });
  return (
    <Loaded load={load} skeleton={<Skeleton n={4} />}>
      {({ canteens }) => {
        if (!canteens.length)
          return <Empty title="No canteens yet">They appear here once they are set up.</Empty>;
        const here = canteens.find((c) => c.id === canteenId);
        if (here) return <CanteenMenu key={here.id} canteen={here} canteens={canteens} />;
        const last = disk.read('iv_last_canteen', null);
        const first =
          canteens.find((c) => c.id === last) ?? canteens.find((c) => c.open_now) ?? canteens[0];
        return <Navigate to={`/menu/${first.id}`} replace />;
      }}
    </Loaded>
  );
}

function CanteenMenu({ canteen, canteens }) {
  const { user } = useAuth();
  const { favourites } = usePrefs();
  const profile = profileOf(user);
  const menu = useLoad(`/canteens/${canteen.id}/menu`, { every: 45_000 });
  const combos = useLoad(`/canteens/${canteen.id}/combos`);
  const past = useLoad('/orders/mine');
  const [find, setFind] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [open, setOpen] = useState(null); // the dish whose details are showing
  const [help, setHelp] = useState(false);
  const text = useDeferredValue(find.trim().toLowerCase());

  const items = menu.data?.items;
  const view = useMemo(() => {
    if (!items) return null;
    const fine = items.filter((i) => suits(i, profile));
    const shown = (showAll ? items : fine).filter(
      (i) => !text || `${i.name} ${i.category} ${i.description}`.toLowerCase().includes(text),
    );
    const counts = {};
    for (const o of past.data?.orders ?? [])
      if (o.canteen_id === canteen.id && o.status === 'COLLECTED')
        for (const l of o.items) counts[l.item_id] = (counts[l.item_id] ?? 0) + 1;
    const usual = fine
      .filter((i) => counts[i.id] > 1 && !i.sold_out)
      .sort((a, b) => counts[b.id] - counts[a.id])
      .slice(0, 3);
    return {
      shown,
      usual,
      hidden: items.length - fine.length,
      deals: fine.filter((i) => i.was && !i.sold_out),
      loved: fine.filter((i) => favourites.includes(i.id)),
    };
  }, [items, profile, showAll, text, past.data, canteen.id, favourites]);

  disk.write('iv_last_canteen', canteen.id);
  const dish = open && items?.find((i) => i.id === open);
  return (
    <>
      <BreakStrip breaks={user.breaks} />
      <nav className="chips scroll" aria-label="Canteens">
        {canteens.map((c) => (
          <Link
            key={c.id}
            to={`/menu/${c.id}`}
            className="chip"
            aria-current={c.id === canteen.id ? 'page' : undefined}
          >
            <i className={`lamp ${c.open_now ? 'on' : ''}`} />
            {c.name}
          </Link>
        ))}
      </nav>
      <header className="canteen-head">
        <div>
          <h1>{canteen.name}</h1>
          <p className="muted">{canteen.description}</p>
        </div>
        <OpenState canteen={canteen} />
      </header>
      <div className="tools">
        <label className="search">
          <Icon name="search" size={20} />
          <span className="sr">Search this menu</span>
          <input
            type="search"
            placeholder="Search dosa, rice, tea"
            value={find}
            onChange={(e) => setFind(e.target.value)}
          />
        </label>
        <Button kind="soft" icon="bulb" onClick={() => setHelp(true)}>
          Help me choose
        </Button>
      </div>

      <Loaded load={menu} skeleton={<Skeleton n={4} className="tiles" />}>
        {() => (
          <>
            {!text && (
              <>
                <Row title="Your usual" items={view.usual} onOpen={setOpen} />
                <Row
                  title="Last plates"
                  note="Cheaper now, so nothing is thrown away."
                  items={view.deals}
                  onOpen={setOpen}
                />
                {combos.data && (
                  <Combos combos={combos.data.combos} items={items} profile={profile} />
                )}
                <Row title="Favourites" items={view.loved} onOpen={setOpen} />
              </>
            )}
            {sections(view.shown).map(([name, list]) => (
              <section key={name} className="menu-section">
                <h2>{name}</h2>
                <ul className="tiles">
                  {list.map((i, n) => (
                    <Tile
                      key={i.id}
                      item={i}
                      profile={profile}
                      wide={n === 0 && list.length % 2 === 1}
                      onOpen={() => setOpen(i.id)}
                    />
                  ))}
                </ul>
              </section>
            ))}
            {!view.shown.length && (
              <Empty
                art={<Dish name="Plate" category="none" />}
                title={text ? 'Nothing matches that' : 'Nothing here fits your choices'}
              >
                <p>{text ? 'Try a shorter word.' : 'Change your food choices under You.'}</p>
              </Empty>
            )}
            {view.hidden > 0 && (
              <p className="center">
                <Button kind="plain" onClick={() => setShowAll(!showAll)}>
                  {showAll
                    ? 'Hide dishes I avoid'
                    : `Show ${view.hidden} hidden by your food choices`}
                </Button>
              </p>
            )}
          </>
        )}
      </Loaded>

      <Sheet open={!!dish} onClose={() => setOpen(null)} title={dish?.name ?? ''}>
        {dish && <Details item={dish} profile={profile} />}
      </Sheet>
      <Sheet open={help} onClose={() => setHelp(false)} title="Help me choose">
        {help && (
          <Helper
            onPick={(i) => {
              setHelp(false);
              setOpen(i.item_id);
            }}
            canteenId={canteen.id}
          />
        )}
      </Sheet>
    </>
  );
}

/** Two bars (classes) with the plate travelling through the gap: the logo, telling the time. */
function BreakStrip({ breaks }) {
  const now = useNow();
  const b = nextBreak(breaks ?? [], now);
  if (!b)
    return (
      <Link to="/me#breaks" viewTransition className="strip strip-new">
        <Icon name="calendar" />
        <span>
          <b>When is your interval?</b>
          <small>Save your breaks and pickup times choose themselves.</small>
        </span>
        <Icon name="next" size={20} />
      </Link>
    );
  const length = b.on ? b.wait * -1 + b.left : 1;
  const done = b.on ? 1 - b.left / length : 0;
  return (
    <div className={`strip ${b.on ? 'on' : ''}`}>
      <span className="strip-art" style={{ '--done': done }} aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span>
        <b>{b.on ? `Interval now: ${span(b.left)} left` : `Interval in ${span(b.wait)}`}</b>
        <small>{describeBreak(b)}</small>
      </span>
    </div>
  );
}

function OpenState({ canteen }) {
  const now = useNow(60_000);
  if (canteen.orders_paused) return <span className="tag tag-warn">Orders paused</span>;
  if (canteen.open_now) return <span className="tag tag-good">Open now</span>;
  const next = opensNext(canteen, now);
  return <span className="tag">{next ? `Opens ${next}` : 'Closed'}</span>;
}

function Row({ title, note, items, onOpen }) {
  if (!items.length) return null;
  return (
    <section className="menu-section">
      <h2>{title}</h2>
      {note && <p className="muted small">{note}</p>}
      <ul className="strip-row">
        {items.map((i) => (
          <Tile key={i.id} item={i} onOpen={() => onOpen(i.id)} small />
        ))}
      </ul>
    </section>
  );
}

function Add({ item }) {
  const qty = useCart().lines[item.id]?.qty ?? 0;
  if (item.sold_out) return <span className="tag">Sold out</span>;
  if (!qty)
    return (
      <button
        type="button"
        className="add"
        aria-label={`Add ${item.name}`}
        onClick={(e) => putOnPlate(item, 1, e.currentTarget)}
      >
        <Icon name="plus" size={20} />
      </button>
    );
  return (
    <Stepper
      compact
      name={item.name}
      value={qty}
      onChange={(n, e) => putOnPlate(item, n, e.currentTarget)}
    />
  );
}

function Tile({ item, profile, wide, small, onOpen }) {
  const bad = profile ? avoided(item, profile) : [];
  const few = item.stock_left !== null && item.stock_left <= 8 && !item.sold_out;
  return (
    <li
      className={`tile clay ${wide ? 'wide' : ''} ${small ? 'small-tile' : ''} ${item.sold_out ? 'gone' : ''}`}
    >
      <button type="button" className="tile-open" onClick={onOpen}>
        <span className="tile-art">
          <Picture item={item} />
        </span>
        <span className="tile-name">
          <FoodMark type={item.food_type} />
          <b>{item.name}</b>
        </span>
        <span className="tile-facts small muted">
          {item.rating && (
            <span className="stars">
              <Icon name="star" size={15} fill /> {item.rating}
            </span>
          )}
          {few && <span className="few">{item.stock_left} left</span>}
          {bad.length > 0 && <span className="bad">Contains {bad.join(', ')}</span>}
        </span>
      </button>
      <span className="tile-buy">
        <Price item={item} />
        <Add item={item} />
      </span>
    </li>
  );
}

function Combos({ combos, items, profile }) {
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const ok = combos.filter((c) => c.item_ids.every((id) => byId[id] && suits(byId[id], profile)));
  if (!ok.length) return null;
  const add = (c, from) => {
    const have = c.item_ids.map((id) => [byId[id], id]);
    for (const [item] of have) putOnPlate(item, '+1', from);
  };
  return (
    <section className="menu-section">
      <h2>Combos</h2>
      <p className="muted small">The saving is taken off by itself when both are on your plate.</p>
      <ul className="strip-row">
        {ok.map((c) => (
          <li key={c.id} className="combo clay">
            <span className="combo-art">
              {c.item_ids.slice(0, 3).map((id) => (
                <Picture key={id} item={byId[id]} />
              ))}
            </span>
            <b>{c.name}</b>
            <span className="small muted">{c.item_ids.map((id) => byId[id].name).join(' + ')}</span>
            <span className="tile-buy">
              <span>
                <span className="price num">{rupees(c.price)}</span>{' '}
                <span className="tag tag-good">Save {rupees(c.saves)}</span>
              </span>
              <button
                type="button"
                className="add"
                aria-label={`Add ${c.name}`}
                onClick={(e) => add(c, e.currentTarget)}
              >
                <Icon name="plus" size={20} />
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Details({ item, profile }) {
  const { favourites } = usePrefs();
  const spin = useSpin();
  const now = useNow();
  const loved = favourites.includes(item.id);
  const bad = avoided(item, profile);
  const n = item.nutrition;
  const facts = n && [
    ['Protein', `${n.protein} g`],
    ['Fibre', `${n.fiber} g`],
    ['Carbs', `${n.carbs} g`],
    ...(profile.show_calories ? [['Energy', `${n.calories} kcal`]] : []),
  ];
  return (
    <div className="details stack">
      <div className="details-art tile">
        <span ref={spin} className="spin">
          <Picture item={item} />
        </span>
      </div>
      <p className="row wrap">
        <FoodMark type={item.food_type} />
        <Price item={item} />
        {item.was && (
          <span className="tag tag-accent">
            Last plates, {span(Math.max(1, minutesUntil(item.deal_until, now)))} left
          </span>
        )}
        {item.rating && (
          <span className="tag">
            <Icon name="star" size={15} fill /> {item.rating} from {item.rating_count}
          </span>
        )}
      </p>
      {item.description && <p>{item.description}</p>}
      {bad.length > 0 && (
        <p className="problem">You avoid {bad.join(' and ')}, and this contains it.</p>
      )}
      {facts && (
        <dl className="facts">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd className="num">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="small muted">
        {item.allergens.length ? `Contains ${item.allergens.join(', ')}. ` : ''}
        Serious allergy? Ask at the counter too: kitchens share pans.
      </p>
      <div className="row spread details-buy">
        <button
          type="button"
          className={`round heart ${loved ? 'on' : ''}`}
          aria-pressed={loved}
          aria-label="Favourite"
          onClick={() =>
            setPrefs({
              favourites: loved
                ? favourites.filter((id) => id !== item.id)
                : [...favourites, item.id],
            })
          }
        >
          <Icon name="heart" fill={loved} />
        </button>
        <Add item={item} />
      </div>
    </div>
  );
}

function Helper({ canteenId, onPick }) {
  const { ai } = useConfig();
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState(null);
  const { run, busy, error } = useAction(async (said) => {
    setText(said);
    setAnswer(
      await api('/assistant/mood', { method: 'POST', body: { text: said, canteen_id: canteenId } }),
    );
  });
  return (
    <div className="stack">
      <p className="muted">
        How are you feeling, or what do you need? Only dishes you can eat and buy now are suggested.
      </p>
      <div className="chips">
        {['Tired', 'Exam stress', 'After the gym', 'Have a cold', 'Upset stomach'].map((t) => (
          <button type="button" key={t} className="chip" onClick={() => run(t)}>
            {t}
          </button>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) run(text.trim());
        }}
      >
        <label className="search grow">
          <span className="sr">Describe it</span>
          <input
            value={text}
            maxLength={200}
            placeholder="Something light under ₹50"
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <Button type="submit" busy={busy}>
          Ask
        </Button>
      </form>
      <Problem error={error} />
      {answer && (
        <div className="stack answer" key={answer.tip}>
          <p>{answer.tip}</p>
          <ul className="stack">
            {answer.items.map((i, n) => (
              <li key={i.item_id} style={{ '--i': n }}>
                <button type="button" className="pick clay" onClick={() => onPick(i)}>
                  <Dish name={i.name} />
                  <span>
                    <b>{i.name}</b>
                    <small className="muted">{i.why}</small>
                  </span>
                  <Icon name="next" size={20} />
                </button>
              </li>
            ))}
          </ul>
          {!answer.items.length && <p className="muted">Nothing suitable is left right now.</p>}
          <p className="small muted">{answer.note}</p>
        </div>
      )}
      <p className="small muted">
        {ai
          ? 'Uses an AI model. It sees your words and the menu, never your name. Please leave out private health details.'
          : 'Fixed rules, not AI.'}
      </p>
    </div>
  );
}
