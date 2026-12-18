import { z } from 'zod';

export const QUEUES = {
  APPLICATION_EVENTS: 'q.application.events',
  PAYMENT_EVENTS: 'q.payment.events',
  ALLOCATION_EVENTS: 'q.allocation.events',
  ADMIT_CARD_JOBS: 'q.admit-card.jobs',
  SCANNING_EVENTS: 'q.scanning.events',
  SCORING_JOBS: 'q.scoring.jobs',
  OBJECTION_EVENTS: 'q.objection.events',
  RESULT_EVENTS: 'q.result.events',
  NOTIFICATION_JOBS: 'q.notification.jobs',
  DEPARTMENT_DELIVERY: 'q.department.delivery',
} as const;

export const ApplicationSubmittedV1 = z.object({
  applicationId: z.string(),
  candidateId: z.string(),
  submittedAt: z.string(),
});

// V2 adds districtPreferences & accessibility metadata while remaining backward compatible
export const ApplicationSubmittedV2 = ApplicationSubmittedV1.extend({
  districtPreferences: z.array(z.string()).length(3),
  requiresGroundFloor: z.boolean(),
  requiresScribe: z.boolean(),
});

export const PaymentConfirmedV1 = z.object({
  paymentId: z.string(),
  applicationId: z.string(),
  candidateId: z.string(),
  purpose: z.enum(['EXAM_FEE', 'OBJECTION_FEE']),
  amountPaise: z.number().int().positive(),
  gatewayRef: z.string(),
});

export const RefundRequestedV1 = z.object({
  refundId: z.string(),
  paymentId: z.string(),
  objectionId: z.string(),
  candidateId: z.string(),
  amountPaise: z.number().int().positive(),
});

export const AllocationCompletedV1 = z.object({
  runId: z.string(),
  version: z.number().int(),
  candidateIds: z.array(z.string()),
});

export const AdmitCardJobV1 = z.object({
  applicationId: z.string(),
  candidateId: z.string(),
  centreId: z.string(),
  shiftNumber: z.number().int(),
  photoVersion: z.number().int(),
  reason: z.enum(['INITIAL_ALLOCATION', 'CENTRE_REALLOCATION', 'PHOTO_UPDATE']),
});

export const AnswerSheetIngestedV1 = z.object({
  answerSheetId: z.string(),
  candidateId: z.string(),
  shiftNumber: z.number().int(),
  imageObjectKey: z.string(),
  contentHash: z.string(),
});

export const ScoringJobV1 = z.object({
  answerSheetId: z.string(),
  candidateId: z.string(),
  shiftNumber: z.number().int(),
  answerKeyVersionId: z.string(),
  isRescore: z.boolean().default(false),
});

export const AnswerKeyRevisedV1 = z.object({
  shiftNumber: z.number().int(),
  answerKeyVersionId: z.string(),
  version: z.number().int(),
  changedQuestions: z.array(z.number().int()),
  droppedQuestions: z.array(z.number().int()),
});

// V1 & V2 for Scenario 17 (side-by-side event versioning)
export const ResultPublishedV1 = z.object({
  revisionNumber: z.number().int(),
  publishedAt: z.string(),
  candidateCount: z.number().int(),
});

export const ResultPublishedV2 = ResultPublishedV1.extend({
  reason: z.string(),
  normalisationVersion: z.number().int(),
  affectedDepartments: z.array(z.string()),
});

export function upcastApplicationSubmitted(
  payload: unknown,
  version: number
): z.infer<typeof ApplicationSubmittedV2> {
  if (version === 1) {
    const v1 = ApplicationSubmittedV1.parse(payload);
    return {
      ...v1,
      districtPreferences: ['DIST-1', 'DIST-2', 'DIST-3'],
      requiresGroundFloor: false,
      requiresScribe: false,
    };
  }
  return ApplicationSubmittedV2.parse(payload);
}

export function upcastResultPublished(
  payload: unknown,
  version: number
): z.infer<typeof ResultPublishedV2> {
  if (version === 1) {
    const v1 = ResultPublishedV1.parse(payload);
    return {
      ...v1,
      reason: 'Scheduled publication',
      normalisationVersion: 1,
      affectedDepartments: [],
    };
  }
  return ResultPublishedV2.parse(payload);
}
