// Theme, sound, password, signing out, leaving. Students and staff share these.
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { calm, chime } from '../lib/motion';
import { setPrefs, setTheme, themeNow, usePrefs } from '../lib/prefs';
import { Button, Chips, Field, Problem, Sheet, Switch, fieldError, toast, useAction } from './kit';

/** The new theme opens like an iris from the button you pressed. */
async function changeTheme(theme, e) {
  if (!document.startViewTransition || calm()) return setTheme(theme);
  const x = e?.clientX || innerWidth / 2;
  const y = e?.clientY || innerHeight / 2;
  document.documentElement.classList.add('theming');
  const change = document.startViewTransition(() => setTheme(theme));
  await change.ready;
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.documentElement.animate(
    { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
    {
      duration: 620,
      easing: 'cubic-bezier(.6,0,.2,1)',
      pseudoElement: '::view-transition-new(root)',
    },
  );
  await change.finished;
  document.documentElement.classList.remove('theming');
}

export function AccountSections() {
  const { user, logout, leave } = useAuth();
  const { sound, three } = usePrefs();
  const [theme, show] = useState(themeNow);
  const [panel, setPanel] = useState(null);
  const out = useAction(logout);
  const pass = useAction(async (f) => {
    await api('/auth/change-password', {
      method: 'POST',
      body: { current_password: f.current, new_password: f.next },
    });
    setPanel(null);
    toast('Password changed. Other devices were signed out.');
  });
  const bye = useAction(async (f) => {
    await api('/auth/delete-account', { method: 'POST', body: { password: f.password } });
    leave();
  });
  const form = (run) => (e) => {
    e.preventDefault();
    run(Object.fromEntries(new FormData(e.currentTarget)));
  };
  return (
    <>
      <section className="clay pad stack">
        <h2>This device</h2>
        <div onClickCapture={(e) => (changeTheme.at = e)}>
          <Chips
            label="Theme"
            value={theme}
            onChange={(t) => {
              show(t);
              changeTheme(t, changeTheme.at);
            }}
            options={[
              ['light', 'Light'],
              ['dark', 'Dark'],
            ]}
          />
        </div>
        <Switch
          label="Chime when something is ready"
          checked={sound}
          onChange={(on) => {
            setPrefs({ sound: on });
            if (on) chime();
          }}
        />
        <Switch
          label="3D counter and token"
          checked={three}
          onChange={(on) => setPrefs({ three: on })}
        />
      </section>
      <section className="clay pad stack">
        <h2>Account</h2>
        <p className="muted">{user.email}</p>
        <Button kind="soft" onClick={() => setPanel('password')}>
          Change password
        </Button>
        <Button kind="soft" icon="exit" busy={out.busy} onClick={() => out.run(false)}>
          Sign out
        </Button>
        <Button kind="plain" onClick={() => out.run(true)}>
          Sign out on every device
        </Button>
        {user.role === 'customer' && (
          <Button kind="plain" onClick={() => setPanel('delete')}>
            Delete my account
          </Button>
        )}
        <Problem error={out.error} />
      </section>
      <Sheet open={panel === 'password'} onClose={() => setPanel(null)} title="Change password">
        <form className="stack" onSubmit={form(pass.run)}>
          <Field
            label="Current password"
            name="current"
            type="password"
            autoComplete="current-password"
            required
          />
          <Field
            label="New password"
            name="next"
            type="password"
            autoComplete="new-password"
            minLength={10}
            required
            error={fieldError(pass.error, 'new_password')}
          />
          <Problem error={pass.error?.code === 'VALIDATION' ? null : pass.error} />
          <Button type="submit" busy={pass.busy}>
            Change it
          </Button>
        </form>
      </Sheet>
      <Sheet open={panel === 'delete'} onClose={() => setPanel(null)} title="Delete your account?">
        <form className="stack" onSubmit={form(bye.run)}>
          <p>
            Your name, email, roll number, food choices and breaks are erased for good. Past orders
            stay without your name, because the canteen needs them for its accounts.
          </p>
          <Field
            label="Your password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
          <Problem error={bye.error} />
          <Button type="submit" kind="bad" busy={bye.busy}>
            Delete for good
          </Button>
        </form>
      </Sheet>
    </>
  );
}
