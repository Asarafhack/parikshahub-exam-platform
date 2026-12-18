# ParikshaHub — 3-Minute Walkthrough Video Script

1. **0:00–0:35 — Architecture Overview**: Show `docker-compose.yml` and `docs/solution.md` diagram. Explain the 10 isolated services, 3 worker types, transactional outbox, and why `result-service` has its own rebuildable read model.
2. **0:35–1:25 — Candidate Flow Through Events**: Run `npm run scenario -- payment-duplicate` and `npm run scenario -- answer-key-revision` to show idempotent payment, deterministic allocation, and versioned answer key re-scoring.
3. **1:25–2:30 — Live Worker Kill & Recovery (Scenario 4 / 11)**: Run `npm run scenario -- admit-card-worker-crash` and `npm run scenario -- scoring-worker-crash`. Show the worker being killed halfway, restarted, and finishing with 0 gaps and 0 duplicates.
4. **2:30–3:00 — Invariant Verification**: Run `npm test` (including `fast-check` property-based tests for Invariants 2–4) and `npm run loadtest` showing real measured p95/p99 latency.
