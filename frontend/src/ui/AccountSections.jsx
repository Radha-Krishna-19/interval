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
  const { user, logout, leave, refreshMe } = useAuth();
  const { sound } = usePrefs();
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
  const [setup, setSetup] = useState(null); // {secret} while setting up
  const [codes, setCodes] = useState(null); // recovery codes, shown once
  const begin = useAction(async () => {
    setSetup(await api('/auth/mfa/setup', { method: 'POST' }));
    setPanel('mfa');
  });
  const turnOn = useAction(async (f) => {
    const r = await api('/auth/mfa/enable', { method: 'POST', body: { code: f.code.trim() } });
    setCodes(r.recovery_codes ?? r.codes ?? []);
    setSetup(null);
    await refreshMe();
  });
  const turnOff = useAction(async (f) => {
    await api('/auth/mfa/disable', {
      method: 'POST',
      body: { password: f.password, code: f.code.trim().toLowerCase() },
    });
    await refreshMe();
    setPanel(null);
    toast('Two-step sign-in is off.');
  });
  const closeMfa = () => {
    setPanel(null);
    setSetup(null);
    setCodes(null);
  };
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
      </section>
      <section className="clay pad stack">
        <h2>Account</h2>
        <p className="muted">{user.email}</p>
        <Button kind="soft" onClick={() => setPanel('password')}>
          Change password
        </Button>
        {user.role !== 'customer' &&
          (user.mfa ? (
            <Button kind="soft" onClick={() => setPanel('mfa-off')}>
              Turn off two-step sign-in
            </Button>
          ) : (
            <Button kind="soft" busy={begin.busy} onClick={() => begin.run()}>
              Set up two-step sign-in
            </Button>
          ))}
        <Problem error={begin.error} />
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
      <Sheet open={panel === 'mfa'} onClose={closeMfa} title="Two-step sign-in">
        {codes ? (
          <div className="stack">
            <p>
              Two-step sign-in is on. Save these recovery codes somewhere safe. Each works once if
              you lose your phone, and they will not be shown again.
            </p>
            <pre className="codes">{codes.join('\n')}</pre>
            <Button onClick={closeMfa}>I have saved them</Button>
          </div>
        ) : (
          <form className="stack" onSubmit={form(turnOn.run)}>
            <p>
              In an authenticator app (Google Authenticator, Microsoft Authenticator, Authy), add an
              account with &ldquo;Enter a setup key&rdquo; and type this key:
            </p>
            <pre className="codes" aria-label="Setup key">
              {setup?.secret}
            </pre>
            <Field
              label="Then type the 6-digit code it shows"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
            />
            <Problem error={turnOn.error} />
            <Button type="submit" busy={turnOn.busy}>
              Turn on
            </Button>
          </form>
        )}
      </Sheet>
      <Sheet open={panel === 'mfa-off'} onClose={closeMfa} title="Turn off two-step sign-in?">
        <form className="stack" onSubmit={form(turnOff.run)}>
          <Field
            label="Your password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
          <Field label="A code from your app (or a recovery code)" name="code" required />
          <Problem error={turnOff.error} />
          <Button type="submit" kind="bad" busy={turnOff.busy}>
            Turn off
          </Button>
        </form>
      </Sheet>
      <Sheet open={panel === 'delete'} onClose={() => setPanel(null)} title="Delete your account?">
        <form className="stack" onSubmit={form(bye.run)}>
          <p>
            Your name, email, roll number, food choices and budget are erased for good. Past orders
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
