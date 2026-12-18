# ParikshaHub — Solution & Architecture Document

## 1. Derived Requirements & Stakeholder Conflicts

| Conflict / Ambiguity | Stakeholders | Resolution & Rationale |
|---|---|---|
| Payment callback vs status query disagreement | Finance vs Gateway | Ledger records `eventKey` idempotency; if callback times out or disagrees, `/payments/reconcile` queries gateway status and settles `SUCCESS` once via unique `(applicationId, purpose)` constraint. |
| Manual review vs scoring throughput | Scanning Agency vs Board | Unreadable sheets (`MANUAL_REVIEW`) are isolated to a human queue; readable sheets proceed immediately to scoring. Result publication (Invariant 6) blocks until `allSheetsScoredWithFinalKey = true` (including resolved manual reviews). |
| SMS 2% silent drop vs no duplicate SMS | IT Cell vs Candidates | Primary channel is SMS; `SmsVendorSimulator` tracks silent drops. When undelivered, `notification-worker` falls back to WhatsApp. Per-channel idempotency key `${candidateId}:${eventType}:${channel}` prevents same-channel duplicates. |
| Zero standard deviation in normalisation | Subject Experts vs Scoring | If `shift_sd === 0` or `overall_sd === 0`, normalisation safely falls back to `overall_mean` (multi-shift) or `rawScore` (single shift) instead of `NaN`. |
| Photo updates during bulk admit card run | Helpdesk vs Ops | `CandidatePhotoUpdated` publishes with `priority: 10` on `q.admit-card.jobs`, jumping ahead of `priority: 1` bulk jobs and revoking old QR tokens (`isValid = false`). |

## 2. Architecture Diagram

```mermaid
flowchart LR
  FE[React Frontend] --> APP[Application Service]
  FE --> PAY[Payment Service]
  FE --> ADMIT[Admit Card Service]
  FE --> RES[Result Service Read Model]
  APP -->|Outbox| MQ[(RabbitMQ / DurableBroker)]
  PAY -->|Outbox| MQ
  ALLOC[Allocation Service] -->|Outbox| MQ
  SCAN[Scanning Service] -->|Outbox| MQ
  SCORE[Scoring Service] -->|Outbox| MQ
  OBJ[Objections Service] -->|Outbox| MQ
  RES -->|Outbox| MQ
  MQ --> W1[Admit Card Worker]
  MQ --> W2[Scoring Worker]
  MQ --> W3[Notification Worker]
  W1 --> S3[(MinIO Object Store)]
  SCAN --> S3
  W3 --> SMS[SMS Simulator]
  W3 --> WA[WhatsApp Simulator]
  W3 --> DEPT[Department Simulator]
```

## 3. Architecture Decision Records (ADRs)

- **ADR-1: RabbitMQ / Durable Priority Broker over synchronous HTTP**: Decouples bursty workloads (900k admit cards, 300k re-scores, 900k notifications) with priority queues, exponential backoff, and dead-letter queues.
- **ADR-2: PostgreSQL Multi-Schema Isolation**: Single Postgres cluster in Docker with 10 isolated schemas (`application`, `payment`, etc.) enforces strict service data ownership without cross-service SQL joins.
- **ADR-3: Rebuildable Result Read Model**: `ResultRepository.meritReadModel` is decoupled from `ScoringRepository`, allowing result lookups at peak even if scoring services are down, and full reconstruction from `historyLog`.
- **ADR-4: Injectable System Clock (`Clock`)**: Enables deterministic testing of scheduled result publication (`425 Too Early` before announced minute) without wall-clock sleeps.
- **ADR-5: REST Polling for Operational Visibility (vs WebSockets)**: Operational dashboards (`/ops/dashboard`, `/ops/queues`) and candidate status pages use authenticated REST polling rather than Socket.IO WebSockets. Trade-off: simpler stateless horizontal scaling and zero sticky-session requirements behind load balancers, at the cost of ~1–5s polling latency instead of sub-second push. WebSockets can be layered on `notification-service` without changing domain services.
- **ADR-6: Permission-Gated AI Admin Copilot**: `ai-assistant-service` uses an `AIProvider` abstraction (`DeterministicMockAIProvider` locally) with zero direct SQL/shell access; configuration proposals require explicit human confirmation and two-person approval for sensitive keys.

## 4. Scenario Matrix

All 18 scenarios are implemented in `scenarios/runner.ts` and verified with `npm run scenario -- all` (run against scaled local datasets; see `load-tests/results.json` for actual local throughput).

## 5. Known Limitations

- Local test runs use `INFRA_MODE=local` (`DurableBroker` + `LocalObjectStore`) when Docker is not present; `docker-compose.yml` provides the full PostgreSQL + Redis + RabbitMQ + MinIO topology for container runtimes.
- Production scale (900,000 applicants) is tested locally at scaled-down volumes (e.g., 3,000 allocations, 50–100 worker jobs) so CI completes in seconds without fabricating full-scale claims.

## 6. AI Usage & Verification

AI coding assistance was used to scaffold repetitive service boilerplate, Prisma schema definitions, and test harnesses. Every invariant, state transition, normalisation edge case, and scenario assertion was verified by running `vitest` (unit, integration, `fast-check` property tests) and `scenarios/runner.ts`.
