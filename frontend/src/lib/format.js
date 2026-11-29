export const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : word.endsWith('h') ? 'es' : 's'}`;
export const ALLERGENS = ['dairy', 'gluten', 'nuts', 'soy', 'egg', 'fish'];

export const STATUS = {
  PLACED: 'Order received',
  PREPARING: 'Being cooked',
  READY: 'Ready to collect',
  COLLECTED: 'Collected',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Not collected',
};
export const isActive = (o) => ['PLACED', 'PREPARING', 'READY'].includes(o.status);
