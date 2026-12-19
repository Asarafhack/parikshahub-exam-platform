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
function escPdf(s: string): string {
  return s.replace(/[()\\]/g, '');
}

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
  const safeName = escPdf(params.candidateName ?? params.candidateId);
  const safeEmail = escPdf(params.candidateEmail ?? '');
  const safeCentre = escPdf(`${params.centreName ?? params.centreId} (${params.centreId})`);
  const safeQr = escPdf(params.qrToken);
  const safeCard = escPdf(params.cardId.slice(0, 18));

  const streamContent = [
    // Outer card border & light background
    '0.98 0.99 1.00 rg 4 4 412 252 re f',
    '0.06 0.16 0.36 RG 1.5 w 4 4 412 252 re S',
    // Navy header & gold accent stripe
    '0.06 0.16 0.36 rg 4 212 412 44 re f',
    '0.85 0.47 0.02 rg 4 208 412 4 re f',
    // Photo box on right
    '0.95 0.96 0.98 rg 316 102 84 94 re f',
    '0.58 0.64 0.72 RG 1 w 316 102 84 94 re S',
    // QR footer box
    '0.94 0.96 0.99 rg 16 14 384 30 re f',
    '0.80 0.84 0.90 RG 0.8 w 16 14 384 30 re S',
    // Header text (white)
    'BT 1 1 1 rg /F2 11 Tf 16 238 Td (PARIKSHAHUB - OFFICIAL ADMIT CARD) Tj ET',
    'BT 0.85 0.90 0.98 rg /F1 8 Tf 16 222 Td (SAPTAGIRI STATE RECRUITMENT BOARD  |  ID CARD) Tj ET',
    // Photo box label
    'BT 0.28 0.33 0.41 rg /F2 8 Tf 334 152 Td (PHOTO) Tj ET',
    `BT 0.11 0.31 0.85 rg /F2 9 Tf 342 136 Td (v${params.photoVersion}) Tj ET`,
    'BT 0.39 0.45 0.55 rg /F1 7 Tf 326 116 Td (VERIFIED) Tj ET',
    // Candidate & exam fields
    'BT 0.06 0.09 0.16 rg /F2 11 Tf 16 184 Td (' + safeName + ') Tj ET',
    safeEmail ? 'BT 0.28 0.33 0.41 rg /F1 8.5 Tf 16 170 Td (' + safeEmail + ') Tj ET' : '',
    'BT 0.06 0.09 0.16 rg /F1 8.5 Tf 16 148 Td (Candidate ID: ' + escPdf(params.candidateId.slice(0, 22)) + ') Tj ET',
    'BT 0.06 0.09 0.16 rg /F1 8.5 Tf 16 132 Td (Card ID: ' + safeCard + '  |  Version: v' + params.version + ') Tj ET',
    'BT 0.06 0.09 0.16 rg /F2 8.5 Tf 16 112 Td (Exam Centre: ' + safeCentre + ') Tj ET',
    `BT 0.06 0.09 0.16 rg /F1 8.5 Tf 16 96 Td (Shift: ${params.shiftNumber}  |  Seat No: ${params.seatNumber ?? 'TBD'}  |  Photo: v${params.photoVersion}) Tj ET`,
    'BT 0.06 0.16 0.36 rg /F2 8 Tf 24 25 Td (QR Token: ' + safeQr + ') Tj ET',
  ].filter(Boolean).join('\n');

  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 420 260] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(streamContent, 'utf-8')} >> stream\n${streamContent}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    '6 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(body, 'utf-8'));
    body += obj + '\n';
  }
  const xrefStart = Buffer.byteLength(body, 'utf-8');
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const pdf = `${body}${xref}trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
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
