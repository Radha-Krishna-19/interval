import { render, screen } from '@testing-library/react';
import { Board } from './Status';

const base = {
  at: '2026-12-03T05:30:00Z',
  refunds_pending: 0,
  canteens: [
    {
      id: 'north',
      name: 'North',
      stages: { PAYING: 1, PLACED: 12, PREPARING: 3, READY: 0 },
      on_time_share: 0.5,
      attention: ['12 paid orders are waiting for a cook. Add a cook or pause orders.'],
    },
    {
      id: 'south',
      name: 'South',
      stages: { PAYING: 0, PLACED: 0, PREPARING: 0, READY: 0 },
      on_time_share: null,
      attention: [],
    },
  ],
};

test('shows what needs attention in words, and says all clear otherwise', () => {
  render(<Board data={base} />);
  expect(screen.getByText(/waiting for a cook. Add a cook/)).toBeInTheDocument();
  expect(screen.getByText('All clear')).toBeInTheDocument();
  expect(screen.getByText('50%')).toBeInTheDocument();
  expect(screen.getByText(/orders were ready inside their promised range/)).toBeInTheDocument();
  expect(screen.getByText(/Not enough finished orders/)).toBeInTheDocument();
});

test('refunds are called out only when some are waiting', () => {
  const { rerender } = render(<Board data={base} />);
  expect(screen.queryByText('Refunds waiting')).toBe(null);
  rerender(<Board data={{ ...base, refunds_pending: 1 }} />);
  expect(screen.getByText('Refunds waiting')).toBeInTheDocument();
  expect(screen.getByText(/refund is not finished/)).toBeInTheDocument();
});
