// One person's food rules, the same ones the server uses (insights.py: suits).
export const NO_RULES = { diet: 'all', monthly_budget: null, ideas: true };
export const profileOf = (user) => ({ ...NO_RULES, ...user?.profile });

const DIETS = { all: ['veg', 'egg', 'non-veg'], egg: ['veg', 'egg'], veg: ['veg'] };

export const suits = (item, p) => DIETS[p.diet].includes(item.food_type);
/** The menu in sections, sold-out dishes last. Sections of one are gathered at the end. */
export function sections(items) {
  const map = new Map();
  for (const i of items) {
    if (!map.has(i.category)) map.set(i.category, []);
    map.get(i.category).push(i);
  }
  const big = [...map].filter(([, list]) => list.length > 1);
  const alone = [...map].filter(([, list]) => list.length === 1).flatMap(([, list]) => list);
  const all = [...big];
  if (alone.length) all.push([big.length ? 'And also' : 'Menu', alone]);
  return all.map(([name, list]) => [
    name,
    [...list].sort((a, b) => Number(a.sold_out) - Number(b.sold_out)),
  ]);
}
