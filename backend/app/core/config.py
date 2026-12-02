"""Settings, read once from the environment. Bad settings stop the app at startup."""

from functools import cached_property
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    env: Literal["development", "test", "production"] = "development"
    mongo_url: str
    db_name: str = "interval"
    # No default on purpose: a guessable secret would let anyone forge a login.
    secret_key: str = Field(min_length=32)

    org_name: str = "Your College"
    # The built website (frontend/dist). Empty = API only, as in development and tests.
    web_dir: str = ""
    timezone: str = "Asia/Kolkata"
    # SQL copy for reports, e.g. mysql+pymysql://user:pass@host/interval_ops
    ops_database_url: str = "sqlite:///ops.db"
    # "students.example.edu=student,example.edu=faculty": who may join, and as what
    email_domains: str
    web_origins: str = "http://localhost:3000"

    # Payments. "test" = a built-in pretend gateway (no keys, no money). "razorpay" = the
    # real Razorpay checkout with TEST keys. Live keys are refused: this build moves no money.
    payments: Literal["test", "razorpay"] = "test"
    razorpay_key_id: str = ""
    razorpay_key_secret: str = ""
    razorpay_webhook_secret: str = ""

    # Secret that lets Prometheus read /api/metrics. Empty = the endpoint refuses everyone.
    metrics_token: str = ""

    # Roles asked to turn on two-step sign-in, e.g. "admin,manager". Empty = optional for all.
    mfa_roles: str = ""

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    mail_from: str = ""

    @cached_property
    def origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.web_origins.split(",") if o.strip()]

    @cached_property
    def domain_groups(self) -> dict[str, str]:
        pairs = [p.split("=") for p in self.email_domains.split(",") if p.strip()]
        if not pairs or any(len(p) != 2 or not p[0].strip() or not p[1].strip() for p in pairs):
            raise ValueError("EMAIL_DOMAINS must look like 'domain=group,domain=group'")
        return {domain.strip().lower(): group.strip() for domain, group in pairs}

    @cached_property
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.timezone)

    @property
    def is_production(self) -> bool:
        return self.env == "production"

    @model_validator(mode="after")
    def refuse_unsafe(self):
        _ = self.domain_groups, self.tz  # fail now, not on the first request
        if self.payments == "razorpay":
            if not (self.razorpay_key_id and self.razorpay_key_secret):
                raise ValueError("RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are needed")
            if not self.razorpay_key_id.startswith("rzp_test_"):
                raise ValueError(
                    "Only Razorpay TEST keys (rzp_test_...) are allowed: no real money"
                )
        if self.metrics_token and len(self.metrics_token) < 24:
            raise ValueError("METRICS_TOKEN must be at least 24 characters")
        if not self.origins or "*" in self.origins:
            raise ValueError("WEB_ORIGINS must list exact origins, never *")
        if self.is_production:
            if any(not o.startswith("https://") for o in self.origins):
                raise ValueError("WEB_ORIGINS must be https in production")
            if "change-me" in self.secret_key or len(set(self.secret_key)) < 12:
                raise ValueError("SECRET_KEY must be a real random secret in production")
            if not (self.smtp_host and self.mail_from):
                raise ValueError("SMTP_HOST and MAIL_FROM are required in production")
        return self
