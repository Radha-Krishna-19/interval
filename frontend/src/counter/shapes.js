// Which shape a dish has on the counter. Managers type a name; nobody models food by hand.
// A dish we can't recognise gets a covered pot with its name on the sign: honest, never wrong.

const RULES = [
  [/idli/i, 'idli'],
  [/vada|vadai|doughnut/i, 'ring'],
  [/dosa|uttapam|frankie|wrap|\broll\b/i, 'roll'],
  [/samosa|puff|cutlet|sandwich/i, 'samosa'],
  [/poori|puri\b|chapati|roti|naan|paratha|parotta|bhatura|kulcha/i, 'bread'],
  [/biryani|pulao|\brice\b|meals|thali/i, 'rice'],
  [/pongal|upma|khichdi|poha|kesari|halwa/i, 'mound'],
  [/jamun|laddu|rasgulla|bonda|manchurian|pakora|bajji|chilli chicken|chicken 65/i, 'balls'],
  [/coffee|\btea\b|chai/i, 'cup'],
  [/lassi|juice|buttermilk|shake|milk|soda|lime|sharbat/i, 'glass'],
  [/salad|fruit/i, 'salad'],
  [/chutney|sambar|rasam|\bdal\b|curry|masala|gravy|kurma|paneer|raita|soup/i, 'pot'],
];
const BY_CATEGORY = [
  [/beverage|drink/i, 'glass'],
  [/bread/i, 'bread'],
  [/sweet|dessert/i, 'balls'],
  [/curry|gravy/i, 'pot'],
];

const COLOURS = {
  rice: [
    [/biryani|fried/i, ['#e9c98a', '#d98b3a', '#f5e3b8', '#c96a24']],
    [/lemon|turmeric/i, ['#f6cf45', '#f3c22e', '#fbe08a']],
    [/sambar|bisi|tomato|tamarind|puli/i, ['#c98a4a', '#b87436', '#dba865']],
    [/./, ['#e9e3d4', '#ded6c3', '#f1ece0']],
  ],
  pot: [
    [/makhani|rajma|black/i, ['#6e3a1b', '#4c240e', '#8f5229']],
    [/paneer|butter|tikka|tomato|chicken/i, ['#cf6a26', '#a94a15', '#e49448']],
    [/chutney|raita|curd|kurma/i, ['#e2dcc4', '#cfd0ab', '#eee9d6']],
    [/palak|green|mint/i, ['#5e7d2f', '#3f5a1c', '#7c9a45']],
    [/dal|rasam/i, ['#d9a03a', '#b97a22', '#eabf66']],
    [/./, ['#b85f20', '#8f3d12', '#d98a34']],
  ],
  mound: [
    [/upma|poha/i, ['#e3cf9c', '#cfb477']],
    [/kesari|halwa/i, ['#e58a1f', '#c96c10']],
    [/./, ['#e8c566', '#d6a63c']],
  ],
  balls: [
    [/chilli|manchurian|65/i, ['#8e2f14', '#5f1a0a']],
    [/bonda|pakora|bajji|laddu/i, ['#d08a34', '#a8641c']],
    [/rasgulla/i, ['#eee6d4', '#ddd2ba']],
    [/./, ['#6b2a10', '#45170b']],
  ],
  glass: [
    [/mango|orange/i, ['#f0a828', '#e0901a']],
    [/lime|mint|green/i, ['#b9c765', '#9aad48']],
    [/grape|beet|berry|rose/i, ['#8c2a4a', '#6d1c38']],
    [/./, ['#ece5d3', '#ddd5bf']],
  ],
  salad: [[/./, ['#6f9a3a', '#c5402a', '#e9b13c', '#e9e3c9']]],
};

/** "Idli (2 pcs)" -> 2. Never more than 3: that is what fits. */
export function piecesOf(name) {
  const n = Number(/\((\d+)\s*(?:pcs|pieces)/i.exec(name)?.[1] ?? 1);
  return Math.min(3, Math.max(1, n));
}

export function shapeOf({ name, category }) {
  const hit =
    RULES.find(([re]) => re.test(name)) ?? BY_CATEGORY.find(([re]) => re.test(category ?? ''));
  const kind = hit?.[1] ?? 'covered';
  const colours = COLOURS[kind]?.find(([re]) => re.test(name))[1] ?? null;
  return { kind, colours, pieces: piecesOf(name) };
}

/** How full a pan looks: 1 = untouched today, 0 = nothing. No daily limit = always full. */
export function fullness(item) {
  if (item.sold_out) return 0;
  if (item.stock_left === null || item.stock_left === undefined || !item.daily_stock) return 1;
  return Math.max(0.12, Math.min(1, item.stock_left / item.daily_stock));
}

/** What the sign and the lid say about one dish, for one person. Same rules as the list. */
export function faceOf(item, bad, suited) {
  const base = { id: item.id, name: item.name, category: item.category, price: item.price };
  if (item.sold_out) return { ...base, state: 'out', note: 'sold out', fill: 0 };
  if (!suited)
    return {
      ...base,
      state: 'no',
      note: bad.length ? `has ${bad.join(', ')}` : `${item.food_type}`,
      fill: fullness(item),
    };
  let note = item.category.toLowerCase();
  if (item.was) note = `was ₹${item.was}`;
  else if (item.stock_left !== null && item.stock_left <= 8) note = `${item.stock_left} left`;
  return { ...base, state: 'ok', note, fill: fullness(item) };
}
