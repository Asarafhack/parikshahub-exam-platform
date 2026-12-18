import { globalBroker, globalClock, signAccessToken } from '@parikshahub/shared';
import { createApplicationApp, applicationRepo } from '../services/application/src/index.js';
import { createPaymentApp } from '../services/payment/src/index.js';
import { createAllocationApp, allocationRepo } from '../services/allocation/src/index.js';
import { createAdmitCardApp } from '../services/admit-card/src/index.js';
import { createScanningApp } from '../services/scanning/src/index.js';
import { createScoringApp } from '../services/scoring/src/index.js';
import { createObjectionApp } from '../services/objections/src/index.js';
import { createResultApp, resultRepo } from '../services/results/src/index.js';
import { createNotificationApp } from '../services/notifications/src/index.js';
import { createDepartmentApp } from '../services/department/src/index.js';
import { createConfigurationApp } from '../services/configuration/src/index.js';
import { createRecruitmentApp } from '../services/recruitment/src/index.js';
import { createSupportApp, supportRepo } from '../services/support/src/index.js';
import { createAIAssistantApp } from '../services/ai-assistant/src/index.js';
import { paymentRepo } from '../services/payment/src/index.js';
import { admitCardRepo } from '../services/admit-card/src/index.js';
import { scanningRepo } from '../services/scanning/src/index.js';
import { objectionRepo } from '../services/objections/src/index.js';
import { createPaymentGatewaySimApp } from '../simulators/payment-gateway/src/index.js';
import { createSmsVendorSimApp } from '../simulators/sms-vendor/src/index.js';
import { createWhatsappVendorSimApp } from '../simulators/whatsapp-vendor/src/index.js';
import { createScanningHubSimApp } from '../simulators/scanning-hub/src/index.js';
import { createDepartmentEndpointSimApp } from '../simulators/department-endpoint/src/index.js';
import { wireSystemWorkers } from './system-harness.js';
import { hashPassword } from '@parikshahub/shared';

export function seedDemoData(): void {
  const roles = [
    { id: 'user-candidate', email: 'candidate@parikshahub.gov.in', role: 'CANDIDATE' as const, name: 'Aarav Sharma' },
    { id: 'user-admin', email: 'admin@parikshahub.gov.in', role: 'ADMIN' as const, name: 'System Admin' },
    { id: 'user-controller', email: 'controller@parikshahub.gov.in', role: 'EXAM_CONTROLLER' as const, name: 'Controller of Exams' },
    { id: 'user-centre', email: 'centre@parikshahub.gov.in', role: 'CENTRE_OPERATOR' as const, name: 'Centre Operator' },
    { id: 'user-evaluator', email: 'evaluator@parikshahub.gov.in', role: 'EVALUATOR' as const, name: 'Lead Evaluator' },
    { id: 'user-finance', email: 'finance@parikshahub.gov.in', role: 'FINANCE_OFFICER' as const, name: 'Finance Officer' },
    { id: 'user-expert', email: 'expert@parikshahub.gov.in', role: 'SUBJECT_EXPERT' as const, name: 'Subject Expert' },
    { id: 'user-scanner', email: 'scanner@parikshahub.gov.in', role: 'SCANNING_OPERATOR' as const, name: 'Scanning Operator' },
    { id: 'user-helpdesk', email: 'helpdesk@parikshahub.gov.in', role: 'HELPDESK_OPERATOR' as const, name: 'Helpdesk Operator' },
    { id: 'user-dept', email: 'dept@parikshahub.gov.in', role: 'RECRUITING_DEPARTMENT' as const, name: 'Dept Integration Officer' },
  ];

  const pwHash = hashPassword('Demo@1234');
  for (const r of roles) {
    const rec = {
      id: r.id,
      email: r.email,
      phone: '9876543210',
      passwordHash: pwHash,
      role: r.role,
      fullName: r.name,
      dob: '1998-05-15',
      category: 'GENERAL',
      photoKey: null,
      photoVersion: 1,
    };
    applicationRepo.candidates.set(rec.id, rec);
    applicationRepo.candidatesByEmail.set(rec.email, rec);
  }

  // Seed 3 districts & 6 centres
  for (let i = 1; i <= 6; i++) {
    const id = `CTR-${i}`;
    allocationRepo.centres.set(id, {
      id,
      districtId: `DIST-${((i - 1) % 3) + 1}`,
      code: `C00${i}`,
      name: `Government Exam Centre ${i}`,
      totalSeats: 400,
      groundFloorSeats: 60,
      scribeCapable: true,
      isCancelled: false,
    });
  }

  // Seed a published result for demo candidate
  const nowIso = globalClock.now().toISOString();
  const snap = {
    id: 'snap-demo-1',
    revisionNumber: 1,
    candidateId: 'user-candidate',
    rank: 14,
    rawScore: 112.5,
    normalisedScore: 115.42,
    wrongCount: 6,
    correctCount: 114,
    blankCount: 30,
    droppedContribution: 0,
    dob: '1998-05-15',
    departmentCode: 'DEPT-01',
    isSelected: true,
    answerKeyVersion: 2,
    normalisationVersion: 1,
  };
  resultRepo.revisions.push({
    revisionNumber: 1,
    reason: 'Final Merit Publication',
    scheduledPublishAt: nowIso,
    publishedAt: nowIso,
    isPublished: true,
    snapshots: [snap],
  });
  resultRepo.meritReadModel.set('user-candidate', snap);
  resultRepo.meritListCache = [snap];
  resultRepo.historyLog.push({
    revisionNumber: 1,
    reason: 'Final Merit Publication',
    scheduledPublishAt: nowIso,
    publishedAt: nowIso,
    snapshots: [snap],
  });
}

async function main() {
  wireSystemWorkers();
  seedDemoData();

  // Add ops/broker endpoint on result service or standalone
  const services: Array<{ name: string; port: number; app: ReturnType<typeof createApplicationApp> }> = [
    { name: 'application-service', port: Number(process.env.APPLICATION_PORT ?? 4001), app: createApplicationApp() },
    { name: 'payment-service', port: Number(process.env.PAYMENT_PORT ?? 4002), app: createPaymentApp() },
    { name: 'allocation-service', port: Number(process.env.ALLOCATION_PORT ?? 4003), app: createAllocationApp() },
    { name: 'admit-card-service', port: Number(process.env.ADMIT_CARD_PORT ?? 4004), app: createAdmitCardApp() },
    { name: 'scanning-service', port: Number(process.env.SCANNING_PORT ?? 4005), app: createScanningApp() },
    { name: 'scoring-service', port: Number(process.env.SCORING_PORT ?? 4006), app: createScoringApp() },
    { name: 'objection-service', port: Number(process.env.OBJECTION_PORT ?? 4007), app: createObjectionApp() },
    { name: 'result-service', port: Number(process.env.RESULT_PORT ?? 4008), app: createResultApp() },
    { name: 'notification-service', port: Number(process.env.NOTIFICATION_PORT ?? 4009), app: createNotificationApp() },
    { name: 'department-service', port: Number(process.env.DEPARTMENT_PORT ?? 4010), app: createDepartmentApp() },
    { name: 'configuration-service', port: Number(process.env.CONFIG_PORT ?? 4011), app: createConfigurationApp() },
    { name: 'recruitment-service', port: Number(process.env.RECRUITMENT_PORT ?? 4012), app: createRecruitmentApp() },
    { name: 'support-service', port: Number(process.env.SUPPORT_PORT ?? 4013), app: createSupportApp() },
    { name: 'ai-assistant-service', port: Number(process.env.AI_PORT ?? 4014), app: createAIAssistantApp() },
    { name: 'payment-gateway-sim', port: Number(process.env.GATEWAY_SIM_PORT ?? 4101), app: createPaymentGatewaySimApp() },
    { name: 'sms-vendor-sim', port: Number(process.env.SMS_SIM_PORT ?? 4102), app: createSmsVendorSimApp() },
    { name: 'whatsapp-vendor-sim', port: Number(process.env.WHATSAPP_SIM_PORT ?? 4103), app: createWhatsappVendorSimApp() },
    { name: 'scanning-hub-sim', port: Number(process.env.SCANNING_SIM_PORT ?? 4104), app: createScanningHubSimApp() },
    { name: 'department-endpoint-sim', port: Number(process.env.DEPT_SIM_PORT ?? 4105), app: createDepartmentEndpointSimApp() },
  ];

  // Expose broker stats & real live dashboard metrics on notification-service
  const notifSvc = services.find((s) => s.name === 'notification-service')!;
  notifSvc.app.get('/ops/queues', (_req, res) => {
    res.json({ queues: globalBroker.getStats() });
  });
  notifSvc.app.get('/ops/dashboard', (_req, res) => {
    const apps = [...applicationRepo.applications.values()];
    const pays = [...paymentRepo.payments.values()];
    const sheets = [...scanningRepo.sheets.values()];
    res.json({
      registeredCandidates: applicationRepo.candidates.size,
      totalApplications: apps.length,
      paidApplications: pays.filter((p) => p.status === 'SUCCESS').length,
      pendingPayments: apps.filter((a) => a.status === 'PENDING_PAYMENT').length,
      allocatedSeats: allocationRepo.allocations.filter((a) => a.isActive).length,
      admitCardsReady: [...admitCardRepo.cardsByCandidate.values()].filter((c) => c.status === 'READY').length,
      scannedSheets: sheets.length,
      manualReviewQueue: sheets.filter((s) => s.status === 'MANUAL_REVIEW').length,
      objectionsReceived: objectionRepo.objections.size,
      refundsCompleted: paymentRepo.refunds.size,
      resultRevisions: resultRepo.revisions.length,
      openTickets: [...supportRepo.tickets.values()].filter((t) => t.status !== 'RESOLVED').length,
      queues: globalBroker.getStats(),
    });
  });

  for (const s of services) {
    s.app.listen(s.port, () => {
      console.log(`[ParikshaHub] ${s.name} listening on http://localhost:${s.port}`);
    });
  }

  // Periodic background queue drainer
  setInterval(() => {
    void globalBroker.drainAll();
  }, 250);

  console.log('[ParikshaHub] Demo token (admin):', signAccessToken({ sub: 'user-admin', email: 'admin@parikshahub.gov.in', role: 'ADMIN' }));
}

if (process.argv[1]?.includes('dev-orchestrator')) {
  main();
}
