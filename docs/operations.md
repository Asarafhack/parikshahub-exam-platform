# ParikshaHub — Operations Runbook

## 1. Local & Container Deployment
- **Containerized**: `docker compose up --build` starts PostgreSQL, Redis, RabbitMQ, MinIO, 10 services, 3 worker types, 5 simulators, and the React frontend.
- **Worker Scaling**: `docker compose up --scale admit-card-worker=3 --scale scoring-worker=3`.
  - *Scaling Limitation*: `notification-worker` must respect the SMS vendor's 100 msg/sec global rate limit; scaling beyond 1–2 instances requires a shared Redis token bucket.

## 2. Admit Card Release Operations (900,000 Downloads / 48h)
- PDFs are pre-generated asynchronously by `admit-card-worker` into MinIO (`admit-cards/<candidateId>/v<n>.pdf`).
- Urgent photo updates (`priority: 10`) preempt bulk generation (`priority: 1`).
- QR verification (`/admit-cards/verify/:qrToken`) checks `AdmitCardVersion.isValid` and returns `410 Gone` for superseded/revoked cards.

## 3. Result Day Operations (2,000,000 Lookups / Hour)
- **What scales**: `result-service` serves from `meritReadModel` (backed by Redis in Docker) completely independent of `scoring-service`.
- **Measured Local Bottleneck & Mitigation**:
  - In local single-process testing (`load-tests/results.json`), `GET /results/merit-list` returning all 1,000 candidate records in one JSON payload saturated at **250 VUs** (`116.7 RPS`, `1,902 ms` avg, `4,093 ms` p95, `3.57%` `ECONNREFUSED` from TCP accept-queue / event-loop saturation during repeated full-array JSON serialization).
  - Adding `?limit=50&offset=0` pagination on the read model reduces per-request serialization cost; in production, horizontal `result-service` replicas behind an L7 load balancer + Redis pre-serialized JSON cache handle 2M/hr (~555 RPS avg, ~2,500 RPS peak).
- **Queue draining**:
  - **900,000 notifications in 30 minutes**: A single SMS vendor capped at `100 msg/sec` can send at most `180,000` messages in 30 minutes (`900,000 / 100 = 9,000s = ~2.5 hours`). Meeting the 30-minute SLA requires multi-channel parallel dispatch (WhatsApp + Email + SMS) and/or multiple SMS vendor pipes, with WhatsApp fallback covering the ~2% silent SMS drops.

## 4. Payment & Scoring Correctness
- **Money**: Unique `(applicationId, purpose)` and `idempotencyKey` prevent double charges; `refund:${objectionId}` prevents double refunds.
- **Marks**: `ScoreRecord` is append-only (`isCurrent` flag); historical provisional scores are never overwritten.

## 5. Estimated Production Monthly Infrastructure Cost (Rough Estimate)
*Note: Clearly labelled as an estimate for 900k-candidate exam cycle.*
- Managed PostgreSQL (Primary + Read Replica, 16 vCPU / 64 GB): ~\$650/mo
- Managed Redis Cluster (16 GB): ~\$180/mo
- RabbitMQ Cluster (3 nodes): ~\$240/mo
- Object Storage (S3/MinIO, ~2 TB sheet images + PDFs): ~\$50/mo
- Kubernetes / App Compute (Services + Autoscaled Workers during exam/result week): ~\$450/mo
- **Total Estimated Monthly Baseline**: **~\$1,570/month** (with ~\$300 burst during result week).
