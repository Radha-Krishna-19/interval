// Every dish is DRAWN, seen from above on a steel plate. No stock photos of food that isn't ours.
import { memo } from 'react';

/** Same seed, same picture every time (a plain random one would change on each render). */
function dice(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** n things spread evenly over a circle (the sunflower pattern), each nudged a little. */
function scatter(n, radius, seed, draw, cx = 100, cy = 100) {
  const roll = dice(seed);
  return Array.from({ length: n }, (_, i) => {
    const far = radius * Math.sqrt((i + 0.5) / n);
    const way = i * 2.39996 + roll() * 0.5;
    const x = +(cx + far * Math.cos(way)).toFixed(1);
    const y = +(cy + far * Math.sin(way)).toFixed(1);
    return draw(x, y, Math.round(roll() * 360), i, roll);
  });
}

// ---- crockery ----
const Plate = () => (
  <>
    <circle cx="100" cy="105" r="93" fill="#0b1f14" opacity=".12" />
    <circle cx="100" cy="100" r="93" fill="#c3ccc6" />
    <circle cx="100" cy="100" r="89" fill="#e2e8e4" />
    <circle cx="100" cy="100" r="76" fill="#cfd7d2" />
    <circle cx="100" cy="101" r="74" fill="#edf1ee" />
    <path
      d="M22 78A82 82 0 0 1 82 20"
      stroke="#fff"
      strokeWidth="5"
      strokeLinecap="round"
      fill="none"
    />
  </>
);
const Leaf = () => (
  <>
    <path
      d="M14 106C20 46 92 18 186 48c10 60-38 116-104 116-38 0-64-22-68-58Z"
      fill="#0b1f14"
      opacity=".12"
    />
    <path d="M14 100C20 40 92 12 186 42c10 60-38 116-104 116-38 0-64-22-68-58Z" fill="#3f8f4a" />
    <path d="M20 104C70 92 130 74 182 46" stroke="#6bb56a" strokeWidth="4" fill="none" />
    {[50, 80, 110, 140].map((x) => (
      <path
        key={x}
        d={`M${x} ${113 - x * 0.38}q8 26 2 46M${x} ${113 - x * 0.38}q-2-22-16-34`}
        stroke="#357c40"
        strokeWidth="2"
        fill="none"
      />
    ))}
  </>
);
const Bowl = ({ x = 100, y = 100, r = 30, fill, shade = '#0000001f', children }) => (
  <>
    <circle cx={x} cy={y + r * 0.07} r={r} fill="#0b1f14" opacity=".14" />
    <circle cx={x} cy={y} r={r} fill="#b9c3bd" />
    <circle cx={x} cy={y} r={r * 0.92} fill="#dfe6e2" />
    <circle cx={x} cy={y} r={r * 0.8} fill={fill} />
    <path
      d={`M${x - r * 0.8} ${y}a${r * 0.8} ${r * 0.8} 0 0 1 ${r * 1.6} 0a${r * 0.8} ${r * 0.72} 0 0 0 ${-r * 1.6} 0Z`}
      fill={shade}
    />
    {children}
  </>
);
const Glass = ({ fill, top, children }) => (
  <>
    <circle cx="100" cy="106" r="66" fill="#0b1f14" opacity=".12" />
    <circle cx="100" cy="100" r="66" fill="#dbe7e4" />
    <circle cx="100" cy="100" r="60" fill="#f7fbfa" />
    <circle cx="100" cy="100" r="54" fill={fill} />
    <circle cx="96" cy="96" r="46" fill={top} />
    {children}
    <path
      d="M44 84a60 60 0 0 1 30-40"
      stroke="#fff"
      strokeWidth="6"
      strokeLinecap="round"
      fill="none"
    />
  </>
);

// ---- ingredients ----
const grain = (colours) => (x, y, a, i) => (
  <rect
    key={i}
    x={x - 5}
    y={y - 1.7}
    width="10"
    height="3.4"
    rx="1.7"
    fill={colours[i % colours.length]}
    transform={`rotate(${a} ${x} ${y})`}
  />
);
const dot = (r, colours) => (x, y, a, i) => (
  <circle key={i} cx={x} cy={y} r={r} fill={colours[i % colours.length]} />
);
const chunk =
  (w, colours, dark = '#00000022') =>
  (x, y, a, i) => (
    <g key={i} transform={`rotate(${a} ${x} ${y})`}>
      <rect x={x - w / 2} y={y - w / 2 + 2} width={w} height={w} rx={w / 3.2} fill={dark} />
      <rect
        x={x - w / 2}
        y={y - w / 2}
        width={w}
        height={w}
        rx={w / 3.2}
        fill={colours[i % colours.length]}
      />
    </g>
  );
const herb = (x, y, a, i) => (
  <path
    key={i}
    d={`M${x - 6} ${y}q6-7 12 0q-6 7-12 0Z`}
    fill="#3d8b3f"
    transform={`rotate(${a} ${x} ${y})`}
  />
);
const Mound = ({ fill, shade, r = 50 }) => (
  <>
    <circle cx="100" cy="103" r={r} fill={shade} />
    <circle cx="100" cy="100" r={r} fill={fill} />
    <ellipse cx={100 - r * 0.22} cy={100 - r * 0.26} rx={r * 0.5} ry={r * 0.4} fill="#ffffff40" />
  </>
);
const Curry = ({ fill, swirl, bits }) => (
  <Bowl r={74} fill={fill}>
    {bits}
    {swirl && (
      <path
        d="M70 108c10-26 44-30 54-8 7 17-14 29-28 20-9-6-5-18 5-17"
        stroke={swirl}
        strokeWidth="6"
        strokeLinecap="round"
        fill="none"
      />
    )}
    {scatter(4, 34, 8, herb)}
  </Bowl>
);
const Idli = ({ x, y }) => (
  <>
    <circle cx={x} cy={y + 5} r="32" fill="#cdd3c4" />
    <circle cx={x} cy={y} r="32" fill="#fbfaf2" />
    <circle cx={x} cy={y} r="24" fill="#fffef9" />
    {scatter(7, 18, x, dot(1.3, ['#e3e2d4']), x, y)}
  </>
);
const Triangle = ({ x, y, a }) => (
  <g transform={`translate(${x} ${y}) rotate(${a})`}>
    <path
      d="M0-35Q5-38 9-30L37 24Q39 33 29 33H-29Q-39 33-37 24L-9-30Q-5-38 0-35Z"
      fill="#a9691e"
      transform="translate(0 5)"
    />
    <path d="M0-35Q5-38 9-30L37 24Q39 33 29 33H-29Q-39 33-37 24L-9-30Q-5-38 0-35Z" fill="#dd9a3a" />
    <path
      d="M-29 25H29M-24 18H24"
      stroke="#b87526"
      strokeWidth="3"
      strokeLinecap="round"
      strokeDasharray="5 6"
    />
    <path d="M-5-18L-17 8" stroke="#f3c069" strokeWidth="5" strokeLinecap="round" />
  </g>
);
const Round = ({ x, y, r, fill = '#e7ab4c', shade = '#b97a25', spots = '#c98a33' }) => (
  <>
    <circle cx={x} cy={y + 4} r={r} fill={shade} />
    <circle cx={x} cy={y} r={r} fill={fill} />
    {scatter(6, r * 0.7, x + y, dot(r * 0.1, [spots]), x, y)}
  </>
);
const Naan = ({ x, y, a }) => (
  <g transform={`translate(${x} ${y}) rotate(${a})`}>
    <path
      d="M0-56c34 8 44 58 26 88-12 18-40 18-52 0-18-30-8-80 26-88Z"
      fill="#b98a4c"
      transform="translate(0 4)"
    />
    <path d="M0-56c34 8 44 58 26 88-12 18-40 18-52 0-18-30-8-80 26-88Z" fill="#efcf92" />
    {scatter(8, 30, 4, dot(4.5, ['#c18a45', '#a8702f']), 0, 0)}
  </g>
);

// ---- dishes: [words that match the name, picture] ----
const ART = [
  [
    'idli',
    () => (
      <>
        <Plate />
        <Idli x={78} y={84} />
        <Idli x={96} y={130} />
        <Bowl x={138} y={94} r={30} fill="#c8641f">
          {scatter(4, 14, 3, herb, 138, 94)}
        </Bowl>
      </>
    ),
  ],
  [
    'vada',
    () => (
      <>
        <Plate />
        {[
          [76, 86],
          [102, 130],
        ].map(([x, y]) => (
          <g key={x}>
            <Round x={x} y={y} r={32} fill="#c9822e" shade="#8f5717" spots="#a9681f" />
            <circle cx={x} cy={y} r="9" fill="#edf1ee" />
          </g>
        ))}
        <Bowl x={140} y={88} r={28} fill="#e9efdf" />
      </>
    ),
  ],
  [
    'dosa|uttapam|pancake',
    () => (
      <>
        <Plate />
        <g transform="rotate(-24 100 100)">
          <rect x="20" y="82" width="160" height="50" rx="25" fill="#9c5f17" />
          <rect x="20" y="76" width="160" height="50" rx="25" fill="#dd9c3c" />
          <path
            d="M36 88h128M30 100h140M36 113h128"
            stroke="#c07f27"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray="22 9"
          />
          <path d="M44 84h60" stroke="#f3c877" strokeWidth="5" strokeLinecap="round" />
        </g>
        <Bowl x={66} y={148} r={25} fill="#eef2e2">
          {scatter(3, 8, 2, dot(2, ['#4d8a3a']), 66, 148)}
        </Bowl>
        <Bowl x={138} y={52} r={25} fill="#c8641f" />
      </>
    ),
  ],
  [
    'samosa|puff|pattice',
    () => (
      <>
        <Plate />
        <Triangle x={76} y={92} a={-16} />
        <Triangle x={122} y={112} a={24} />
        <Bowl x={122} y={52} r={23} fill="#5f9a3b" />
      </>
    ),
  ],
  [
    'pongal',
    () => (
      <>
        <Leaf />
        <Mound fill="#f2dc8f" shade="#c8ab57" r={48} />
        {scatter(12, 38, 5, dot(2.4, ['#5a4a22', '#7d8f3c']))}
        {scatter(4, 28, 6, (x, y, a, i) => (
          <path
            key={i}
            d={`M${x - 8} ${y}a8 8 0 0 1 16 0a10 6 0 0 0-16 0Z`}
            fill="#d9a24a"
            transform={`rotate(${a} ${x} ${y})`}
          />
        ))}
        <Bowl x={150} y={78} r={21} fill="#c8641f" />
      </>
    ),
  ],
  [
    'upma|poha|kesari',
    () => (
      <>
        <Plate />
        <Mound fill="#f3e6c0" shade="#cdbb88" />
        {scatter(16, 42, 9, dot(3, ['#4f9142', '#e0812a', '#b23a2a']))}
        {scatter(26, 45, 11, dot(1.6, ['#d8c590']))}
      </>
    ),
  ],
  [
    'poori|puri',
    () => (
      <>
        <Plate />
        <Round x={72} y={78} r={34} />
        <Round x={122} y={72} r={32} />
        <Round x={84} y={130} r={33} />
        <Bowl x={138} y={128} r={31} fill="#e3b23a">
          {scatter(7, 17, 2, chunk(10, ['#f4d77a', '#eec65c']), 138, 128)}
          {scatter(3, 14, 4, herb, 138, 128)}
        </Bowl>
      </>
    ),
  ],
  [
    'coffee',
    () => (
      <>
        <circle cx="100" cy="106" r="82" fill="#0b1f14" opacity=".12" />
        <circle cx="100" cy="100" r="82" fill="#c3ccc6" />
        <circle cx="100" cy="100" r="76" fill="#e6ebe8" />
        <circle cx="100" cy="100" r="62" fill="#b9c3bd" />
        <circle cx="100" cy="100" r="56" fill="#eef2ef" />
        <circle cx="100" cy="100" r="48" fill="#6f421f" />
        <circle cx="100" cy="100" r="44" fill="#9b6433" />
        <path d="M62 92c10-28 58-34 76-4-16-10-48-12-76 4Z" fill="#e2bd8d" />
        {scatter(16, 30, 3, dot(3, ['#d3a671', '#b98651']))}
      </>
    ),
  ],
  [
    'tea|chai',
    () => (
      <Glass fill="#9a5a24" top="#c07c3d">
        {scatter(12, 30, 5, dot(3, ['#dba468']))}
      </Glass>
    ),
  ],
  [
    'biryani',
    () => (
      <>
        <Plate />
        <Mound fill="#f0c869" shade="#b98a35" r={56} />
        {scatter(120, 54, 21, grain(['#fff6dc', '#f7d98b', '#f09a36', '#fbe9b8']))}
        {scatter(5, 34, 2, chunk(19, ['#9c4d1c', '#b25d22']))}
        {scatter(6, 46, 13, herb)}
        <ellipse cx="122" cy="78" rx="16" ry="12" fill="#fffdf4" transform="rotate(-30 122 78)" />
        <circle cx="121" cy="79" r="6.5" fill="#f5a623" />
      </>
    ),
  ],
  [
    'naan|paratha|parotta|kulcha',
    () => (
      <>
        <Plate />
        <Naan x={74} y={96} a={-18} />
        <Naan x={106} y={102} a={16} />
        <Bowl x={140} y={62} r={30} fill="#d9662b">
          {scatter(3, 14, 2, herb, 140, 62)}
        </Bowl>
      </>
    ),
  ],
  [
    'paneer',
    () => (
      <Curry
        fill="#dd6a26"
        swirl="#f9dfb6"
        bits={scatter(8, 44, 5, chunk(21, ['#fff6e2', '#fbeccb'], '#9c431455'))}
      />
    ),
  ],
  [
    'chilli|manchurian|65',
    () => (
      <>
        <Plate />
        {scatter(13, 48, 4, chunk(24, ['#a5331c', '#bf4423', '#8d2a18']))}
        {scatter(8, 50, 9, chunk(13, ['#5c9c3a', '#79b34c']))}
        {scatter(9, 46, 6, (x, y, a, i) => (
          <circle key={i} cx={x} cy={y} r="4" fill="none" stroke="#9fd06c" strokeWidth="2.4" />
        ))}
      </>
    ),
  ],
  [
    'dal',
    () => (
      <Curry
        fill="#7a3b1c"
        swirl="#f6e3c4"
        bits={scatter(14, 44, 5, dot(5, ['#5c2a12', '#8f4a24']))}
      />
    ),
  ],
  [
    'lassi|smoothie|shake',
    () => (
      <Glass fill="#f2a71f" top="#ffc84a">
        <path
          d="M72 104c8-24 40-26 50-4 5 14-12 24-24 16"
          stroke="#fff0c2"
          strokeWidth="7"
          strokeLinecap="round"
          fill="none"
        />
        {scatter(6, 22, 3, dot(3.2, ['#7aa843', '#d9822b']), 108, 92)}
      </Glass>
    ),
  ],
  [
    'buttermilk|majjige|mor',
    () => (
      <Glass fill="#e6ecdf" top="#fafcf5">
        {scatter(5, 28, 7, herb)}
        {scatter(12, 34, 4, dot(1.8, ['#8a9a6a', '#c9d4b8']))}
      </Glass>
    ),
  ],
  [
    'juice|lime|soda',
    () => (
      <Glass fill="#f08a24" top="#ffae45">
        <g>
          <circle cx="112" cy="92" r="22" fill="#f6c65a" />
          <circle cx="112" cy="92" r="18" fill="#ffe3a0" />
          {[0, 60, 120].map((a) => (
            <path
              key={a}
              d="M112 75V109"
              stroke="#f6c65a"
              strokeWidth="2.5"
              transform={`rotate(${a} 112 92)`}
            />
          ))}
        </g>
      </Glass>
    ),
  ],
  [
    'full meals|thali',
    () => (
      <>
        <Leaf />
        <circle cx="92" cy="104" r="33" fill="#cfd3c3" />
        <circle cx="92" cy="101" r="33" fill="#fffdf5" />
        {scatter(50, 31, 8, grain(['#fffefa', '#eeecdd', '#f8f5e6']), 92, 101)}
        <Bowl x={140} y={72} r={18} fill="#c8641f" />
        <Bowl x={146} y={112} r={17} fill="#e3b23a" />
        <Bowl x={102} y={54} r={17} fill="#5f9a3b" />
        <Bowl x={52} y={72} r={15} fill="#fbfaf4" />
        <circle cx="54" cy="122" r="20" fill="#d4a24a" />
        <circle cx="54" cy="120" r="20" fill="#efc772" />
        {scatter(7, 14, 2, dot(2, ['#c4913a']), 54, 120)}
      </>
    ),
  ],
  [
    'sambar',
    () => (
      <>
        <Plate />
        <Mound fill="#dc8f35" shade="#a9641d" r={54} />
        {scatter(80, 50, 7, grain(['#f2c987', '#e8ad5c', '#f7ddb0']))}
        {scatter(7, 40, 3, chunk(13, ['#b0452a', '#6f9a3a', '#e2a23a']))}
        {scatter(5, 40, 5, herb)}
      </>
    ),
  ],
  [
    'curd rice',
    () => (
      <>
        <Plate />
        <Mound fill="#f8f7ee" shade="#cfd0bf" r={54} />
        {scatter(70, 50, 7, grain(['#ffffff', '#ecebdc', '#fbfaf2']))}
        {scatter(9, 38, 3, dot(4, ['#a71f3c', '#c93350']))}
        {scatter(6, 42, 5, herb)}
        {scatter(10, 40, 12, dot(1.8, ['#3b3320']))}
      </>
    ),
  ],
  [
    'rice|pulao|lemon',
    () => (
      <>
        <Plate />
        <Mound fill="#f5dd8a" shade="#c0a24c" r={54} />
        {scatter(100, 51, 7, grain(['#fff3c4', '#f4d066', '#fae7a3']))}
        {scatter(9, 42, 3, chunk(9, ['#e0812a', '#5f9a3b', '#b23a2a']))}
        {scatter(5, 44, 5, herb)}
      </>
    ),
  ],
  [
    'salad',
    () => (
      <Bowl r={78} fill="#4f8f3d">
        {scatter(14, 54, 3, (x, y, a, i) => (
          <path
            key={i}
            d={`M${x - 15} ${y}q15-17 30 0q-15 17-30 0Z`}
            fill={['#7cba54', '#5fa545', '#94cc68'][i % 3]}
            transform={`rotate(${a} ${x} ${y})`}
          />
        ))}
        {scatter(5, 40, 8, (x, y, a, i) => (
          <g key={i}>
            <circle cx={x} cy={y} r="13" fill="#cf3a2b" />
            <circle cx={x} cy={y} r="10" fill="#e95f49" />
            <circle cx={x} cy={y} r="3" fill="#f7a08e" />
          </g>
        ))}
        {scatter(4, 30, 15, (x, y, a, i) => (
          <g key={i}>
            <circle cx={x} cy={y} r="11" fill="#3f8a4a" />
            <circle cx={x} cy={y} r="9" fill="#d9efc2" />
          </g>
        ))}
      </Bowl>
    ),
  ],
  [
    'fruit',
    () => (
      <Bowl r={78} fill="#f5d7a0">
        {scatter(22, 54, 5, chunk(17, ['#f0533f', '#ffb52e', '#f6e27a', '#e94f6e']))}
        {scatter(4, 40, 9, (x, y, a, i) => (
          <g key={i}>
            <circle cx={x} cy={y} r="14" fill="#7a9a2f" />
            <circle cx={x} cy={y} r="12" fill="#a8cf4b" />
            <circle cx={x} cy={y} r="4" fill="#eef5cf" />
            {scatter(8, 8, 2, dot(1.1, ['#2b3316']), x, y)}
          </g>
        ))}
        {scatter(6, 48, 14, dot(7, ['#5a2a6b', '#7a3d8f']))}
      </Bowl>
    ),
  ],
  [
    'noodle|maggi|chow|pasta',
    () => (
      <>
        <Plate />
        {[12, 20, 28, 36, 44, 52].map((r, i) => (
          <circle
            key={r}
            cx={100 + (i % 2) * 3}
            cy={100 - (i % 3) * 2}
            r={r}
            fill="none"
            stroke={['#f0c75a', '#e2b03f'][i % 2]}
            strokeWidth="6"
            strokeDasharray={`${r * 1.6} 5`}
          />
        ))}
        {scatter(12, 48, 3, chunk(10, ['#5f9a3b', '#e0632a', '#b23a2a']))}
      </>
    ),
  ],
  [
    'sandwich|toast|bread',
    () => (
      <>
        <Plate />
        {[
          [78, 88, -10],
          [124, 114, 14],
        ].map(([x, y, a]) => (
          <g key={x} transform={`translate(${x} ${y}) rotate(${a})`}>
            <path
              d="M-38 28L0-38L38 28Z"
              fill="#a9733a"
              strokeLinejoin="round"
              stroke="#a9733a"
              strokeWidth="9"
              transform="translate(0 5)"
            />
            <path
              d="M-38 28L0-38L38 28Z"
              fill="#f2d9a6"
              stroke="#cf9650"
              strokeWidth="8"
              strokeLinejoin="round"
            />
            <path d="M-18 12H18M-9-4H9" stroke="#cf9650" strokeWidth="4" strokeLinecap="round" />
          </g>
        ))}
      </>
    ),
  ],
  [
    'roti|chapati|phulka',
    () => (
      <>
        <Plate />
        <Round x={88} y={94} r={48} fill="#e9cc98" shade="#b5935a" spots="#b98a4c" />
        <Round x={112} y={110} r={44} fill="#eed5a6" shade="#b5935a" spots="#b98a4c" />
      </>
    ),
  ],
  [
    'egg|omelette',
    () => (
      <>
        <Plate />
        <path d="M52 92c8-34 56-46 84-22 26 24 18 66-18 74-38 8-76-16-66-52Z" fill="#fffdf4" />
        {[
          [90, 92],
          [116, 114],
        ].map(([x, y]) => (
          <g key={x}>
            <circle cx={x} cy={y + 2} r="16" fill="#d9891c" />
            <circle cx={x} cy={y} r="16" fill="#f9b233" />
          </g>
        ))}
        {scatter(16, 44, 3, dot(1.6, ['#3b3320']))}
      </>
    ),
  ],
  [
    'chicken|mutton|fish|curry',
    () => <Curry fill="#a8451c" bits={scatter(7, 40, 3, chunk(25, ['#d98a4c', '#c97536']))} />,
  ],
  [
    'veg',
    () => (
      <Curry
        fill="#d8a02c"
        bits={scatter(12, 46, 4, chunk(16, ['#5f9a3b', '#e0632a', '#f4e3b0', '#8fbf55']))}
      />
    ),
  ],
  [
    'sweet|jamun|halwa|laddu|cake|payasam|ice',
    () => (
      <Bowl r={70} fill="#f6dfb4">
        {[
          [78, 88],
          [120, 86],
          [100, 124],
        ].map(([x, y]) => (
          <Round key={x} x={x} y={y} r={22} fill="#a5551f" shade="#6f3411" spots="#c9772f" />
        ))}
      </Bowl>
    ),
  ],
];
const MATCH = ART.map(([words, draw]) => [new RegExp(`\\b(${words})`, 'i'), draw]);

// A new dish nobody drew yet still gets something that looks right for its category.
const BY_CATEGORY = [
  [/drink|beverage/i, 'juice'],
  [/snack|starter/i, 'samosa'],
  [/bread/i, 'roti'],
  [/salad|healthy/i, 'salad'],
  [/dessert|sweet/i, 'sweet'],
  [/breakfast|tiffin/i, 'idli'],
  [/./, 'veg'],
];

function pictureFor(name, category = '') {
  const hit = MATCH.find(([re]) => re.test(name));
  if (hit) return hit[1];
  const word = BY_CATEGORY.find(([re]) => re.test(category || 'x'))[1];
  return MATCH.find(([re]) => re.test(word))[1];
}

export const Dish = memo(function Dish({ name, category, className = '', ...rest }) {
  return (
    <svg className={`dish ${className}`} viewBox="0 0 200 200" aria-hidden="true" {...rest}>
      {pictureFor(name, category)()}
    </svg>
  );
});
