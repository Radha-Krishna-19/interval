# Monitoring Interval

Prometheus collects the numbers the app publishes at `/api/metrics`, checks the alert rules,
and Grafana draws the dashboard.

```
app  --/api/metrics (bearer token)-->  Prometheus (9090)  -->  Grafana (3001)
                                          |
                                      alerts.yml
```

## Run it

```bash
# 1. a secret shared by the app and Prometheus (24+ characters)
python3 -c "import secrets; print(secrets.token_urlsafe(32))" > metrics_token
# 2. give the app the same secret: put METRICS_TOKEN=<the same text> in backend/.env, start the app
# 3. start the charts
docker compose up
```

Open http://localhost:3001 -> "Interval operations". Prometheus alerts: http://localhost:9090/alerts.

## What is measured
| Metric | Meaning |
|---|---|
| `interval_http_requests_total` | answers sent, by route template and status |
| `interval_http_request_duration_seconds` | how long they took |
| `interval_orders_placed_total` / `interval_orders_rejected_total` | orders accepted / turned away (kitchen_busy, sold_out) |
| `interval_kitchen_orders` | orders at each stage right now |
| `interval_estimate_on_time_ratio` | share of orders ready inside the promised range |
| `interval_refunds_pending` | refunds not yet completed |

Requests are labelled by route *template* (`/api/orders/{order_id}`), never the real id, and logs carry no personal data.
