# ParikshaHub — Distributed Government Examination & Recruitment Platform

ParikshaHub is an event-driven, service-oriented examination and recruitment platform built for the Saptagiri State Recruitment Board (900,000 applicants, 450 centres, 30 districts, 3 shifts, 150 questions/shift, 40 recruiting departments).

## Architecture Overview

- **14 Independent Services**: `application`, `payment`, `allocation`, `admit-card`, `scanning`, `scoring`, `objections`, `results`, `notifications`, `department`, `configuration`, `recruitment`, `support`, `ai-assistant`.
- **3 Independent Worker Types**: `admit-card-worker`, `scoring-worker`, `notification-worker` (priority queues, exponential backoff, DLQ, crash recovery).
- **5 Fault-Injectable Simulators**: `payment-gateway`, `sms-vendor`, `whatsapp-vendor`, `scanning-hub`, `department-endpoint`.
- **Data Ownership**: Each service owns its own PostgreSQL schema (`prisma/schema.prisma`) and communicates via transactional outbox + durable message broker (`RabbitMQ` in Docker / `DurableBroker` locally) and S3-compatible object storage (`MinIO` in Docker / `LocalObjectStore` locally).

## Prerequisites

- **Docker & Docker Compose** (for full containerized stack: PostgreSQL, Redis, RabbitMQ, MinIO, services, workers, frontend)
- **Node.js 22+** (for running tests, scenario runner, and local orchestrator directly)

## One-Command Startup (Docker)

```bash
docker compose up --build
```

### Scaling Workers

```bash
docker compose up --scale admit-card-worker=3 --scale scoring-worker=3
```

## Local Zero-Dependency Startup (Node.js)

```bash
npm install
npm run dev:all
```

## Demo Accounts (Password: `Demo@1234`)

| Role | Email |
|------|-------|
| Candidate | `candidate@parikshahub.gov.in` |
| Admin | `admin@parikshahub.gov.in` |
| Exam Controller | `controller@parikshahub.gov.in` |
| Finance Officer | `finance@parikshahub.gov.in` |
| Subject Expert | `expert@parikshahub.gov.in` |
| Scanning Operator | `scanner@parikshahub.gov.in` |
| Helpdesk Operator | `helpdesk@parikshahub.gov.in` |
| Recruiting Department | `dept@parikshahub.gov.in` |

## Tests, Scenario Runner & Load Testing

```bash
# Run all unit, integration, and property-based tests
npm test

# Run all 18 assessment scenarios end-to-end
npm run scenario -- all

# Run a specific scenario
npm run scenario -- payment-duplicate
npm run scenario -- admit-card-worker-crash
npm run scenario -- answer-key-revision

# Run scaled-down load test (saves real measurements to load-tests/results.json)
npm run loadtest
```

## Submission Links

- **Public GitHub Repository**: `<Add public GitHub repo URL>`
- **Live Deployment URL**: `<Add public URL or see docs/deploy.md>`
- **Walkthrough Video (<= 3 min)**: `<Add Google Drive / Loom view-only link>`

## Documentation Index

- [Solution & Architecture Decisions](docs/solution.md)
- [OpenAPI Specification](docs/openapi.yaml)
- [Event & Queue Catalogue](docs/events.md)
- [Operations Runbook & Cost Estimate](docs/operations.md)
- [Public Deployment Guide](docs/deploy.md)
- [3-Minute Walkthrough Script](docs/walkthrough-script.md)
