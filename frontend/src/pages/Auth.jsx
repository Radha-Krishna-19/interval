import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../lib/api';
import { homeOf, useAuth } from '../lib/auth';
import { useConfig } from '../lib/config';
import { Brand } from '../ui/Brand';
import { Dish } from '../ui/Dish';
import { Button, Field, Problem, fieldError, toast, useAction } from '../ui/kit';

const PASSWORD_HINT = 'At least 10 characters. Three random words work well.';

function Gate({ title, lead, children, dish = 'Filter Coffee' }) {
  return (
    <div className="gate">
      <aside aria-hidden="true">
        <Dish name={dish} />
        <p>
          The bell rings.
          <br />
          Your food is ready.
        </p>
      </aside>
      <main id="main">
        <Brand to="/welcome" />
        <div className="gate-box">
          <h1>{title}</h1>
          {lead && <p className="muted">{lead}</p>}
          {children}
        </div>
      </main>
    </div>
  );
}

const form = (run) => (e) => {
  e.preventDefault();
  run(Object.fromEntries(new FormData(e.currentTarget)));
};

export function Login() {
  const { login, verifyMfa } = useAuth();
  const [ticket, setTicket] = useState('');
  const first = useAction(async ({ email, password }) => {
    const r = await login(email, password);
    if (r?.ticket) setTicket(r.ticket);
  });
  const second = useAction(({ code }) => verifyMfa(ticket, code.trim().toLowerCase()));
  if (ticket) {
    return (
      <Gate title="Enter your code">
        <form key="code" className="stack" onSubmit={form(second.run)}>
          <p className="muted">
            Open your authenticator app and type the 6-digit code. Lost your phone? Use one of your
            recovery codes instead.
          </p>
          <Field
            label="Code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            autoFocus
          />
          <Problem error={second.error} />
          <Button type="submit" className="wide big" busy={second.busy}>
            Sign in
          </Button>
          <button type="button" className="linklike" onClick={() => setTicket('')}>
            Start again
          </button>
        </form>
      </Gate>
    );
  }
  return (
    <Gate title="Welcome back">
      <form key="password" className="stack" onSubmit={form(first.run)}>
        <Field label="Email" name="email" type="email" autoComplete="username" required autoFocus />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
        <Problem error={first.error} />
        <Button type="submit" className="wide big" busy={first.busy}>
          Sign in
        </Button>
        <div className="row spread wrap">
          <Link to="/forgot">Forgot password?</Link>
          <Link to="/register">New here? Join</Link>
        </div>
      </form>
    </Gate>
  );
}

function Sent({ email }) {
  return (
    <div className="stack sent" role="status">
      <i className="envelope" aria-hidden="true" />
      <p>
        If <b>{email}</b> can be used, an email with a link is on its way. Check spam too.
      </p>
      <Link to="/login">Back to sign in</Link>
    </div>
  );
}

function EmailForm({ path, button, domains }) {
  const [sent, setSent] = useState('');
  const { run, busy, error } = useAction(async ({ email }) => {
    await api(path, { method: 'POST', body: { email } });
    setSent(email);
  });
  if (sent) return <Sent email={sent} />;
  const wrong = fieldError(error, 'email');
  return (
    <form className="stack" onSubmit={form(run)}>
      <Field
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        required
        autoFocus
        hint={domains?.length ? `Use your ${domains.map((d) => `@${d}`).join(' or ')} address` : ''}
        error={wrong}
      />
      <Problem error={wrong ? null : error} />
      <Button type="submit" className="wide big" busy={busy}>
        {button}
      </Button>
      <Link to="/login">I already have an account</Link>
    </form>
  );
}

export function Register() {
  const { email_domains, org_name } = useConfig();
  return (
    <Gate
      title={`Join ${org_name || 'Interval'}`}
      lead="We email you a link first. That proves the address is yours."
      dish="Masala Dosa"
    >
      <EmailForm path="/auth/register" button="Email me a link" domains={email_domains} />
    </Gate>
  );
}

export function Forgot() {
  return (
    <Gate title="Reset your password" lead="We'll email you a link that works for 30 minutes.">
      <EmailForm path="/auth/forgot-password" button="Email me a link" />
    </Gate>
  );
}

/** The secret part of an emailed link is after '#', which browsers never send to a server. */
function useLinkToken() {
  const [token] = useState(() => new URLSearchParams(location.hash.slice(1)).get('token') ?? '');
  useEffect(() => {
    // Out of the address bar and the history too.
    if (token) history.replaceState(history.state, '', location.pathname);
  }, [token]);
  return token;
}

const BadLink = ({ to }) => (
  <div className="stack">
    <Problem error={{ message: 'This link is incomplete, has expired or was already used.' }} />
    <Button to={to}>Get a new link</Button>
  </div>
);

export function Join() {
  const token = useLinkToken();
  const { enter } = useAuth();
  const go = useNavigate();
  const { run, busy, error } = useAction(async ({ name, password }) => {
    const r = await api('/auth/complete', { method: 'POST', body: { token, name, password } });
    go(homeOf(enter(r.user)), { replace: true });
  });
  return (
    <Gate title="Almost there" lead="Pick a name and a password." dish="Full Meals">
      {!token || error?.code === 'LINK_INVALID' ? (
        <BadLink to="/register" />
      ) : (
        <form className="stack" onSubmit={form(run)}>
          <Field
            label="Your name"
            name="name"
            autoComplete="name"
            maxLength={80}
            required
            error={fieldError(error, 'name')}
          />
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={10}
            required
            hint={PASSWORD_HINT}
            error={fieldError(error, 'password')}
          />
          <Problem error={error?.code === 'VALIDATION' ? null : error} />
          <Button type="submit" className="wide big" busy={busy}>
            Start
          </Button>
        </form>
      )}
    </Gate>
  );
}

export function Reset() {
  const token = useLinkToken();
  const go = useNavigate();
  const { run, busy, error } = useAction(async ({ password }) => {
    await api('/auth/reset-password', { method: 'POST', body: { token, password } });
    toast('Password changed. Please sign in.');
    go('/login', { replace: true });
  });
  return (
    <Gate title="Choose a new password" lead="Every other device will be signed out.">
      {!token || error?.code === 'LINK_INVALID' ? (
        <BadLink to="/forgot" />
      ) : (
        <form className="stack" onSubmit={form(run)}>
          <Field
            label="New password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={10}
            required
            hint={PASSWORD_HINT}
            error={fieldError(error, 'password')}
          />
          <Problem error={error?.code === 'VALIDATION' ? null : error} />
          <Button type="submit" className="wide big" busy={busy}>
            Save
          </Button>
        </form>
      )}
    </Gate>
  );
}
