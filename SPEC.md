# Interval: specification

Order and pay for canteen food from your phone, then pick it up when it's ready, without
standing in the queue. For any organisation's canteens: **one copy = one organisation**, and
its name, time zone, email domains and canteens are settings. The first installation is
Amrita Vishwa Vidyapeetham, Coimbatore (students join with their `@cb.students.amrita.edu`
mail). It started as Campus Bites.

## Roles
| Role | Can do |
|---|---|
| customer (student, employee, visitor) | order, pay, track, cancel before cooking (refunded), see own spending |
| crew | own canteen: cook, hand over, mark sold out, counter sales, pause orders |
| manager | crew + own canteen's menu, hours, crew accounts, sales |
| admin | everything, for every canteen |

Crew and managers get **404** for anything belonging to another canteen.

## Rules
1. **Joining** starts with a link sent to an allowed email domain. For a `student` domain the roll number is the address's first part: `cb.sc.u4cse23134@…` → `CB.SC.U4CSE23134`.
2. **Prices** always come from the database, in whole rupees. An order keeps the price it was placed at.
3. **No pickup times to book.** Booked slots fail in a real canteen: everyone picks the bell time. An order joins the queue; its middle estimate = now + (cooking still ahead ÷ orders the kitchen cooks at once) + its slowest dish. A dish's time is the median of its last 30 real cooks (start cooking → ready, 14 days, at least 5 of them, under 2 h); until then, the manager's number. The promise is a range: the 15th to 85th percentile of the canteen's last 60 promise errors (without 10 of them: −20% / +30%). Shown before paying; the ticket re-estimates from the live queue and warns when it will miss the range; *late* = past the range. Managers see the share of orders ready inside their range (7 days).
4. **Overload guard:** if the wait would pass the manager's limit (default 25 min), new orders are refused with the current wait, until the queue shrinks. Race-safe: every checkout at a canteen writes one shared document, so two last orders can't both slip in.
5. **Stock** per dish per day, shared with walk-in sales. `null` means unlimited.
6. At most **3 active orders** per customer. One order per canteen in a cart, one payment for the cart.
7. Checkout is one transaction with an `Idempotency-Key`: all or nothing, and never twice.
8. **Payment in the app, test mode only.** `PAYING → PLACED → PREPARING → READY → COLLECTED`. The kitchen never sees an unpaid order. The gateway signs `gateway order id | payment id`; we verify it (and the webhook's body signature) before anything moves. Not paid in 10 minutes → cancelled, food back on sale. Live Razorpay keys are refused at startup.
9. **Refunds:** cancelled after paying, by anyone, before collection → refunded in full, exactly once (claimed, then sent under a 2-minute lease; failures retried). Customers cancel only before cooking starts; staff until READY, with a reason.
10. **No-show:** READY and not collected for 30 minutes → EXPIRED, no refund, counted. The rule is shown before paying. Unfinished 2 h after ordering → CANCELLED and refunded: not the customer's fault.
11. **Pickup code**: 6 digits, shown only to the customer, only when READY, 5 attempts. A manager can hand over without it, with a logged reason.
12. **Last plates:** a manager's lower price for 10 minutes to 12 hours. It ends by itself. Suggested only after 60% of the day, with over 40% unsold.
13. **Combos:** 2 to 4 dishes of one canteen, cheaper than separately. Applied by the server, biggest saving first; one plate counts in one combo.
14. **Price surprise:** a checkout may carry the total the customer saw. If the real total differs, nothing is ordered (`PRICE_CHANGED`).
15. **Ideas on the plate:** at most two pairings, never a food type they don't eat, something sold out or over their monthly budget. Pairings need 5+ shared orders in 60 days, 15% confidence and lift 1.1. None once they have a combo. Never added for them.
16. **Dish notes** ("Contains peanuts") are written by the manager and shown as written. The app does not guess allergens or nutrition.
17. **Ratings:** once per collected order, only its own dishes, shown as an average.
18. **Wall display:** public, token numbers only.

## Look and motion
- Style: soft clay with a bento grid. Banana-leaf green, turmeric yellow (only "do this" and "ready"), steel greys. Anek Latin, self-hosted. Light and dark.
- Dishes are drawn; a manager's real photo replaces the drawing. No AI-made photos.
- Signature motions: classes part on the opening page, dish thrown onto the plate, the pickup drum, yellow flood on READY, ticket flip, stamp. Everything else is quiet. `prefers-reduced-motion` turns all of it off.

## Security
- Access token 15 min + rotating refresh token 14 days, both httpOnly, SameSite=Strict cookies. A replayed refresh token ends the session. Role, account and session are read from the database on every request, so signing out or disabling someone works at once.
- bcrypt(12), 10 to 72 bytes. Same answer and timing whether or not an account exists.
- Login: 10 wrong tries / 15 min per account. Attempts are counted before they are checked. Per-IP limits are generous because a campus shares an IP.
- Email links: stored hashed, single use, after `#` in the URL.
- CSRF: exact `Origin` on every changing request and on sockets. No CORS: the website and API share one address.
- Every body is validated and unknown fields refused; 100 kB limit; security headers; errors never show internals.
- Live updates carry only an order's id, canteen and status. The server picks the rooms, and re-checks access every 30 s.
- Unsafe settings (short secret, `*` origins, http in production) stop the server from starting.

- Diet choice and budget are private: staff and admins never receive them, and deleting the account erases them.
- The website is served under its own CSP (own files only, no inline scripts). No path from a visitor touches the disk except hashed assets.
- Payments: the browser can't mark anything paid; only a valid gateway signature can. The webhook has no login and no Origin, so its body must carry Razorpay's HMAC signature. Card and UPI details never reach this server.

## Known limits
- Rate limits live in memory: run one server process.
- Someone can use up another person's login tries or reset emails for a while. Resetting still works once the hour passes.
- Test mode only: real money needs the canteen's own Razorpay account (KYC).
- Email addresses are trusted to belong to one person each (no `+` aliases).
