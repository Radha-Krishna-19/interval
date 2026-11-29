import { useState } from 'react';
import { api } from '../lib/api';
import { ALLERGENS, rupees } from '../lib/format';
import { sections } from '../lib/food';
import { CanteenPicker, useStaffCanteen } from '../lib/staff';
import { useLoad } from '../lib/useLoad';
import { Dish } from '../ui/Dish';
import { Icon } from '../ui/Icon';
import { Picture } from '../ui/Picture';
import {
  Button,
  Chips,
  Empty,
  Field,
  FoodMark,
  Loaded,
  Problem,
  Sheet,
  fieldError,
  toast,
  useAction,
} from '../ui/kit';

const NUTRITION = [
  ['calories', 'Energy (kcal)'],
  ['protein', 'Protein (g)'],
  ['carbs', 'Carbs (g)'],
  ['fat', 'Fat (g)'],
  ['fiber', 'Fibre (g)'],
];

export default function ManageMenu() {
  const staff = useStaffCanteen();
  const load = useLoad(staff.id && `/canteens/${staff.id}/menu`);
  const [edit, setEdit] = useState(null); // a dish, or {} for a new one
  return (
    <>
      <header className="head">
        <div className="row wrap">
          <h1>Menu</h1>
          <CanteenPicker staff={staff} />
        </div>
        <Button icon="plus" onClick={() => setEdit({})}>
          Add a dish
        </Button>
      </header>
      <Loaded load={load}>
        {({ items }) =>
          items.length ? (
            sections(items).map(([name, list]) => (
              <section key={name} className="menu-section">
                <h2>{name}</h2>
                <ul className="edit-list">
                  {list.map((i) => (
                    <li key={i.id} className="clay">
                      <button type="button" className="edit-row" onClick={() => setEdit(i)}>
                        <Picture item={i} />
                        <span className="grow">
                          <span className="row">
                            <FoodMark type={i.food_type} />
                            <b>{i.name}</b>
                          </span>
                          <small className="muted">
                            {i.daily_stock === null ? 'No daily limit' : `${i.daily_stock} a day`}
                            {!i.available && ', off the menu'}
                          </small>
                        </span>
                        <b className="num">{rupees(i.full_price)}</b>
                        <Icon name="edit" size={20} />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          ) : (
            <Empty art={<Dish name="Full Meals" />} title="No dishes yet">
              <p>Add the first one and it appears in the app at once.</p>
            </Empty>
          )
        }
      </Loaded>
      <Sheet
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? 'Edit dish' : 'New dish'}
      >
        {edit && (
          <DishForm
            key={edit.id ?? 'new'}
            dish={edit}
            canteenId={staff.id}
            categories={[...new Set(load.data?.items.map((i) => i.category))]}
            done={() => {
              setEdit(null);
              load.reload();
            }}
          />
        )}
      </Sheet>
    </>
  );
}

function DishForm({ dish, canteenId, categories, done }) {
  const [name, setName] = useState(dish.name ?? '');
  const [category, setCategory] = useState(dish.category ?? '');
  const [type, setType] = useState(dish.food_type ?? 'veg');
  const [has, setHas] = useState(dish.allergens ?? []);
  const { run, busy, error } = useAction(async (f) => {
    const filled = NUTRITION.filter(([k]) => f[k] !== '');
    const body = {
      name,
      category,
      food_type: type,
      allergens: has,
      description: f.description,
      price: Math.round(Number(f.price)),
      prep_minutes: Math.round(Number(f.prep_minutes)),
      daily_stock: f.daily_stock === '' ? null : Math.round(Number(f.daily_stock)),
      image_url: f.image_url || null,
      // all five numbers or none: half a label would mislead
      nutrition:
        filled.length === NUTRITION.length
          ? Object.fromEntries(filled.map(([k]) => [k, Number(f[k])]))
          : null,
    };
    if (dish.id) await api(`/menu/${dish.id}`, { method: 'PATCH', body });
    else await api(`/canteens/${canteenId}/menu`, { method: 'POST', body });
    toast(dish.id ? 'Saved' : `${name} is on the menu`);
    done();
  });
  const remove = useAction(async () => {
    await api(`/menu/${dish.id}`, { method: 'DELETE' });
    toast(`${dish.name} removed`);
    done();
  });
  const [sure, setSure] = useState(false);
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      <div className="row">
        <Dish name={name || 'x'} category={category} className="form-dish" />
        <p className="muted small">
          {dish.image_url
            ? 'Your photo is shown in the app.'
            : 'Drawn from the name. Add a photo link below to use a real photo instead.'}
        </p>
      </div>
      <Field
        label="Name"
        value={name}
        maxLength={80}
        required
        onChange={(e) => setName(e.target.value)}
        error={fieldError(error, 'name')}
      />
      <Field
        label="Section"
        value={category}
        maxLength={80}
        required
        list="sections"
        onChange={(e) => setCategory(e.target.value)}
        error={fieldError(error, 'category')}
      />
      <datalist id="sections">
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <Field
        as="textarea"
        label="Description"
        name="description"
        maxLength={300}
        defaultValue={dish.description}
      />
      <div className="two">
        <Field
          label="Price (₹)"
          name="price"
          type="number"
          min="1"
          max="100000"
          required
          defaultValue={dish.full_price}
          error={fieldError(error, 'price')}
        />
        <Field
          label="Made per day"
          name="daily_stock"
          type="number"
          min="0"
          max="10000"
          placeholder="No limit"
          defaultValue={dish.daily_stock ?? ''}
        />
      </div>
      <Field
        label="Minutes to cook"
        name="prep_minutes"
        type="number"
        min="0"
        max="180"
        required
        defaultValue={dish.prep_minutes ?? 10}
      />
      <Chips
        label="Type"
        value={type}
        onChange={setType}
        options={[
          ['veg', 'Veg'],
          ['egg', 'Egg'],
          ['non-veg', 'Non-veg'],
        ]}
      />
      <div>
        <p>Contains</p>
        <div className="chips" role="group" aria-label="Contains">
          {ALLERGENS.map((a) => (
            <button
              key={a}
              type="button"
              className="chip"
              aria-pressed={has.includes(a)}
              onClick={() => setHas(has.includes(a) ? has.filter((x) => x !== a) : [...has, a])}
            >
              {a}
            </button>
          ))}
        </div>
      </div>
      <details open={!!dish.nutrition}>
        <summary>Nutrition (optional, fill in all five)</summary>
        <div className="two gap">
          {NUTRITION.map(([k, label]) => (
            <Field
              key={k}
              label={label}
              name={k}
              type="number"
              min="0"
              max="5000"
              step="0.1"
              defaultValue={dish.nutrition?.[k] ?? ''}
            />
          ))}
        </div>
      </details>
      <Field
        label="Photo link (https)"
        name="image_url"
        type="url"
        defaultValue={dish.image_url ?? ''}
        error={fieldError(error, 'image_url')}
      />
      <Problem error={error ?? remove.error} />
      <Button type="submit" busy={busy}>
        {dish.id ? 'Save' : 'Add to menu'}
      </Button>
      {dish.id &&
        (sure ? (
          <Button kind="bad" busy={remove.busy} onClick={remove.run}>
            Yes, remove {dish.name}
          </Button>
        ) : (
          <Button kind="plain" icon="trash" onClick={() => setSure(true)}>
            Remove from menu
          </Button>
        ))}
    </form>
  );
}
