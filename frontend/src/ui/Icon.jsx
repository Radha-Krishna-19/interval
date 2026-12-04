import { LOGO } from './logoPaths';
// Our own small icon set: one stroke width, round ends, no icon library to download.
const PATHS = {
  menu: 'M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  ticket:
    'M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4zM14 6v2M14 11v2M14 16v2',
  user: 'M8 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0M5 20a7 7 0 0 1 14 0',
  clock: 'M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0M12 7v5l3.5 2',
  minus: 'M6 12h12',
  plus: 'M12 6v12M6 12h12',
  search: 'M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0M16.5 16.5L20 20',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4',
  sun: 'M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  pause: 'M9 6v12M15 6v12',
  play: 'M8 5.5l10 6.5-10 6.5z',
  chart: 'M5 20V11M12 20V4M19 20v-6',
  gear: 'M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0M12 3.5v2.5M12 18v2.5M3.5 12H6M18 12h2.5M6 6l1.8 1.8M16.2 16.2L18 18M18 6l-1.8 1.8M7.8 16.2L6 18',
  people:
    'M5.5 8.5a3 3 0 1 0 6 0a3 3 0 1 0-6 0M2.5 19a6 6 0 0 1 12 0M15.5 6a3 3 0 0 1 0 5.6M17 14.2a6 6 0 0 1 4.5 4.8',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  back: 'M14.5 5.5L8 12l6.5 6.5',
  next: 'M9.5 5.5L16 12l-6.5 6.5',
  heart: 'M12 19.5S4 14.5 4 9a4.2 4.2 0 0 1 8-1.8A4.2 4.2 0 0 1 20 9c0 5.500-8 10.500-8 10.500z',
  star: 'M12 4l2.4 5.200 5.600.6-4.200 3.800 1.200 5.600L12 16.300 7 19.200l1.200-5.600L4 9.800l5.600-.6z',
  filter: 'M4 7h16M7 12h10M10 17h4',
  pulse: 'M3 12h4l3-7 4 14 3-7h4',
  bulb: 'M9 17a6 6 0 1 1 6 0v1.500H9zM10 21h4',
  undo: 'M9 14L4.500 9.500 9 5M5 9.500h9a5 5 0 0 1 0 10h-3',
  screen: 'M4 5h16v11H4zM9 20h6M12 16v4',
  sound: 'M5 10v4h3l4 3.500v-11L8 10zM15.500 9.500a4 4 0 0 1 0 5M18 7a7.500 7.500 0 0 1 0 10',
  calendar: 'M5 6.500h14V20H5zM5 10.500h14M9 4v4M15 4v4',
  exit: 'M14 5H6v14h8M11 12h9M17 8.500l3.500 3.500L17 15.500',
  down: 'M12 5v12M6.500 11.500L12 17l5.500-5.500M5 20.500h14',
  edit: 'M5 19l1-4L16 5l3 3L9 18z',
  trash: 'M5 7h14M9 7V4.500h6V7M7 7l1 13h8l1-13',
  bag: 'M6 8.500h12l1 11.500H5zM9 8.500a3 3 0 0 1 6 0',
};

export const Icon = ({ name, size = 22, fill = false }) => (
  <svg
    className="icon"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill={fill ? 'currentColor' : 'none'}
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={PATHS[name]} />
  </svg>
);

/** The mark: two classes with a plate in the gap between them. */
/** A canteen token stub: punched notches and a tear line. Ink on paper, nothing else. */
const Part = ({ part, k }) => (
  <svg
    className={`lg-${k}`}
    viewBox={`0 ${-LOGO.asc} ${part.w} ${LOGO.h}`}
    style={{ width: `${part.w / LOGO.h}em` }}
    aria-hidden="true"
  >
    <g transform="scale(1,-1)" dangerouslySetInnerHTML={{ __html: part.g }} />
  </svg>
);

/** The wordmark: "in" and "erval" fold away so only the fork-and-spoon t shows,
 *  and slide back out on hover or focus (see .logo in shell.css). */
export const Logo = ({ size = 34, open = false }) => (
  <span className={`logo${open ? ' is-open' : ''}`} style={{ fontSize: size }}>
    <span className="lx">
      <span>
        <Part part={LOGO.in} k="in" />
      </span>
    </span>
    <Part part={LOGO.t} k="t" />
    <span className="lx">
      <span>
        <Part part={LOGO.erval} k="erval" />
      </span>
    </span>
  </span>
);
