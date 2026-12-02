// Paying for a cart. Two gateways, one ending: the SERVER checks the gateway's signature
// and only then moves the orders to the kitchen. Nothing here can mark anything paid.
//
// test      our pretend gateway: a sheet with a Pay button. No money exists anywhere.
// razorpay  Razorpay's own checkout (test keys only), loaded from their site when needed.
import { useEffect, useRef } from 'react';
import { api } from '../lib/api';
import { rupees } from '../lib/format';
import { clock } from '../lib/time';
import { Button, Problem, Sheet, useAction } from './kit';

const confirm = (payment, gateway_payment_id, signature) =>
  api(`/payments/${payment.id}/confirm`, {
    method: 'POST',
    body: { gateway_payment_id, signature },
  });

let script = null;
function loadRazorpay() {
  script ??= new Promise((done, fail) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = done;
    s.onerror = () => {
      script = null; // allow another try
      fail(new Error('The payment page did not load. Check your connection and try again.'));
    };
    document.head.append(s);
  });
  return script;
}

/** Shows the right "pay" step for this payment. onPaid gets { payment, orders }. */
export function Pay({ payment, open, onPaid, onClose, org }) {
  if (!payment) return null;
  if (payment.gateway === 'razorpay')
    return open ? <Razorpay payment={payment} onPaid={onPaid} onClose={onClose} org={org} /> : null;
  return <TestPay payment={payment} open={open} onPaid={onPaid} onClose={onClose} />;
}

function TestPay({ payment, open, onPaid, onClose }) {
  const pay = useAction(async () => {
    const signed = await api(`/payments/${payment.id}/test-pay`, { method: 'POST' });
    navigator.vibrate?.(20);
    onPaid(await confirm(payment, signed.gateway_payment_id, signed.signature));
  });
  return (
    <Sheet open={open} onClose={onClose} title="Pay" className="pay-sheet">
      <div className="stack">
        <p className="pay-amount num">{rupees(payment.amount)}</p>
        <p className="pay-test">
          <b>Test mode.</b> No real money moves. This screen stands in for UPI or card.
        </p>
        <Problem error={pay.error} />
        <Button className="wide big" busy={pay.busy} onClick={pay.run}>
          Pay {rupees(payment.amount)}
        </Button>
        <Button kind="plain" className="wide" onClick={onClose}>
          Not now
        </Button>
        <p className="small muted">
          Your food is held until {clock(payment.pay_by)}. After that it goes back on sale.
        </p>
      </div>
    </Sheet>
  );
}

function Razorpay({ payment, onPaid, onClose, org }) {
  const handled = useRef(false);
  const after = useRef({ onPaid, onClose });
  useEffect(() => void (after.current = { onPaid, onClose }));
  useEffect(() => {
    let checkout;
    loadRazorpay()
      .then(() => {
        checkout = new window.Razorpay({
          key: payment.key_id,
          order_id: payment.gateway_order_id,
          amount: payment.amount * 100,
          currency: 'INR',
          name: 'Interval',
          description: org || 'Canteen order',
          theme: { color: '#1b5e3b' },
          handler: async (r) => {
            handled.current = true;
            try {
              after.current.onPaid(
                await confirm(payment, r.razorpay_payment_id, r.razorpay_signature),
              );
            } catch (e) {
              after.current.onClose(e);
            }
          },
          modal: { ondismiss: () => !handled.current && after.current.onClose() },
        });
        checkout.open();
      })
      .catch((e) => after.current.onClose(e));
    return () => checkout?.close?.();
  }, [payment, org]);
  return null;
}
