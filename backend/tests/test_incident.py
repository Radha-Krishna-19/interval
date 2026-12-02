import json
from pathlib import Path

from app.ops import incident as i

CASES = json.loads((Path(__file__).parent / "data" / "incidents.json").read_text())


def alerts(pairs):
    return [{"name": n, "severity": s, "summary": ""} for n, s in pairs]


def test_the_rules_pick_the_right_root_cause_on_every_case():
    wrong = []
    for c in CASES:
        t = i.triage(alerts(c["alerts"]))
        if (t["root_alert"], t["severity"]) != (c["root"], c["severity"]):
            wrong.append(c)
    assert not wrong, f"{len(CASES) - len(wrong)}/{len(CASES)} correct, wrong: {wrong}"


def test_every_playbook_alert_exists_in_the_alert_rules():
    import yaml

    rules = yaml.safe_load((Path(__file__).parents[2] / "deploy/monitoring/alerts.yml").read_text())
    defined = {r["alert"] for g in rules["groups"] for r in g["rules"]}
    assert defined == set(i.PLAYBOOK) == set(i.ROOT_ORDER)


def test_nothing_firing_makes_no_ticket():
    assert i.triage([]) is None


def test_parse_keeps_only_firing_alerts_and_scrubs_the_summary():
    payload = {
        "data": {
            "alerts": [
                {
                    "state": "firing",
                    "labels": {"alertname": "AppDown", "severity": "critical"},
                    "annotations": {"summary": "down; owner a.b@students.edu from 10.0.0.7"},
                },
                {"state": "pending", "labels": {"alertname": "SlowRequests"}, "annotations": {}},
            ]
        }
    }
    [a] = i.parse_alerts(payload)
    assert a["name"] == "AppDown" and "a.b@" not in a["summary"] and "10.0.0.7" not in a["summary"]


def test_scrub_removes_secrets():
    s = i.scrub(
        "Authorization: Bearer abc.def-123 user_0123456789abcdef email x@y.com ip 192.168.1.20"
    )
    assert (
        "abc.def" not in s
        and "0123456789abcdef" not in s
        and "x@y.com" not in s
        and "192.168" not in s
    )


def test_a_model_may_reword_but_never_change_the_cause():
    t = i.triage(alerts([("SlowRequests", "warning")]))
    out = i.polish(t, lambda prompt: "Pages are loading slowly for students right now.")
    assert out["written_by"] == "model" and out["root_alert"] == "SlowRequests"
    assert out["severity"] == t["severity"]


def test_model_failure_or_nonsense_falls_back_to_the_rules():
    t = i.triage(alerts([("RefundsStuck", "critical")]))

    def broken(_):
        raise TimeoutError

    assert i.polish(t, broken)["written_by"] == "rules"
    assert i.polish(t, lambda _: "")["written_by"] == "rules"
    assert i.polish(t, lambda _: "x" * 5000)["written_by"] == "rules"
    assert i.polish(t, None)["summary"] == t["summary"]


def test_the_model_never_sees_personal_data():
    seen = []
    t = i.triage([{"name": "AppDown", "severity": "critical", "summary": ""}])
    t["summary"] = "Failing for a.b@students.edu"
    i.polish(t, lambda p: (seen.append(p), "A clear summary of the outage for managers.")[1])
    assert "a.b@" not in seen[0]


def test_render_is_readable():
    text = i.render(i.triage(alerts([("AppDown", "critical")])))
    assert text.startswith("[CRITICAL] AppDown") and "First checks" in text
