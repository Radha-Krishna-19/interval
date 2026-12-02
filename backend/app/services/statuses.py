"""The order's life, as one table. Anything not listed is impossible.

PAYING -> PLACED -> PREPARING -> READY -> COLLECTED
  |         |           |          +-> EXPIRED    (nobody came: no refund)
  |         +-----------+-> CANCELLED             (refunded in full)
  +-> CANCELLED                                   (never paid: nothing to refund)

The kitchen never sees an order until it is paid.
"""

PAYING, PLACED, PREPARING, READY = "PAYING", "PLACED", "PREPARING", "READY"
COLLECTED, CANCELLED, EXPIRED = "COLLECTED", "CANCELLED", "EXPIRED"

ACTIVE = [PAYING, PLACED, PREPARING, READY]  # counts towards the customer's limit
KITCHEN = [PLACED, PREPARING, READY]  # on the kitchen board

ALLOWED = {
    "staff": {
        PLACED: {PREPARING, CANCELLED},
        PREPARING: {READY, CANCELLED},
        READY: {COLLECTED},
    },
    "customer": {PAYING: {CANCELLED}, PLACED: {CANCELLED}},
}
UNDO = {PREPARING: PLACED, READY: PREPARING}


def can_move(who: str, current: str, to: str) -> bool:
    return to in ALLOWED[who].get(current, set())
