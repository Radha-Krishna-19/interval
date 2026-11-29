"""The order's life, as one table. Anything not listed is impossible.

PLACED -> PREPARING -> READY -> COLLECTED
  |           |          +-> EXPIRED    (nobody came)
  +-----------+-> CANCELLED             (customer: only while PLACED)
"""

PLACED, PREPARING, READY = "PLACED", "PREPARING", "READY"
COLLECTED, CANCELLED, EXPIRED = "COLLECTED", "CANCELLED", "EXPIRED"

ACTIVE = [PLACED, PREPARING, READY]

ALLOWED = {
    "staff": {
        PLACED: {PREPARING, CANCELLED},
        PREPARING: {READY, CANCELLED},
        READY: {COLLECTED},
    },
    "customer": {PLACED: {CANCELLED}},
}
UNDO = {PREPARING: PLACED, READY: PREPARING}


def can_move(who: str, current: str, to: str) -> bool:
    return to in ALLOWED[who].get(current, set())
