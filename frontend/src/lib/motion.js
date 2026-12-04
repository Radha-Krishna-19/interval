// Motion that can't be done in CSS alone. Everything here checks "reduce motion" first.
import { useEffect, useRef, useState } from 'react';

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A dish flies from where you tapped onto the plate (cart) in an arc, like a thrown thing:
 *  steady sideways speed + gravity pulling down. Then the plate dips from the landing. */
export function flyToPlate(from) {
  const target = document.querySelector('[data-plate]');
  if (!from || !target || calm() || !from.animate) return;
  const a = from.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  if (!a.width) return;
  const size = Math.min(a.width, 96);
  const ghost = from.cloneNode(true);
  ghost.removeAttribute('id');
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${a.left + a.width / 2 - size / 2}px`,
    top: `${a.top + a.height / 2 - size / 2}px`,
    width: `${size}px`,
    height: `${size}px`,
    margin: 0,
    zIndex: 90,
    pointerEvents: 'none',
  });
  document.body.append(ghost);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const lift = Math.min(140, 60 + Math.abs(dx) * 0.25); // how high the arc goes
  const frames = [];
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    const y = dy * t * t - lift * 4 * t * (1 - t) * 0.5;
    const turn = t * Math.sign(dx || 1) * 200;
    const scale = t < 0.15 ? 1 + t * 0.8 : 1.12 - (t - 0.15) * 0.95;
    frames.push({ transform: `translate(${dx * t}px, ${y}px) rotate(${turn}deg) scale(${scale})` });
  }
  const time = Math.min(620, 380 + Math.hypot(dx, dy) * 0.3);
  const flight = ghost.animate(frames, { duration: time, easing: 'linear', fill: 'forwards' });
  flight.onfinish = flight.oncancel = () => {
    ghost.remove();
    target.animate(
      [
        { transform: 'none' },
        { transform: 'translateY(5px) scale(1.04, .93)', offset: 0.35 },
        { transform: 'translateY(-3px) scale(.99, 1.03)', offset: 0.65 },
        { transform: 'none' },
      ],
      { duration: 380, easing: 'ease-out' },
    );
  };
}

/** Flick something round (a plate) and it keeps turning, slowing down by friction. */
export function useSpin() {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || calm()) return;
    let angle = 0;
    let speed = 0;
    let held = null;
    let frame = 0;
    const draw = () => (el.style.rotate = `${angle}deg`);
    const angleAt = (e) => {
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left - r.width / 2;
      return (Math.atan2(e.clientY - r.top - r.height / 2, x) * 180) / Math.PI;
    };
    const down = (e) => {
      cancelAnimationFrame(frame);
      held = { at: angleAt(e), time: e.timeStamp };
      speed = 0;
      el.setPointerCapture(e.pointerId);
    };
    const move = (e) => {
      if (!held) return;
      const at = angleAt(e);
      const turn = ((at - held.at + 540) % 360) - 180; // the short way round
      const ms = Math.max(1, e.timeStamp - held.time);
      speed = 0.7 * (turn / ms) + 0.3 * speed;
      angle += turn;
      held = { at, time: e.timeStamp };
      draw();
    };
    const up = () => {
      if (!held) return;
      held = null;
      let last = performance.now();
      const glide = (now) => {
        const ms = Math.min(40, now - last);
        last = now;
        angle += speed * ms;
        speed *= 0.9955 ** ms;
        draw();
        if (Math.abs(speed) > 0.004) frame = requestAnimationFrame(glide);
      };
      frame = requestAnimationFrame(glide);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
  }, []);
  return ref;
}

/** Adds the class "seen" the first time something scrolls into view. */
export function useSeen() {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!('IntersectionObserver' in window)) return setSeen(true);
    const eye = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        setSeen(true);
        eye.disconnect();
      },
      { threshold: 0.25 },
    );
    if (ref.current) eye.observe(ref.current);
    return () => eye.disconnect();
  }, []);
  return [ref, seen];
}

/** Two soft notes, made by the browser: no sound file to download. */
let audio;
export function chime(notes = [784, 1175]) {
  try {
    audio ??= new AudioContext();
    audio.resume?.();
    notes.forEach((hz, i) => {
      const at = audio.currentTime + i * 0.16;
      const tone = audio.createOscillator();
      const loud = audio.createGain();
      tone.frequency.value = hz;
      loud.gain.setValueAtTime(0.0001, at);
      loud.gain.exponentialRampToValueAtTime(0.18, at + 0.02);
      loud.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
      tone.connect(loud).connect(audio.destination);
      tone.start(at);
      tone.stop(at + 0.55);
    });
  } catch {
    /* sound blocked: fine */
  }
}
