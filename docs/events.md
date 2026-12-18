# ParikshaHub — Event & Queue Catalogue

| Queue | Event Name | Version | Producer | Consumer | Retry / DLQ | Idempotency Key |
|---|---|---|---|---|---|---|
| `q.application.events` | `ApplicationSubmitted` | v1, v2 | Application Service | Allocation / Audit | 4 attempts, exp. backoff -> DLQ | `msg.id` |
| `q.application.events` | `CandidatePhotoUpdated` | v1 | Application Service | Admit Card Worker | Priority 10, 4 attempts -> DLQ | `msg.id` |
| `q.payment.events` | `PaymentConfirmed` | v1 | Payment Service | Application Service | 4 attempts -> DLQ | `paymentId` |
| `q.admit-card.jobs` | `AdmitCardRequested` | v1 | Allocation / App | Admit Card Worker | Priority 1 (bulk) / 10 (urgent) | `applicationId:centreId:shift:photoVer` |
| `q.scoring.jobs` | `ScoringRequested` | v1 | Scanning / Scoring | Scoring Worker | 4 attempts -> DLQ | `answerSheetId:answerKeyVersionId` |
| `q.scoring.jobs` | `AnswerKeyRevised` | v1 | Scoring Service | Scoring Worker | 4 attempts -> DLQ | `msg.id` |
| `q.objection.events` | `ObjectionUpheld` | v1 | Objection Service | Payment Service | 4 attempts -> DLQ | `refund:${objectionId}` |
| `q.result.events` | `ResultPublished` | v1, v2 | Result Service | Audit / Analytics | Upcasted v1->v2 | `revisionNumber` |
| `q.notification.jobs` | `ResultNotification` | v1 | Result Service | Notification Worker | SMS -> WhatsApp fallback | `${candidateId}:${eventType}:${channel}` |
| `q.department.delivery` | `DepartmentResultUpdated` | v1 | Result Service | Notification Worker | Exponential backoff -> DLQ | `${departmentCode}:rev:${revisionNumber}` |

## Department Webhook Verification

Every delivery to a recruiting department includes:
- `X-Pariksha-Signature`: HMAC-SHA256 hex digest of the raw JSON body using `DEPARTMENT_HMAC_SECRET`.
- `X-Idempotency-Key`: `${departmentCode}:rev:${revisionNumber}`.
Departments verify the signature using constant-time comparison (`crypto.timingSafeEqual`) before accepting the payload.
