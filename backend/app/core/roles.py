"""Who can do what. Roles are read from the database on every request."""

from dataclasses import dataclass
from enum import StrEnum

from .errors import not_found


class Role(StrEnum):
    CUSTOMER = "customer"  # students, faculty, employees: anyone who eats
    CREW = "crew"  # one canteen's kitchen and counter
    MANAGER = "manager"  # one canteen: menu, hours, crew, sales
    ADMIN = "admin"  # every canteen in the organisation


KITCHEN = (Role.CREW, Role.MANAGER, Role.ADMIN)
MANAGEMENT = (Role.MANAGER, Role.ADMIN)


@dataclass(frozen=True)
class Actor:
    id: str
    role: Role
    canteen_id: str | None
    session_id: str

    @property
    def is_staff(self) -> bool:
        return self.role in KITCHEN


def ensure_canteen(actor: Actor, canteen_id: str, what="Canteen") -> None:
    """Crew and managers only reach their OWN canteen.

    404, not 403: a 403 would confirm that the thing exists.
    """
    if actor.role == Role.ADMIN:
        return
    if not actor.is_staff or actor.canteen_id != canteen_id:
        raise not_found(what)
