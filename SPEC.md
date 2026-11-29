# Interval: specification

Order food ahead from your organisation's own canteens and pick it up without queueing.
It started for one college and is written so that **any organisation can run its own copy**:
name, time zone, email domains and canteens are settings. One copy = one organisation.

## Roles
| Role | Can do |
|---|---|
| customer (student, faculty, employee) | order, track, cancel before cooking, see own spending |
| crew | own canteen: cook, hand over, mark sold out, counter sales, pause orders |
| manager | crew + own canteen's menu, hours, crew accounts, sales |
| admin | everything, for every canteen |

Crew and managers get **404** for anything belonging to another canteen.

## Rules
1. **Joining** starts with a link sent to an allowed email domain. Students' roll numbers come from that address.
2. **Prices** always come from the database, in whole rupees. An order keeps the price it was placed at.
3. **Pickup slots** are for today, in the organisation's time zone, and each holds a limited number of orders.
4. **Stock** per dish per day, shared with walk-in sales. `null` means unlimited.
5. At most **3 active orders** per customer. One order per canteen in a cart.
6. Checkout is one transaction with an `Idempotency-Key`: all or nothing, and never twice.
7. `PLACED → PREPARING → READY → COLLECTED`. Customers cancel while PLACED; staff until READY, with a reason. Undo: 10 s, same person.
8. **Pickup code**: 6 digits, shown only to the customer, only when READY, 5 attempts. A manager can hand over without it, with a logged reason.
9. READY and not collected for 30 minutes (from the slot *and* from when it was ready) → EXPIRED, counted as a no-show. Unfinished 2 h after the slot → CANCELLED, not the customer's fault.
10. **Payment** is at the counter. Online payment is not implemented.
11. **Intervals:** a customer's weekly free gaps, at most 28, no overlaps. The app pre-selects the first free pickup time inside one.
12. **Last plates:** a manager's lower price for 10 minutes to 12 hours. It ends by itself. Suggested only after 60% of the day, with over 40% unsold.
13. **Combos:** 2 to 4 dishes of one canteen, cheaper than separately. Applied by the server, biggest saving first; one plate counts in one combo.
14. **Price surprise:** a checkout may carry the total the customer saw. If the real total differs, nothing is ordered (`PRICE_CHANGED`).
15. **Ideas on the plate:** at most two pairings and one swap. Never an allergen, a food type they don't eat, something sold out or over the monthly budget. Pairings need 5+ shared orders in 60 days, 15% confidence and lift 1.1. A swap is the same kind of dish, not dearer, better in protein or fibre and worse in nothing. None once they have a combo. Never added for them.
16. **Ratings:** once per collected order, only its own dishes, shown as an average.
17. **Wall display:** public, token numbers only.

## Look and motion
- Style: soft clay with a bento grid. Banana-leaf green, turmeric yellow (only "do this" and "ready"), steel greys. Anek Latin, self-hosted. Light and dark.
- Dishes are drawn; a manager's real photo replaces the drawing. No AI-made photos.
- Signature motions: classes part on the opening page, dish thrown onto the plate, the pickup drum, yellow flood on READY, ticket flip, stamp. Everything else is quiet. `prefers-reduced-motion` turns all of it off.
- Calories are hidden unless switched on.

## Security
- Access token 15 min + rotating refresh token 14 days, both httpOnly, SameSite=Strict cookies. A replayed refresh token ends the session. Role, account and session are read from the database on every request, so signing out or disabling someone works at once.
- bcrypt(12), 10 to 72 bytes. Same answer and timing whether or not an account exists.
- Login: 10 wrong tries / 15 min per account. Attempts are counted before they are checked. Per-IP limits are generous because a campus shares an IP.
- Email links: stored hashed, single use, after `#` in the URL.
- CSRF: exact `Origin` on every changing request and on sockets. No CORS: the website and API share one address.
- Every body is validated and unknown fields refused; 100 kB limit; security headers; errors never show internals.
- Live updates carry only an order's id, canteen and status. The server picks the rooms, and re-checks access every 30 s.
- Unsafe settings (short secret, `*` origins, http in production) stop the server from starting.

- Allergies, budget and timetable are private: staff and admins never receive them, and deleting the account erases them.
- The website is served under its own CSP (own files only, no inline scripts). No path from a visitor touches the disk except hashed assets.
- The optional meal helper: off by default, https only in production, sees no identity, answers with list numbers, 20 an hour per person, falls back to rules.

## Known limits
- Rate limits live in memory: run one server process.
- Someone can use up another person's login tries or reset emails for a while. Resetting still works once the hour passes.
- Meal suggestions are fixed rules, not AI and not medical advice.
- Email addresses are trusted to belong to one person each (no `+` aliases).
