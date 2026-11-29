// "Add to plate", with everything that should happen around it.
import { api } from './api';
import { cartStore, saveCart, setQty } from './cart';
import { flyToPlate } from './motion';
import { toast } from '../ui/kit';

/** qty is the new number, or '+1' for one more. `from` is the button that was tapped. */
export function putOnPlate(item, qty, from) {
  const cart = cartStore.get();
  const had = cart.lines[item.id]?.qty ?? 0;
  const wanted = qty === '+1' ? had + 1 : qty;
  const result = setQty(cart, item, wanted);
  if (result.refused) return toast(result.refused, { kind: 'bad' });
  saveCart(result.cart);
  if (wanted > had) {
    flyToPlate(from?.closest('.tile, .combo')?.querySelector('.dish'));
    navigator.vibrate?.(10);
  }
}

/** Put a past order back on the plate, with whatever is still on the menu today. */
export async function orderAgain(order) {
  const { items } = await api(`/canteens/${order.canteen_id}/menu`);
  let cart = cartStore.get();
  const missing = [];
  for (const line of order.items) {
    const item = items.find((i) => i.id === line.item_id);
    const result =
      item && !item.sold_out
        ? setQty(cart, item, Math.min(line.qty, item.stock_left ?? line.qty))
        : { refused: true };
    if (result.refused) missing.push(line.name);
    else cart = result.cart;
  }
  saveCart(cart);
  if (missing.length === order.items.length) {
    toast('None of that is available right now', { kind: 'bad' });
    return false;
  }
  if (missing.length) toast(`Not available now: ${missing.join(', ')}`);
  return true;
}
