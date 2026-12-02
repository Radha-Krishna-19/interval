"""Every request body. Anything not listed here is refused (extra="forbid")."""

import re
from datetime import date, time
from itertools import pairwise
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from .core.roles import Role


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def _text(low, high):
    return Annotated[
        str,
        StringConstraints(
            strip_whitespace=True,
            min_length=low,
            max_length=high,
            pattern=r"^[^\x00-\x08\x0b-\x1f\x7f]*$",
        ),
    ]


Name = _text(1, 80)
Reason = _text(3, 200)
Slug = Annotated[str, StringConstraints(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$", max_length=40)]
Id = Annotated[str, StringConstraints(pattern=r"^[a-z0-9_-]{1,60}$")]
# Whole rupees as int: exact, so sums can't drift the way floats do.
Rupees = Annotated[int, Field(ge=1, le=100_000, strict=True)]


def _no_alias(v: str) -> str:
    v = v.lower()
    if "+" in v.split("@")[0]:  # me+1@, me+2@ would be many accounts for one person
        raise ValueError("Use your address without a +")
    return v


Email = Annotated[EmailStr, Field(max_length=120), AfterValidator(_no_alias)]
Token = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]


def _password(v: str) -> str:
    if len(v) < 10:
        raise ValueError("Use at least 10 characters")
    if len(v.encode()) > 72:
        raise ValueError("Use at most 72 bytes")  # bcrypt ignores anything after 72
    if len(set(v.lower())) < 5:
        raise ValueError("Too easy to guess")
    return v


# strip_whitespace=False: spaces are allowed in a passphrase.
Password = Annotated[
    str, StringConstraints(strip_whitespace=False, max_length=200), AfterValidator(_password)
]
AnyPassword = Annotated[
    str, StringConstraints(strip_whitespace=False, min_length=1, max_length=200)
]


# ---- accounts ----
# A 6-digit authenticator code, or a one-time recovery code like "3f9a1-c07be".
MfaCode = Annotated[str, StringConstraints(pattern=r"^(\d{6}|[0-9a-f]{5}-[0-9a-f]{5})$")]


class MfaCodeIn(Body):
    code: MfaCode


class MfaVerifyIn(Body):
    ticket: Token
    code: MfaCode


class MfaOffIn(Body):
    password: AnyPassword
    code: MfaCode


class EmailIn(Body):
    email: Email


class LoginIn(Body):
    email: Email
    password: AnyPassword


class CompleteIn(Body):
    token: Token
    name: Name
    password: Password


class ResetIn(Body):
    token: Token
    password: Password


class ChangePasswordIn(Body):
    current_password: AnyPassword
    new_password: Password


class ConfirmPasswordIn(Body):
    password: AnyPassword


class InviteIn(Body):
    email: Email
    role: Literal[Role.CREW, Role.MANAGER, Role.ADMIN]
    canteen_id: Slug | None = None

    @model_validator(mode="after")
    def canteen_matches_role(self):
        if (self.role == Role.ADMIN) == (self.canteen_id is not None):
            raise ValueError("Crew and managers need a canteen; admins must not have one")
        return self


class UserUpdate(Body):
    active: bool | None = None
    role: Role | None = None
    canteen_id: Slug | None = None


def _plain_minutes(v: time) -> time:
    if v.tzinfo or v.second or v.microsecond:
        raise ValueError("Use HH:MM")
    return v


# ---- canteens ----
class Hours(Body):
    day: int = Field(ge=0, le=6, description="0 = Monday")
    open: time
    close: time

    @field_validator("open", "close")
    @classmethod
    def plain_minutes(cls, v: time):
        return _plain_minutes(v)

    @model_validator(mode="after")
    def open_first(self):
        if self.close <= self.open:
            raise ValueError("Closing time must be after opening time")
        return self


def _no_overlap(hours: list[Hours]) -> list[Hours]:
    ordered = sorted(hours, key=lambda h: (h.day, h.open))
    for a, b in pairwise(ordered):
        if a.day == b.day and b.open < a.close:
            raise ValueError("Opening hours overlap")
    return ordered


HoursList = Annotated[list[Hours], Field(max_length=28), AfterValidator(_no_overlap)]
ImageUrl = Annotated[str, StringConstraints(pattern=r"^https://[^\s\"'<>]{4,500}$")]


class CanteenFields(Body):
    description: _text(0, 200) = ""
    image_url: ImageUrl | None = None
    hours: HoursList = []
    holidays: Annotated[list[date], Field(max_length=100)] = []
    # How many orders the kitchen really cooks at once. Drives the wait estimate.
    kitchen_lanes: int = Field(3, ge=1, le=20)
    # Above this wait, new orders are refused until the queue shrinks (overload guard).
    max_wait_minutes: int = Field(25, ge=5, le=120)
    orders_paused: bool = False


class CanteenIn(CanteenFields):
    id: Slug
    name: Name


class CanteenUpdate(Body):
    """Everything optional, NO defaults: a missing field must stay as it was."""

    name: Name | None = None
    description: _text(0, 200) | None = None
    image_url: ImageUrl | None = None
    hours: HoursList | None = None
    holidays: Annotated[list[date], Field(max_length=100)] | None = None
    kitchen_lanes: int | None = Field(None, ge=1, le=20)
    max_wait_minutes: int | None = Field(None, ge=5, le=120)
    orders_paused: bool | None = None
    active: bool | None = None


class PauseIn(Body):
    paused: bool


# ---- menu ----
class MenuItemIn(Body):
    name: Name
    description: _text(0, 300) = ""
    category: Name
    price: Rupees
    food_type: Literal["veg", "egg", "non-veg"]
    # Free text the manager writes, e.g. "Contains peanuts". Shown on the dish, never guessed.
    note: _text(0, 120) = ""
    image_url: ImageUrl | None = None
    prep_minutes: int = Field(
        8,
        ge=1,
        le=60,
        description="Minutes to make or serve ONE order (bulk-cooked dishes: serving time)",
    )
    daily_stock: int | None = Field(None, ge=0, le=10_000, description="None = unlimited")
    available: bool = True


class MenuItemUpdate(Body):
    name: Name | None = None
    description: _text(0, 300) | None = None
    category: Name | None = None
    price: Rupees | None = None
    food_type: Literal["veg", "egg", "non-veg"] | None = None
    note: _text(0, 120) | None = None
    image_url: ImageUrl | None = None
    prep_minutes: int | None = Field(None, ge=1, le=60)
    daily_stock: int | None = Field(None, ge=0, le=10_000)
    available: bool | None = None


class AvailabilityIn(Body):
    available: bool


class CounterSaleIn(Body):
    qty: int = Field(ge=1, le=500)


class DealIn(Body):
    price: Rupees
    minutes: int = Field(ge=10, le=720)


class ComboIn(Body):
    name: Name
    item_ids: Annotated[list[Id], Field(min_length=2, max_length=4)]
    price: Rupees

    @field_validator("item_ids")
    @classmethod
    def different(cls, v: list[str]):
        if len(set(v)) != len(v):
            raise ValueError("Pick different dishes")
        return v


class PlateIn(Body):
    canteen_id: Slug
    item_ids: Annotated[list[Id], Field(min_length=1, max_length=20)]


# ---- orders ----
class OrderLineIn(Body):
    item_id: Id
    qty: int = Field(ge=1, le=10, strict=True)


class CanteenOrderIn(Body):
    """Only WHAT. Prices and times never come from the browser."""

    canteen_id: Slug
    items: Annotated[list[OrderLineIn], Field(min_length=1, max_length=20)]
    note: _text(0, 140) = ""

    @model_validator(mode="after")
    def unique_items(self):
        ids = [i.item_id for i in self.items]
        if len(ids) != len(set(ids)):
            raise ValueError("Each item may appear once; use qty")
        return self


class CheckoutIn(Body):
    orders: Annotated[list[CanteenOrderIn], Field(min_length=1, max_length=3)]
    # What the customer saw. Only used to STOP a surprise, never to set a price.
    expected_total: int | None = Field(None, ge=0, le=10_000_000, strict=True)

    @model_validator(mode="after")
    def unique_canteens(self):
        ids = [o.canteen_id for o in self.orders]
        if len(ids) != len(set(ids)):
            raise ValueError("One order per canteen")
        return self


GatewayId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_]{6,60}$")]


class PaidIn(Body):
    """What the gateway's checkout hands the browser after a payment."""

    gateway_payment_id: GatewayId
    signature: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]


class AdvanceIn(Body):
    to: Literal["PREPARING", "READY"]


class CancelIn(Body):
    reason: Reason | None = None


class CollectIn(Body):
    code: Annotated[str, StringConstraints(pattern=r"^[0-9]{6}$")]


class OverrideIn(Body):
    reason: Reason


class RatingIn(Body):
    item_id: Id
    stars: int = Field(ge=1, le=5, strict=True)


class RateIn(Body):
    ratings: Annotated[list[RatingIn], Field(min_length=1, max_length=20)]

    @model_validator(mode="after")
    def once_each(self):
        ids = [r.item_id for r in self.ratings]
        if len(ids) != len(set(ids)):
            raise ValueError("Rate each dish once")
        return self


# ---- you ----
class ProfileIn(Body):
    diet: Literal["all", "egg", "veg"] = "all"
    monthly_budget: int | None = Field(None, ge=100, le=100_000, strict=True)
    ideas: bool = True


IDEMPOTENCY_KEY = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
