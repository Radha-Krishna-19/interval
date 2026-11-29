// The pickup-time wheel: a drum you turn. Scrolling is the browser's own, so it has real
// momentum and snapping; all we add is the curve.
import { useEffect, useId, useRef } from 'react';
import { calm } from '../lib/motion';
import { clock } from '../lib/time';

const STEP = 52; // height of one row, px. Keep the same as .wheel-row in wheel.css
const BEND = 19; // degrees between rows: more = a smaller drum
const PAD = 2; // empty rows above and below, so the first time can reach the middle

export function Wheel({ slots, value, onChange, inside, capacity, label }) {
  const box = useRef(null);
  const rows = useRef([]);
  const id = useId();
  const at = Math.max(
    0,
    slots.findIndex((s) => s.start === value),
  );

  const draw = () => {
    if (!box.current || calm()) return;
    const top = box.current.scrollTop;
    rows.current.forEach((row, i) => {
      if (!row) return;
      const turn = (i * STEP - top) / STEP; // how many rows from the middle
      if (Math.abs(turn) > 4) return void (row.style.visibility = 'hidden');
      row.style.visibility = '';
      const deg = -turn * BEND;
      const r = STEP / 2 / Math.tan((BEND * Math.PI) / 360); // radius of the drum
      const y = r * Math.sin((turn * BEND * Math.PI) / 180) - turn * STEP;
      const z = r * Math.cos((turn * BEND * Math.PI) / 180) - r;
      row.style.transform = `translate3d(0, ${y}px, ${z}px) rotateX(${deg}deg)`;
      row.style.opacity = String(Math.max(0.12, 1 - Math.abs(turn) * 0.3));
    });
  };

  // Move the drum when the value changes from outside (or first appears).
  useEffect(() => {
    const el = box.current;
    if (Math.abs(el.scrollTop - at * STEP) > STEP / 2) el.scrollTop = at * STEP;
    draw();
  }, [at, slots.length]);

  // When it stops turning, whatever is in the middle is the choice.
  const still = useRef(0);
  const scrolled = () => {
    requestAnimationFrame(draw);
    clearTimeout(still.current);
    still.current = setTimeout(() => {
      const i = Math.round((box.current?.scrollTop ?? 0) / STEP);
      const slot = slots[Math.min(slots.length - 1, Math.max(0, i))];
      if (slot && slot.start !== value) {
        navigator.vibrate?.(8);
        onChange(slot.start);
      }
    }, 110);
  };
  useEffect(() => () => clearTimeout(still.current), []);

  const go = (i) => {
    const next = Math.min(slots.length - 1, Math.max(0, i));
    box.current.scrollTo({ top: next * STEP, behavior: calm() ? 'auto' : 'smooth' });
    onChange(slots[next].start);
  };
  const keys = (e) => {
    const move = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 }[e.key];
    if (move) go(at + move);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(slots.length - 1);
    else return;
    e.preventDefault();
  };

  return (
    <div className="wheel">
      <div
        ref={box}
        className="wheel-box"
        role="listbox"
        tabIndex={0}
        aria-label={label}
        aria-activedescendant={`${id}-${at}`}
        onScroll={scrolled}
        onKeyDown={keys}
      >
        <div style={{ height: PAD * STEP }} />
        {slots.map((s, i) => (
          <div
            key={s.start}
            id={`${id}-${i}`}
            ref={(el) => (rows.current[i] = el)}
            role="option"
            aria-selected={i === at}
            aria-disabled={!s.available}
            className={`wheel-row ${s.available ? '' : 'full'}`}
            onClick={() => go(i)}
          >
            <b className="num">{clock(s.start)}</b>
            {!s.available ? (
              <span className="tag tag-bad">Full</span>
            ) : inside.has(s.start) ? (
              <span className="tag tag-accent">Your interval</span>
            ) : (
              <span className="fill" aria-label={`${s.left} places left`}>
                <i style={{ scale: `${1 - s.left / capacity} 1` }} />
              </span>
            )}
          </div>
        ))}
        <div style={{ height: PAD * STEP }} />
      </div>
      <i className="wheel-band" aria-hidden="true" />
    </div>
  );
}
