![ParikshaHub Logo](apps/frontend/public/logo.svg)

# ParikshaHub — Saptagiri State Recruitment Board

> Event-driven, service-oriented government examination & recruitment platform designed for 900,000 applicants, 450 centres, 30 districts, 3 shifts, and 40 recruiting departments. Web UI authentication uses **passwordless Email OTP** (`DevMockEmailTransport` locally; live SMTP via `.env` in production).

---

## Submission Links

- **Public GitHub Repository**: https://github.com/Asarafhack/parikshahub-exam-platform
- **Live Deployment URL**: https://parikshahub-exam-platform.onrender.com
- **Walkthrough Video (<= 3 min)**: https://drive.google.com/file/d/1uAmTioAF7gvpPR7QJjqaBsqKscNg-m90/view?usp=sharing

## Documentation Index

- [Solution & Architecture Decisions](docs/solution.md) — derived requirements, stakeholder conflicts, ADRs, scenario matrix, AI disclosure
- [OpenAPI Specification](docs/openapi.yaml) — public & department endpoints
- [Event & Queue Catalogue](docs/events.md) — v1/v2 event schemas, retry/DLQ rules, department HMAC verification
- [Operations Runbook & Cost Estimate](docs/operations.md) — admit-card & result-day scaling, 900K/30-min SLA math, monthly cost estimate
- [Public Deployment Guide](docs/deploy.md) — VM + Docker Compose + TLS + secret rotation
- [3-Minute Walkthrough Script](docs/walkthrough-script.md) — architecture, candidate event flow, Scenario 4 worker kill/recovery

---

## Architecture & Repository Structure

```text
parikshahub/
├── .github/workflows/compose-verify.yml   # Docker Compose CI verification
├── apps/frontend/                         # React + Vite + TypeScript multi-portal UI
├── packages/
│   ├── shared/                            # Clock, RBAC, JWT/OTP, Outbox/Inbox, DurableBroker, ObjectStore
│   └── event-contracts/                   # Versioned Zod event schemas (v1/v2 upcasters)
├── services/                              # 14 independent services (application, payment, allocation,
│                                          # admit-card, scanning, scoring, objections, results,
│                                          # notifications, department, configuration, recruitment,
│                                          # support, ai-assistant)
├── workers/                               # admit-card-worker, scoring-worker, notification-worker
├── simulators/                            # payment-gateway, sms-vendor, whatsapp-vendor,
│                                          # scanning-hub, department-endpoint
├── prisma/schema.prisma                   # Multi-schema PostgreSQL isolation
├── scenarios/runner.ts                    # Seeded end-to-end runner for all 18 scenarios
├── load-tests/                            # k6 script + Node HTTP keep-alive benchmark & results.json
├── scripts/                               # dev-orchestrator, seed-scale (900K), import-postgres, backup-restore
└── tests/                                 # unit, integration, property-based (fast-check), E2E acceptance
```

---

## Quick Start

### 1. Local Mode (`INFRA_MODE=local`, zero external dependencies)

```bash
npm ci
npm run dev:all
```

In a second terminal, start the React frontend:

```bash
npm --workspace=apps/frontend run dev
```

### 2. Docker Compose Mode (`INFRA_MODE=infra`)

```bash
docker compose up -d --build
docker compose up -d --scale admit-card-worker=3 --scale scoring-worker=3
```

> **Environment Note**: Docker Desktop was not installed on the local Windows build host, so live PostgreSQL, Redis, RabbitMQ, and MinIO container verification is configured to run via [.github/workflows/compose-verify.yml](.github/workflows/compose-verify.yml) on GitHub Actions rather than locally.

---

## Verification Commands

```bash
npm run typecheck                           # Strict TypeScript check
npm --workspace=apps/frontend run build     # Vite production bundle
npm test                                    # 6 test files, 18/18 tests (unit, property, integration, E2E)
npm run scenario -- all                     # All 18 assessment scenarios
npm run test:backup-restore                 # Disposable local artifact backup & SHA-256 restore test
npm run loadtest                            # HTTP keep-alive result-lookup benchmark (load-tests/results.json)
npm run seed:scale -- --count=900000        # Stream 900K synthetic privacy-safe records to NDJSON
```

---

## Demo Accounts (Local Development Only, Password: `Demo@1234`)

Set `VITE_SHOW_DEMO_HINTS=false` in production (default in `.env.example`).

| Role | Email |
|------|-------|
| Candidate | `candidate@parikshahub.gov.in` |
| Super / Board Admin | `admin@parikshahub.gov.in` |
| Exam Controller | `controller@parikshahub.gov.in` |
| Centre Operator | `centre@parikshahub.gov.in` |
| Evaluator | `evaluator@parikshahub.gov.in` |
| Finance Officer | `finance@parikshahub.gov.in` |
| Subject Expert | `expert@parikshahub.gov.in` |
| Scanning Operator | `scanner@parikshahub.gov.in` |
| Helpdesk / Support | `helpdesk@parikshahub.gov.in` |
| Recruiting Department | `dept@parikshahub.gov.in` |

---

## Honest Disclosures & Measured Limits

- **Mock / Simulated Providers**: Local runs use `DevMockEmailTransport` (Email OTP), `DeterministicMockAIProvider` (AI Copilot), and fault-injectable local simulators for payment gateway, SMS (`100 msg/s`, `2%` silent drop), WhatsApp, scanning hub, and department webhooks.
- **Load Test (`load-tests/results.json`, 1,000-candidate dataset on `Node v25.6.1`, `win32 x64`)**:
  - `25 VUs` (full): `443.8 RPS`, p95 `65.27 ms`, `0%` errors
  - `100 VUs` (full): `502.8 RPS`, p95 `214.33 ms`, `0%` errors
  - `250 VUs` (full): `460.2 RPS`, p95 `1015.04 ms`, `1.70%` errors (`18 connect ECONNREFUSED`)
  - `250 VUs` (paginated `?limit=50`): `1997.1 RPS`, p95 `211.85 ms`, `0.56%` errors (`23 connect ECONNREFUSED`)
- **900,000-Candidate Scale**: `npm run seed:scale -- --count=900000` streams `900,000` synthetic records (`258.62 MB` NDJSON) in `2.19s` locally; live PostgreSQL ingestion (`npm run seed:scale:pg`) has not been executed on this host.
- **Dependency Audit**: `npm audit --omit=dev` reports 1 high-severity advisory (`zod <4.6.6`, requiring a breaking major upgrade to Zod v4).
