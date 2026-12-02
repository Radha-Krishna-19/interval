export const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : word.endsWith('h') ? 'es' : 's'}`;

export const STATUS = {
  PAYING: 'Waiting for payment',
  PLACED: 'Paid. In the queue',
  PREPARING: 'Being cooked',
  READY: 'Ready to collect',
  COLLECTED: 'Collected',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Not collected',
};
export const isActive = (o) => ['PAYING', 'PLACED', 'PREPARING', 'READY'].includes(o.status);
