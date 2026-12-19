import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import {
  AuthenticatedRequest,
  DurableBroker,
  ObjectStore,
  correlationMiddleware,
  errorHandler,
  globalBroker,
  globalClock,
  globalObjectStore,
  requireAuth,
} from '@parikshahub/shared';

export interface AdmitCardVersionRecord {
  id: string;
  admitCardId: string;
  version: number;
  qrToken: string;
  pdfObjectKey: string;
  centreId: string;
  shiftNumber: number;
  photoVersion: number;
  isValid: boolean;
  revokedAt: string | null;
  revokeReason: string | null;
  createdAt: string;
}

export interface AdmitCardRecord {
  id: string;
  candidateId: string;
  applicationId: string;
  currentVersion: number;
  status: 'QUEUED' | 'GENERATING' | 'READY' | 'REVOKED';
  versions: AdmitCardVersionRecord[];
  updatedAt: string;
}

export class AdmitCardRepository {
  cardsByApp = new Map<string, AdmitCardRecord>();
  cardsByCandidate = new Map<string, AdmitCardRecord>();
  versionsByQr = new Map<string, AdmitCardVersionRecord>();

  reset(): void {
    this.cardsByApp.clear();
    this.cardsByCandidate.clear();
    this.versionsByQr.clear();
  }
}

export const admitCardRepo = new AdmitCardRepository();

/**
 * Generates a minimal, valid PDF-1.4 document containing candidate & exam details.
 */
export function buildAdmitCardPdf(params: {
  cardId: string;
  candidateId: string;
  candidateName?: string;
  candidateEmail?: string;
  centreId: string;
  centreName?: string;
  shiftNumber: number;
  seatNumber?: number;
  version: number;
  qrToken: string;
  photoVersion: number;
}): Buffer {
  const textLines = [
    'PARIKSHAHUB - OFFICIAL ADMIT CARD (SAPTAGIRI STATE RECRUITMENT BOARD)',
    `Card ID: ${params.cardId} | Version: v${params.version}`,
    `Candidate: ${params.candidateName ?? params.candidateId}${params.candidateEmail ? ` (${params.candidateEmail})` : ''}`,
    `Candidate ID: ${params.candidateId}`,
    `Exam Centre: ${params.centreName ?? params.centreId} (${params.centreId}) | Shift: ${params.shiftNumber}${params.seatNumber ? ` | Seat: ${params.seatNumber}` : ''}`,
    `Photo Version: v${params.photoVersion}`,
    `QR Verification Token: ${params.qrToken}`,
  ];
  const streamContent = `BT\n/F1 12 Tf\n50 750 Td\n${textLines
    .map((line, i) => `${i === 0 ? '' : '0 -20 Td\n'}(${line.replace(/[()\\]/g, '')}) Tj`)
    .join('\n')}\nET`;

  const pdf = [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(streamContent)} >> stream\n${streamContent}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    'xref',
    '0 6',
    '0000000000 65535 f ',
    '0000000009 00000 n ',
    '0000000058 00000 n ',
    '0000000115 00000 n ',
    '0000000241 00000 n ',
    '0000000400 00000 n ',
    'trailer << /Size 6 /Root 1 0 R >>',
    'startxref',
    '468',
    '%%EOF',
  ].join('\n');

  return Buffer.from(pdf, 'utf-8');
}

export async function generateAdmitCardVersion(
  input: {
    applicationId: string;
    candidateId: string;
    candidateName?: string;
    candidateEmail?: string;
    centreId: string;
    centreName?: string;
    shiftNumber: number;
    seatNumber?: number;
    photoVersion: number;
    reason: string;
  },
  repo: AdmitCardRepository = admitCardRepo,
  store: ObjectStore = globalObjectStore
): Promise<AdmitCardRecord> {
  const now = globalClock.now().toISOString();
  let card = repo.cardsByApp.get(input.applicationId);

  if (!card) {
    card = {
      id: crypto.randomUUID(),
      candidateId: input.candidateId,
      applicationId: input.applicationId,
      currentVersion: 0,
      status: 'GENERATING',
      versions: [],
      updatedAt: now,
    };
    repo.cardsByApp.set(input.applicationId, card);
    repo.cardsByCandidate.set(input.candidateId, card);
  }

  // Idempotency: if latest valid version already matches centreId, shiftNumber, and photoVersion, skip duplicate generation
  const latest = card.versions[card.versions.length - 1];
  if (
    latest &&
    latest.isValid &&
    latest.centreId === input.centreId &&
    latest.shiftNumber === input.shiftNumber &&
    latest.photoVersion === input.photoVersion
  ) {
    card.status = 'READY';
    return card;
  }

  // Revoke all previous versions (Invariant 8)
  for (const v of card.versions) {
    if (v.isValid) {
      v.isValid = false;
      v.revokedAt = now;
      v.revokeReason = `Superseded by ${input.reason}`;
    }
  }

  const nextVer = card.currentVersion + 1;
  const qrToken = `QR-${card.id.slice(0, 8)}-V${nextVer}-${crypto.randomBytes(4).toString('hex')}`;
  const pdfKey = `admit-cards/${input.candidateId}/v${nextVer}.pdf`;
  const pdfBuf = buildAdmitCardPdf({
    cardId: card.id,
    candidateId: input.candidateId,
    candidateName: input.candidateName,
    candidateEmail: input.candidateEmail,
    centreId: input.centreId,
    centreName: input.centreName,
    shiftNumber: input.shiftNumber,
    seatNumber: input.seatNumber,
    version: nextVer,
    qrToken,
    photoVersion: input.photoVersion,
  });

  await store.putObject(pdfKey, pdfBuf, 'application/pdf');

  const versionRec: AdmitCardVersionRecord = {
    id: crypto.randomUUID(),
    admitCardId: card.id,
    version: nextVer,
    qrToken,
    pdfObjectKey: pdfKey,
    centreId: input.centreId,
    shiftNumber: input.shiftNumber,
    photoVersion: input.photoVersion,
    isValid: true,
    revokedAt: null,
    revokeReason: null,
    createdAt: now,
  };

  card.versions.push(versionRec);
  card.currentVersion = nextVer;
  card.status = 'READY';
  card.updatedAt = now;
  repo.versionsByQr.set(qrToken, versionRec);

  return card;
}

export function createAdmitCardApp(
  repo: AdmitCardRepository = admitCardRepo,
  store: ObjectStore = globalObjectStore,
  _broker: DurableBroker = globalBroker
) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use(correlationMiddleware);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'admit-card-service' });
  });

  // Candidate download status endpoint (Scenario 6)
  app.get('/admit-cards/status/:candidateId', requireAuth, (req: AuthenticatedRequest, res) => {
    const cid = String(req.params.candidateId);
    if (req.user!.role === 'CANDIDATE' && req.user!.sub !== cid) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const card = repo.cardsByCandidate.get(cid);
    if (!card) {
      res.json({ status: 'QUEUED', currentVersion: 0 });
      return;
    }
    const active = card.versions.find((v) => v.isValid);
    res.json({
      admitCardId: card.id,
      status: card.status,
      currentVersion: card.currentVersion,
      qrToken: active?.qrToken ?? null,
      centreId: active?.centreId ?? null,
      shiftNumber: active?.shiftNumber ?? null,
    });
  });

  app.get('/admit-cards/download/:candidateId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const cid = String(req.params.candidateId);
    if (req.user!.role === 'CANDIDATE' && req.user!.sub !== cid) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const card = repo.cardsByCandidate.get(cid);
    const active = card?.versions.find((v) => v.isValid);
    if (!card || !active) {
      res.status(404).json({ error: 'Admit card not ready yet' });
      return;
    }
    const pdf = await store.getObject(active.pdfObjectKey);
    if (!pdf) {
      res.status(404).json({ error: 'PDF missing from object store' });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="ParikshaHub-AdmitCard-${cid}-v${active.version}.pdf"`);
    res.send(pdf);
  });

  // Public QR verification endpoint (Invariant 8: rejects withdrawn/superseded cards)
  app.get('/admit-cards/verify/:qrToken', (req, res) => {
    const token = String(req.params.qrToken);
    const ver = repo.versionsByQr.get(token);
    if (!ver) {
      res.status(404).json({ valid: false, reason: 'Unknown QR token' });
      return;
    }
    if (!ver.isValid) {
      res.status(410).json({
        valid: false,
        reason: ver.revokeReason ?? 'Card revoked or superseded',
        revokedAt: ver.revokedAt,
        version: ver.version,
      });
      return;
    }
    res.json({
      valid: true,
      version: ver.version,
      centreId: ver.centreId,
      shiftNumber: ver.shiftNumber,
      photoVersion: ver.photoVersion,
    });
  });

  app.use(errorHandler);
  return app;
}
