"""AIOps helper: turn firing alerts into a ready-to-file incident ticket.

1. `parse_alerts` reads Prometheus' alert list.
2. `scrub` removes anything personal or secret before text goes anywhere.
3. `triage` is plain rules: it picks the most likely cause and the first checks. It always works.
4. `polish` OPTIONALLY asks an AI model to write the summary in clear words. If the model is
   missing, slow or returns rubbish, the rules' own text is used. The AI never decides severity
   or the cause; it only rewrites. `tests/data/incidents.json` measures the rules.
"""

import re
from collections.abc import Callable

SEVERITY = {"critical": 0, "warning": 1}

# alert name -> (what it means, first checks, who is hurt). Mirrors deploy/monitoring/alerts.yml.
PLAYBOOK = {
    "AppDown": (
        "The app is not answering",
        [
            "Is the container/process running?",
            "Does /api/health answer?",
            "Is the metrics token the same in .env and Prometheus?",
        ],
        "Nobody can order",
    ),
    "HighErrorRate": (
        "Many requests fail with server errors",
        [
            "Open the Grafana error-share panel: which route?",
            "Check the JSON logs for that route",
            "Is MongoDB reachable?",
        ],
        "Some orders and pages fail",
    ),
    "SlowRequests": (
        "Requests are slow",
        [
            "Which route has the high p95 in Grafana?",
            "Is MongoDB slow or the server busy?",
            "Look for a recent deploy",
        ],
        "Pages and checkout feel stuck",
    ),
    "KitchenTurningPeopleAway": (
        "A kitchen is refusing orders because it is full",
        [
            "Which canteen: see interval_orders_rejected_total",
            "Add lanes or raise the wait limit for that canteen",
            "Tell the kitchen manager",
        ],
        "Students are told to come back later",
    ),
    "ReadyTimeEstimateOff": (
        "Promised ready times are often wrong",
        [
            "Compare the estimate-accuracy report with the menu prep minutes",
            "Check whether a new dish or a slow hour changed cooking time",
        ],
        "Students wait longer than promised",
    ),
    "RefundsStuck": (
        "Refunds are not completing",
        [
            "Is the payment gateway up?",
            "List orders with a pending refund",
            "Retry the refund job once the gateway answers",
        ],
        "Students are owed money",
    ),
}
# When several alerts fire together, the first of these that is present is the likely root.
ROOT_ORDER = [
    "AppDown",
    "HighErrorRate",
    "SlowRequests",
    "RefundsStuck",
    "KitchenTurningPeopleAway",
    "ReadyTimeEstimateOff",
]

_SECRETS = [
    (re.compile(r"[\w.+-]+@[\w-]+(\.[\w-]+)+"), "[email]"),
    (re.compile(r"(?i)bearer\s+[\w.~+/=-]+"), "Bearer [token]"),
    (re.compile(r"\b[0-9a-f]{24,}\b", re.I), "[id]"),
    (re.compile(r"\b(?:user|order|combo)_[0-9a-f]{8,}\b", re.I), "[id]"),
    (re.compile(r"\b\d{1,3}(?:\.\d{1,3}){3}\b"), "[ip]"),
]


def scrub(text: str) -> str:
    for pattern, label in _SECRETS:
        text = pattern.sub(label, text)
    return text


def parse_alerts(payload: dict) -> list[dict]:
    """Prometheus /api/v1/alerts JSON -> [{name, severity, summary}] for alerts that are firing."""
    found = []
    for a in payload.get("data", {}).get("alerts", []):
        if a.get("state") != "firing":
            continue
        labels, notes = a.get("labels", {}), a.get("annotations", {})
        found.append(
            {
                "name": labels.get("alertname", "unknown"),
                "severity": labels.get("severity", "warning"),
                "summary": scrub(notes.get("summary", "")),
            }
        )
    return found


def triage(alerts: list[dict]) -> dict | None:
    """Rules only. Returns a ticket dict, or None when nothing is firing."""
    if not alerts:
        return None
    names = {a["name"] for a in alerts}
    root = next((n for n in ROOT_ORDER if n in names), sorted(names)[0])
    meaning, checks, impact = PLAYBOOK.get(
        root, ("An alert is firing", ["Open the alert in Prometheus"], "Unknown")
    )
    worst = min((a["severity"] for a in alerts), key=lambda s: SEVERITY.get(s, 2))
    others = sorted(names - {root})
    return {
        "title": f"{root}: {meaning}",
        "severity": worst,
        "root_alert": root,
        "also_firing": others,
        "customer_impact": impact,
        "first_checks": checks,
        "summary": f"{meaning}." + (f" Also firing: {', '.join(others)}." if others else ""),
    }


def polish(ticket: dict, write: Callable[[str], str] | None) -> dict:
    """Let a language model reword the summary. Any failure keeps the rule-based text."""
    if write is None:
        return {**ticket, "written_by": "rules"}
    prompt = (
        "Rewrite this incident summary in two clear sentences for a canteen manager. "
        "Do not add facts, names or numbers.\n"
        + scrub(ticket["summary"] + " Impact: " + ticket["customer_impact"])
    )
    try:
        text = scrub(write(prompt)).strip()
    except Exception:
        text = ""
    if not 20 <= len(text) <= 600:  # empty or runaway answers are rejected
        return {**ticket, "written_by": "rules"}
    return {**ticket, "summary": text, "written_by": "model"}


def render(ticket: dict) -> str:
    checks = "\n".join(f"  {i}. {c}" for i, c in enumerate(ticket["first_checks"], 1))
    return (
        f"[{ticket['severity'].upper()}] {ticket['title']}\n"
        f"Impact: {ticket['customer_impact']}\n{ticket['summary']}\nFirst checks:\n{checks}"
    )
