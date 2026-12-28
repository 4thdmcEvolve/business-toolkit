# review-request-tool
Gated tool for business owners allowing them to create referrals and reviews

## Business Toolkit (December 2026)

This project also serves the wider business toolkit. All pages share one Redis database and one Anthropic key.

| Page | Path | Who it is for |
| --- | --- | --- |
| Business Toolkit hub | `/` and `/toolkit` | Public |
| Review Request Generator | `/review`, and `/` on its own address | Access code |
| Referral Request Generator | `/referral` | Access code that includes `referral` |
| Evolve Results Tracker | `/tracker` | Owner only |
| Claude connector | `/mcp/<token>` | Brandon's Claude, by private link |
| Client page (Final reports, documents, invoices, monthly numbers) | `/checkin#token` | One client, by private link |

Environment variables: `ANTHROPIC_API_KEY`, `KV_REST_API_URL`, `KV_REST_API_TOKEN`, and `TRACKER_ADMIN_KEY` (owner key for the tracker; the tracker stays closed until it is set).

Access codes live at `session:<code>` as `{ limit, used, tools, label }`. A code without `tools` opens the Review Request Generator only. Client data lives under `evolve:*` in Redis and never in this repository.

## Tests

`node test/server.mjs` runs the whole site with a pretend database and AI, and `python3 test/checks.py` checks it. Neither uses real keys or client data.
