import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';

const calls = [];
vi.mock('../lib/api', () => ({
  whenSignedOut: () => {},
  api: vi.fn(async (path, options) => {
    calls.push([path, options?.body]);
    if (path === '/auth/login') {
      return options.body.email === 'plain@x.edu'
        ? { user: { id: 'u1', role: 'customer', name: 'P' } }
        : { mfa_required: true, ticket: 'ticket-1' };
    }
    if (path === '/auth/mfa/verify') return { user: { id: 'u2', role: 'manager', name: 'M' } };
    throw new Error(`unexpected ${path}`);
  }),
}));

const { AuthProvider } = await import('../lib/auth');
const { Login } = await import('./Auth');

const show = () =>
  render(
    <MemoryRouter>
      <AuthProvider>
        <Login />
      </AuthProvider>
    </MemoryRouter>,
  );

beforeEach(() => (calls.length = 0));

test('a person with two-step sign-in is asked for a code after the password', async () => {
  show();
  await userEvent.type(screen.getByLabelText('Email'), 'boss@x.edu');
  await userEvent.type(screen.getByLabelText('Password'), 'correct-horse-battery');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  expect(await screen.findByText('Enter your code')).toBeInTheDocument();
  expect(screen.queryByLabelText('Password')).toBe(null); // the password step is gone

  await userEvent.type(screen.getByLabelText('Code'), ' 123456 ');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  const verify = calls.find(([path]) => path === '/auth/mfa/verify');
  expect(verify[1]).toEqual({ ticket: 'ticket-1', code: '123456' }); // trimmed
});

test('"Start again" goes back to the password step', async () => {
  show();
  await userEvent.type(screen.getByLabelText('Email'), 'boss@x.edu');
  await userEvent.type(screen.getByLabelText('Password'), 'correct-horse-battery');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Start again' }));
  expect(screen.getByLabelText('Password')).toBeInTheDocument();
});

test('without two-step sign-in nothing extra is asked', async () => {
  show();
  await userEvent.type(screen.getByLabelText('Email'), 'plain@x.edu');
  await userEvent.type(screen.getByLabelText('Password'), 'correct-horse-battery');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(calls.some(([path]) => path === '/auth/mfa/verify')).toBe(false);
  expect(screen.queryByText('Enter your code')).toBe(null);
});
