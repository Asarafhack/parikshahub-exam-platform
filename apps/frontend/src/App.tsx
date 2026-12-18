import { useState, useEffect } from 'react';
import { Routes, Route, Link, useNavigate } from 'react-router-dom';

const API = {
  APP: 'http://localhost:4001',
  PAY: 'http://localhost:4002',
  ALLOC: 'http://localhost:4003',
  ADMIT: 'http://localhost:4004',
  SCAN: 'http://localhost:4005',
  SCORE: 'http://localhost:4006',
  OBJ: 'http://localhost:4007',
  RESULT: 'http://localhost:4008',
  NOTIF: 'http://localhost:4009',
  DEPT: 'http://localhost:4010',
  CONFIG: 'http://localhost:4011',
  RECRUIT: 'http://localhost:4012',
  SUPPORT: 'http://localhost:4013',
  AI: 'http://localhost:4014',
};

interface AuthState {
  token: string;
  user: { id: string; email: string; role: string; fullName: string };
}

function getDefaultPortalForRole(role: string): string {
  switch (role) {
    case 'CANDIDATE': return '/candidate';
    case 'CENTRE_OPERATOR': return '/centre';
    case 'EVALUATOR':
    case 'SUBJECT_EXPERT':
    case 'SCANNING_OPERATOR': return '/evaluator';
    case 'SUPPORT_AGENT':
    case 'SUPPORT_MANAGER':
    case 'HELPDESK_OPERATOR': return '/support';
    case 'RECRUITING_DEPARTMENT': return '/department';
    case 'FINANCE_OFFICER': return '/finance';
    case 'SUPER_ADMIN':
    case 'ADMIN':
    case 'EXAM_CONTROLLER': return '/admin';
    default: return '/';
  }
}

const PORTAL_LINKS = [
  { path: '/candidate', label: 'Candidate Portal', roles: ['CANDIDATE', 'ADMIN', 'SUPER_ADMIN'] },
  { path: '/admin', label: 'Board Admin', roles: ['ADMIN', 'SUPER_ADMIN', 'EXAM_CONTROLLER'] },
  { path: '/centre', label: 'Centre Ops', roles: ['CENTRE_OPERATOR', 'EXAM_CONTROLLER', 'ADMIN', 'SUPER_ADMIN'] },
  { path: '/evaluator', label: 'Evaluator', roles: ['EVALUATOR', 'SUBJECT_EXPERT', 'SCANNING_OPERATOR', 'ADMIN', 'SUPER_ADMIN'] },
  { path: '/support', label: 'Support Desk', roles: ['SUPPORT_AGENT', 'SUPPORT_MANAGER', 'HELPDESK_OPERATOR', 'ADMIN', 'SUPER_ADMIN'] },
  { path: '/department', label: 'Department', roles: ['RECRUITING_DEPARTMENT', 'ADMIN', 'SUPER_ADMIN'] },
  { path: '/finance', label: 'Finance & Audit', roles: ['FINANCE_OFFICER', 'ADMIN', 'SUPER_ADMIN'] },
  { path: '/governance', label: 'Governance', roles: ['ADMIN', 'SUPER_ADMIN'] },
];

const cardStyle: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid #cbd5e1',
  borderRadius: 10,
  padding: 18,
  boxShadow: '0 1px 3px rgba(15, 23, 42, 0.06)',
};

interface ToastItem {
  id: number;
  kind: 'success' | 'error' | 'info';
  text: string;
}

const btnPrimary: React.CSSProperties = {
  background: '#1e3a8a',
  color: '#ffffff',
  border: 'none',
  borderRadius: 6,
  padding: '8px 14px',
  cursor: 'pointer',
  fontWeight: 600,
  fontSize: 13,
};

const btnSecondary: React.CSSProperties = {
  background: '#f1f5f9',
  color: '#0f172a',
  border: '1px solid #cbd5e1',
  borderRadius: 6,
  padding: '7px 12px',
  cursor: 'pointer',
  fontSize: 13,
};

const inputStyle: React.CSSProperties = {
  padding: '8px 10px',
  borderRadius: 6,
  border: '1px solid #cbd5e1',
  width: '100%',
  boxSizing: 'border-box',
  fontSize: 13,
};

function StatusBadge({ label, tone = 'blue' }: { label: string; tone?: 'blue' | 'green' | 'amber' | 'red' }) {
  const colors = {
    blue: { bg: '#dbeafe', fg: '#1e40af' },
    green: { bg: '#dcfce7', fg: '#166534' },
    amber: { bg: '#fef3c7', fg: '#92400e' },
    red: { bg: '#fee2e2', fg: '#991b1b' },
  }[tone];
  return (
    <span style={{ background: colors.bg, color: colors.fg, padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700 }}>
      {label}
    </span>
  );
}

function RoleGuard({
  auth,
  allowedRoles,
  portalName,
  children,
}: {
  auth: AuthState | null;
  allowedRoles: string[];
  portalName: string;
  children: React.ReactNode;
}) {
  if (!auth) {
    return (
      <div style={cardStyle}>
        <h3 style={{ marginTop: 0, color: '#991b1b' }}>Authentication Required</h3>
        <p style={{ color: '#475569' }}>Please sign in to access the <strong>{portalName}</strong>.</p>
        <Link to="/login" style={{ ...btnPrimary, textDecoration: 'none', display: 'inline-block' }}>Go to Sign In</Link>
      </div>
    );
  }
  if (!allowedRoles.includes(auth.user.role)) {
    return (
      <div style={cardStyle}>
        <h3 style={{ marginTop: 0, color: '#991b1b' }}>403 — Access Denied</h3>
        <p style={{ color: '#475569' }}>
          Your role <strong>{auth.user.role}</strong> does not have permission to access the <strong>{portalName}</strong>.
        </p>
      </div>
    );
  }
  return <>{children}</>;
}

export default function App() {
  const [auth, setAuth] = useState<AuthState | null>(() => {
    try {
      const raw = sessionStorage.getItem('parikshahub_auth');
      return raw ? (JSON.parse(raw) as AuthState) : null;
    } catch {
      return null;
    }
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const navigate = useNavigate();

  function notify(kind: ToastItem['kind'], text: string) {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, kind, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }

  function saveAuth(next: AuthState | null) {
    setAuth(next);
    if (next) sessionStorage.setItem('parikshahub_auth', JSON.stringify(next));
    else sessionStorage.removeItem('parikshahub_auth');
  }

  const visibleLinks = auth
    ? PORTAL_LINKS.filter((l) => l.roles.includes(auth.user.role))
    : [];

  async function handleLogout() {
    if (auth) {
      await fetch(`${API.APP}/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${auth.token}` },
      }).catch(() => {});
    }
    saveAuth(null);
    notify('info', 'Signed out and session revoked.');
    navigate('/');
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f1f5f9', color: '#0f172a', display: 'flex', flexDirection: 'column' }}>
      <header className="ph-header" style={{ background: '#0f172a', color: '#ffffff', padding: '14px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <Link to="/" style={{ textDecoration: 'none', color: '#ffffff' }}>
          <strong style={{ fontSize: 20, letterSpacing: 0.3 }}>ParikshaHub</strong>
          <div style={{ fontSize: 12, color: '#94a3b8' }}>Saptagiri State Recruitment Board</div>
        </Link>
        <nav style={{ display: 'flex', gap: 16, fontSize: 13, alignItems: 'center', flexWrap: 'wrap' }}>
          <Link to="/" style={{ color: '#e2e8f0', textDecoration: 'none' }}>Home</Link>
          {visibleLinks.map((l) => (
            <Link key={l.path} to={l.path} style={{ color: '#93c5fd', textDecoration: 'none', fontWeight: 600 }}>
              {l.label}
            </Link>
          ))}
          {!auth ? (
            <Link to="/login" style={{ ...btnPrimary, textDecoration: 'none', background: '#2563eb' }}>Candidate / Staff Sign In</Link>
          ) : (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: '#cbd5e1' }}>{auth.user.fullName} ({auth.user.role})</span>
              <button onClick={handleLogout} style={{ ...btnSecondary, padding: '5px 10px' }}>Sign Out</button>
            </div>
          )}
        </nav>
      </header>

      <main className="ph-main ph-page" style={{ maxWidth: 1180, width: '100%', margin: '0 auto', padding: 24, flex: 1, boxSizing: 'border-box' }}>
        <Routes>
          <Route path="/" element={<PublicPortal />} />
          <Route path="/login" element={<LoginPage onSuccess={(a) => { saveAuth(a); notify('success', `Welcome, ${a.user.fullName}`); navigate(getDefaultPortalForRole(a.user.role)); }} />} />
          <Route path="/candidate" element={<RoleGuard auth={auth} allowedRoles={['CANDIDATE', 'ADMIN', 'SUPER_ADMIN']} portalName="Candidate Portal"><CandidatePortal auth={auth!} notify={notify} /></RoleGuard>} />
          <Route path="/admin" element={<RoleGuard auth={auth} allowedRoles={['ADMIN', 'SUPER_ADMIN', 'EXAM_CONTROLLER']} portalName="Board Administration Portal"><AdminControlCentre auth={auth!} /></RoleGuard>} />
          <Route path="/centre" element={<RoleGuard auth={auth} allowedRoles={['CENTRE_OPERATOR', 'EXAM_CONTROLLER', 'ADMIN', 'SUPER_ADMIN']} portalName="Examination Centre Portal"><CentrePortal auth={auth!} /></RoleGuard>} />
          <Route path="/evaluator" element={<RoleGuard auth={auth} allowedRoles={['EVALUATOR', 'SUBJECT_EXPERT', 'SCANNING_OPERATOR', 'ADMIN', 'SUPER_ADMIN']} portalName="Evaluator Portal"><EvaluatorPortal auth={auth!} /></RoleGuard>} />
          <Route path="/support" element={<RoleGuard auth={auth} allowedRoles={['SUPPORT_AGENT', 'SUPPORT_MANAGER', 'HELPDESK_OPERATOR', 'ADMIN', 'SUPER_ADMIN']} portalName="Support Operations Portal"><SupportPortal auth={auth!} /></RoleGuard>} />
          <Route path="/department" element={<RoleGuard auth={auth} allowedRoles={['RECRUITING_DEPARTMENT', 'ADMIN', 'SUPER_ADMIN']} portalName="Department Portal"><DepartmentPortal auth={auth!} /></RoleGuard>} />
          <Route path="/finance" element={<RoleGuard auth={auth} allowedRoles={['FINANCE_OFFICER', 'ADMIN', 'SUPER_ADMIN']} portalName="Finance & Audit Portal"><FinancePortal auth={auth!} /></RoleGuard>} />
          <Route path="/governance" element={<RoleGuard auth={auth} allowedRoles={['ADMIN', 'SUPER_ADMIN']} portalName="Governance & Approval Portal"><GovernancePortal auth={auth!} /></RoleGuard>} />
        </Routes>
      </main>

      <footer style={{ textAlign: 'center', padding: 16, fontSize: 12, color: '#64748b', borderTop: '1px solid #e2e8f0', background: '#ffffff' }}>
        Saptagiri State Recruitment Board · ParikshaHub Distributed Examination Platform · <Link to="/login" style={{ color: '#1e3a8a' }}>Staff & Candidate Portal Sign In</Link>
      </footer>

      <div className="ph-toast-container" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`ph-toast ph-toast-${t.kind}`}>
            <span>{t.text}</span>
            <button onClick={() => setToasts((p) => p.filter((x) => x.id !== t.id))} style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', fontWeight: 700 }}>×</button>
          </div>
        ))}
      </div>
    </div>
  );
}

function LoginPage({ onSuccess }: { onSuccess: (a: AuthState) => void }) {
  const [mode, setMode] = useState<'login' | 'register' | 'otp'>('login');
  const [email, setEmail] = useState('candidate@parikshahub.gov.in');
  const [password, setPassword] = useState('Demo@1234');
  const [otp, setOtp] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('9876543210');
  const [dob, setDob] = useState('1998-05-15');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const url =
        mode === 'otp' ? `${API.APP}/auth/otp/verify` :
        mode === 'register' ? `${API.APP}/auth/register` : `${API.APP}/auth/login`;
      const body =
        mode === 'otp' ? { email, otp } :
        mode === 'register' ? { email, password, fullName, phone, dob } : { email, password };
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Authentication failed');
      } else {
        onSuccess({ token: data.accessToken, user: data.user });
      }
    } catch {
      setError('Cannot reach Application Service on :4001. Run `npm run dev:all`.');
    } finally {
      setLoading(false);
    }
  }

  async function sendOtp() {
    setError('');
    const res = await fetch(`${API.APP}/auth/otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = await res.json();
    setNotice(data.message ?? 'OTP requested');
  }

  return (
    <div style={{ maxWidth: 480, margin: '24px auto', ...cardStyle }}>
      <h2 style={{ marginTop: 0 }}>{mode === 'login' ? 'Sign In to ParikshaHub' : mode === 'otp' ? 'Email OTP Login' : 'Candidate Registration'}</h2>
      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 12 }}>
        {mode === 'register' && (
          <>
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full Name" style={inputStyle} required />
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Mobile Number" style={inputStyle} required />
            <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} style={inputStyle} required />
          </>
        )}
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email Address" style={inputStyle} required />
        {mode === 'otp' ? (
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={otp} onChange={(e) => setOtp(e.target.value)} placeholder="6-digit OTP" style={inputStyle} required />
            <button type="button" style={btnSecondary} onClick={sendOtp}>Send OTP</button>
          </div>
        ) : (
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" style={inputStyle} required />
        )}
        <button type="submit" style={btnPrimary} disabled={loading}>
          {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : mode === 'otp' ? 'Verify & Sign In' : 'Create Account'}
        </button>
      </form>
      {notice && <div style={{ marginTop: 10, padding: 10, background: '#dcfce7', color: '#166534', borderRadius: 6, fontSize: 13 }}>{notice}</div>}
      {error && <div style={{ marginTop: 10, padding: 10, background: '#fee2e2', color: '#991b1b', borderRadius: 6, fontSize: 13 }}>{error}</div>}
      <div style={{ marginTop: 14, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={btnSecondary} onClick={() => setMode(mode === 'otp' ? 'login' : 'otp')}>
          {mode === 'otp' ? 'Password Login' : 'Email OTP'}
        </button>
        <button type="button" style={btnSecondary} onClick={() => setMode(mode === 'register' ? 'login' : 'register')}>
          {mode === 'register' ? 'Existing User? Sign In' : 'New Candidate? Register'}
        </button>
        <button type="button" style={btnSecondary} onClick={() => { setMode('login'); setEmail('candidate@parikshahub.gov.in'); setPassword('Demo@1234'); }}>Demo Candidate</button>
        <button type="button" style={btnSecondary} onClick={() => { setMode('login'); setEmail('admin@parikshahub.gov.in'); setPassword('Demo@1234'); }}>Demo Admin</button>
      </div>
    </div>
  );
}

function PublicPortal() {
  const [recruitments, setRecruitments] = useState<Array<{ id: string; code: string; title: string; vacancies: number; openDate: string; closeDate: string }>>([]);
  const [kb, setKb] = useState<Array<{ id: string; title: string; body: string }>>([]);
  const [qrToken, setQrToken] = useState('');
  const [qrResult, setQrResult] = useState<{ valid: boolean; reason?: string; centreId?: string; shiftNumber?: number; version?: number } | null>(null);

  useEffect(() => {
    fetch(`${API.RECRUIT}/recruitments/public`).then((r) => r.json()).then((d) => setRecruitments(d.recruitments ?? [])).catch(() => {});
    fetch(`${API.SUPPORT}/support/kb`).then((r) => r.json()).then((d) => setKb(d.articles ?? [])).catch(() => {});
  }, []);

  async function verifyQr() {
    const res = await fetch(`${API.ADMIT}/admit-cards/verify/${encodeURIComponent(qrToken)}`);
    setQrResult(await res.json());
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <section style={{ ...cardStyle, background: '#1e3a8a', color: '#ffffff' }}>
        <h2 style={{ margin: '0 0 6px 0' }}>Saptagiri State Combined Recruitment 2026</h2>
        <p style={{ margin: 0, color: '#dbeafe', fontSize: 14 }}>
          Official recruitment, examination centre allocation, admit card verification, and merit publication portal.
        </p>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        <div style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>Active Recruitment Notifications</h3>
          {recruitments.length === 0 ? <p style={{ color: '#64748b' }}>No active recruitments published yet.</p> : (
            recruitments.map((r) => (
              <div key={r.id} style={{ padding: '10px 0', borderBottom: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>{r.code}</strong>
                  <StatusBadge label={`${r.vacancies.toLocaleString()} Posts`} tone="green" />
                </div>
                <div style={{ fontSize: 13, marginTop: 4 }}>{r.title}</div>
              </div>
            ))
          )}
        </div>

        <div style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>Public Admit Card QR Verification</h3>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <input value={qrToken} onChange={(e) => setQrToken(e.target.value)} placeholder="Enter QR Token (e.g. QR-...)" style={inputStyle} />
            <button onClick={verifyQr} style={btnPrimary}>Verify</button>
          </div>
          {qrResult && (
            <div style={{ padding: 12, borderRadius: 6, background: qrResult.valid ? '#dcfce7' : '#fee2e2', fontSize: 13 }}>
              <StatusBadge label={qrResult.valid ? 'VALID ADMIT CARD' : 'INVALID / REVOKED'} tone={qrResult.valid ? 'green' : 'red'} />
              <div style={{ marginTop: 6 }}>
                {qrResult.valid
                  ? `Centre: ${qrResult.centreId} · Shift ${qrResult.shiftNumber} · Card v${qrResult.version}`
                  : qrResult.reason ?? 'Unknown QR token'}
              </div>
            </div>
          )}
        </div>

        <div style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>Helpdesk & Accessibility Info</h3>
          {kb.map((a) => (
            <div key={a.id} style={{ marginBottom: 10 }}>
              <strong style={{ fontSize: 13 }}>{a.title}</strong>
              <div style={{ fontSize: 12, color: '#475569' }}>{a.body}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function CandidatePortal({ auth, notify }: { auth: AuthState; notify: (kind: ToastItem['kind'], text: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [application, setApplication] = useState<{ id: string; status: string; requiresGroundFloor: boolean; requiresScribe: boolean } | null>(null);
  const [payment, setPayment] = useState<{ id: string; gatewayRef: string; status: string; amountPaise: number } | null>(null);
  const [admitCard, setAdmitCard] = useState<{ status: string; currentVersion: number; qrToken?: string; centreId?: string; shiftNumber?: number } | null>(null);
  const [resultData, setResultData] = useState<{ result: { rank: number; rawScore: number; normalisedScore: number; isSelected: boolean; wrongCount: number }; revisionHistory: Array<{ revisionNumber: number; reason: string; normalisedScore: number }> } | null>(null);
  const [objection, setObjection] = useState<{ id: string; questionNo: number; shiftNumber: number; claimedOption: string; rationale: string; status: string; refundTriggered: boolean } | null>(null);
  const [tickets, setTickets] = useState<Array<{ id: string; subject: string; status: string; priority: string }>>([]);
  const [banner, setBanner] = useState<string>('');

  const [groundFloor, setGroundFloor] = useState(false);
  const [scribe, setScribe] = useState(false);
  const [waiver, setWaiver] = useState(false);
  const [objQ, setObjQ] = useState(1);
  const [objOpt, setObjOpt] = useState('B');
  const [objReason, setObjReason] = useState('');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMsg, setTicketMsg] = useState('');

  async function submitApplication() {
    setBusy(true);
    try {
      const res = await fetch(`${API.APP}/applications`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
        body: JSON.stringify({ pref1DistrictId: 'DIST-1', pref2DistrictId: 'DIST-2', pref3DistrictId: 'DIST-3', requiresGroundFloor: groundFloor, requiresScribe: scribe, feeWaiverEligible: waiver }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify('error', data.error ?? 'Application submission failed');
        return setBanner(data.error ?? 'Application submission failed');
      }
      setApplication(data);
      notify('success', `Application ${data.id.slice(0, 8)} created (${data.status})`);
      setBanner(`Application ${data.id.slice(0, 8)} created (${data.status}).`);
    } finally {
      setBusy(false);
    }
  }

  async function initiatePayment() {
    if (!application) return setBanner('Submit an application first.');
    const res = await fetch(`${API.PAY}/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
      body: JSON.stringify({ applicationId: application.id, purpose: 'EXAM_FEE', idempotencyKey: `ui-${application.id}` }),
    });
    const data = await res.json();
    if (!res.ok) return setBanner(data.error ?? 'Payment initiation failed');
    setPayment(data.payment);
    setBanner(`Payment initiated: ₹${data.payment.amountPaise / 100}`);
  }

  async function simulatePaymentSuccess() {
    if (!payment) return;
    const res = await fetch(`${API.PAY}/payments/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventKey: `ui-cb-${payment.gatewayRef}`, gatewayRef: payment.gatewayRef, status: 'SUCCESS' }),
    });
    const data = await res.json();
    if (data.payment) setPayment(data.payment);
    setBanner('Payment confirmed by gateway callback.');
  }

  async function checkAdmitCard() {
    const res = await fetch(`${API.ADMIT}/admit-cards/status/${auth.user.id}`, { headers: { Authorization: `Bearer ${auth.token}` } });
    setAdmitCard(await res.json());
  }

  async function downloadPdf() {
    const res = await fetch(`${API.ADMIT}/admit-cards/download/${auth.user.id}`, { headers: { Authorization: `Bearer ${auth.token}` } });
    if (!res.ok) return setBanner((await res.json()).error ?? 'Admit card not ready');
    window.open(URL.createObjectURL(await res.blob()), '_blank');
  }

  async function loadResult() {
    const res = await fetch(`${API.RESULT}/results/candidate/${auth.user.id}`, { headers: { Authorization: `Bearer ${auth.token}` } });
    const data = await res.json();
    if (!res.ok) return setBanner(data.error ?? 'Result unavailable');
    setResultData(data);
  }

  async function submitObjection() {
    if (!window.confirm(`Submit objection for Question ${objQ} (Shift 1)?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`${API.OBJ}/objections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
        body: JSON.stringify({ shiftNumber: 1, questionNo: objQ, claimedOption: objOpt, rationale: objReason || 'Textbook reference', paymentId: 'demo-obj-pay' }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify('error', data.error ?? 'Objection failed');
        return setBanner(data.error ?? 'Objection failed');
      }
      setObjection(data);
      notify('success', `Objection filed for Q${objQ}`);
    } finally {
      setBusy(false);
    }
  }

  async function createTicket() {
    const res = await fetch(`${API.SUPPORT}/support/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
      body: JSON.stringify({ category: 'GENERAL', priority: 'MEDIUM', subject: ticketSubject, message: ticketMsg }),
    });
    const data = await res.json();
    if (!res.ok) return setBanner(data.error ?? 'Ticket creation failed');
    setTickets((prev) => [data, ...prev]);
    setTicketSubject('');
    setTicketMsg('');
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {banner && <div style={{ padding: 12, background: '#dbeafe', color: '#1e3a8a', borderRadius: 8, fontSize: 13, fontWeight: 500 }}>{banner}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 16 }}>
        <div style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>1. Application & Accessibility</h3>
          <label style={{ display: 'block', fontSize: 13 }}><input type="checkbox" checked={groundFloor} onChange={(e) => setGroundFloor(e.target.checked)} /> Require Ground-Floor Seat</label>
          <label style={{ display: 'block', fontSize: 13 }}><input type="checkbox" checked={scribe} onChange={(e) => setScribe(e.target.checked)} /> Require Scribe</label>
          <label style={{ display: 'block', fontSize: 13, marginBottom: 12 }}><input type="checkbox" checked={waiver} onChange={(e) => setWaiver(e.target.checked)} /> Fee Waiver Eligible</label>
          <button className="ph-btn" style={btnPrimary} disabled={busy} onClick={submitApplication}>
            {busy ? 'Working...' : 'Submit Application'}
          </button>
          {application && (
            <div style={{ marginTop: 12, padding: 10, background: '#f8fafc', borderRadius: 6, fontSize: 13 }}>
              <StatusBadge label={application.status} tone={application.status === 'SUBMITTED' ? 'green' : 'amber'} />
              <div style={{ marginTop: 6 }}>Reference: <code>{application.id.slice(0, 8)}</code></div>
            </div>
          )}
        </div>

        <div style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>2. Exam Fee Payment</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button style={btnPrimary} onClick={initiatePayment}>Initiate Exam Fee</button>
            {payment && payment.status === 'INITIATED' && <button style={btnSecondary} onClick={simulatePaymentSuccess}>Simulate Gateway Success</button>}
          </div>
          {payment && (
            <div style={{ marginTop: 12, padding: 10, background: '#f8fafc', borderRadius: 6, fontSize: 13 }}>
              <StatusBadge label={payment.status} tone={payment.status === 'SUCCESS' ? 'green' : 'amber'} />
              <div style={{ marginTop: 6 }}>Amount: <strong>₹{payment.amountPaise / 100}</strong> · Ref: <code>{payment.gatewayRef}</code></div>
            </div>
          )}
        </div>

        <div style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>3. Admit Card & Result</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <button style={btnSecondary} onClick={checkAdmitCard}>Card Status</button>
            <button style={btnSecondary} onClick={downloadPdf}>Download PDF</button>
            <button style={btnPrimary} onClick={loadResult}>View My Result</button>
          </div>
          {admitCard && (
            <div style={{ padding: 10, background: '#f8fafc', borderRadius: 6, fontSize: 13, marginBottom: 8 }}>
              <StatusBadge label={`CARD: ${admitCard.status}`} tone={admitCard.status === 'READY' ? 'green' : 'amber'} />
              {admitCard.qrToken && <div style={{ marginTop: 4 }}>QR: <code>{admitCard.qrToken}</code></div>}
            </div>
          )}
          {resultData && (
            <div style={{ padding: 12, background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 6, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Rank #{resultData.result.rank}</strong>
                <StatusBadge label={resultData.result.isSelected ? 'SELECTED' : 'NOT SELECTED'} tone={resultData.result.isSelected ? 'green' : 'red'} />
              </div>
              <div style={{ marginTop: 6 }}>Normalised Score: <strong>{resultData.result.normalisedScore}</strong> (Raw: {resultData.result.rawScore}, Wrong: {resultData.result.wrongCount})</div>
            </div>
          )}
        </div>

        <div style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>4. Answer Key Objection</h3>
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <input type="number" min={1} max={150} value={objQ} onChange={(e) => setObjQ(Number(e.target.value))} placeholder="Q#" style={inputStyle} />
            <input value={objOpt} onChange={(e) => setObjOpt(e.target.value)} placeholder="Claimed Option" style={inputStyle} />
          </div>
          <input value={objReason} onChange={(e) => setObjReason(e.target.value)} placeholder="Rationale" style={{ ...inputStyle, marginBottom: 8 }} />
          <button className="ph-btn" style={btnPrimary} disabled={busy} onClick={submitObjection}>
            {busy ? 'Submitting...' : 'Submit Objection'}
          </button>
          {objection && (
            <div style={{ marginTop: 12, padding: 12, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <strong>Answer Key Objection</strong>
                <StatusBadge label={objection.status} tone="blue" />
              </div>
              <div style={{ marginTop: 6 }}>Question {objection.questionNo} · Shift {objection.shiftNumber}</div>
              <div>Claimed answer: <strong>{objection.claimedOption}</strong></div>
              <div>Reason: {objection.rationale}</div>
              <div>Refund status: <strong>{objection.refundTriggered ? 'Initiated' : 'Not initiated'}</strong></div>
              <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>Ref: {objection.id}</div>
            </div>
          )}
        </div>

        <div style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>5. Support Grievance</h3>
          <input value={ticketSubject} onChange={(e) => setTicketSubject(e.target.value)} placeholder="Subject" style={{ ...inputStyle, marginBottom: 8 }} />
          <textarea value={ticketMsg} onChange={(e) => setTicketMsg(e.target.value)} placeholder="Describe your issue" style={{ ...inputStyle, marginBottom: 8 }} />
          <button style={btnPrimary} onClick={createTicket}>Create Ticket</button>
          {tickets.map((t) => (
            <div key={t.id} style={{ marginTop: 8, padding: 8, background: '#f8fafc', borderRadius: 6, fontSize: 12, display: 'flex', justifyContent: 'space-between' }}>
              <span>{t.subject}</span>
              <StatusBadge label={t.status} tone="blue" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function AdminControlCentre({ auth }: { auth: AuthState }) {
  const [metrics, setMetrics] = useState<Record<string, unknown> | null>(null);
  const [configs, setConfigs] = useState<Array<{ key: string; value: unknown; currentVersion: number }>>([]);
  const [aiQuestion, setAiQuestion] = useState('How many applications are waiting for payment confirmation?');
  const [aiPrompt, setAiPrompt] = useState('Change the application fee to 600');
  const [aiAnswer, setAiAnswer] = useState<string>('');
  const [proposal, setProposal] = useState<{ id: string; configKey: string; proposedValue: unknown; impactSummary: string; status: string } | null>(null);

  async function refreshDashboard() {
    setMetrics(await (await fetch(`${API.NOTIF}/ops/dashboard`)).json());
  }

  async function loadConfigs() {
    const data = await (await fetch(`${API.CONFIG}/config`, { headers: { Authorization: `Bearer ${auth.token}` } })).json();
    setConfigs(data.configs ?? []);
  }

  async function askAi() {
    const data = await (await fetch(`${API.AI}/ai/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
      body: JSON.stringify({ question: aiQuestion }),
    })).json();
    setAiAnswer(data.answer ?? data.error);
  }

  async function proposeConfigWithAi() {
    const data = await (await fetch(`${API.AI}/ai/propose-config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
      body: JSON.stringify({ prompt: aiPrompt }),
    })).json();
    if (data.id) setProposal(data);
  }

  async function confirmAiProposal() {
    if (!proposal) return;
    const data = await (await fetch(`${API.AI}/ai/proposals/${proposal.id}/confirm`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth.token}` },
    })).json();
    if (data.proposal) setProposal(data.proposal);
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Board Administration — Live Metrics</h3>
          <button style={btnPrimary} onClick={refreshDashboard}>Refresh Live Metrics</button>
        </div>
        {metrics && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginTop: 12 }}>
            {Object.entries(metrics).filter(([, v]) => typeof v !== 'object').map(([k, v]) => (
              <div key={k} style={{ background: '#f8fafc', padding: 10, borderRadius: 6, border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: 11, color: '#64748b' }}>{k}</div>
                <div style={{ fontSize: 20, fontWeight: 700 }}>{String(v)}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h3 style={{ margin: 0 }}>Central Configuration Engine</h3>
            <button style={btnSecondary} onClick={loadConfigs}>Load Configs</button>
          </div>
          {configs.map((c) => (
            <div key={c.key} style={{ padding: '8px 0', borderBottom: '1px solid #f1f5f9', fontSize: 13, display: 'flex', justifyContent: 'space-between' }}>
              <span><strong>{c.key}</strong></span>
              <span><code>{JSON.stringify(c.value)}</code> <StatusBadge label={`v${c.currentVersion}`} /></span>
            </div>
          ))}
        </div>

        <div style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>AI Admin Copilot <StatusBadge label="Mock AI Provider" tone="amber" /></h3>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input value={aiQuestion} onChange={(e) => setAiQuestion(e.target.value)} style={inputStyle} />
            <button style={btnPrimary} onClick={askAi}>Ask</button>
          </div>
          {aiAnswer && <div style={{ padding: 10, background: '#f8fafc', borderRadius: 6, fontSize: 13, marginBottom: 10 }}>{aiAnswer}</div>}
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} style={inputStyle} />
            <button style={btnSecondary} onClick={proposeConfigWithAi}>Propose</button>
          </div>
          {proposal && (
            <div style={{ padding: 10, background: '#fef3c7', borderRadius: 6, fontSize: 13 }}>
              <div><strong>{proposal.configKey}</strong> → <code>{JSON.stringify(proposal.proposedValue)}</code></div>
              <div style={{ fontSize: 12, margin: '4px 0 8px' }}>{proposal.impactSummary}</div>
              {proposal.status === 'PENDING_CONFIRMATION' ? (
                <button style={btnPrimary} onClick={confirmAiProposal}>Human Confirm Proposal</button>
              ) : (
                <StatusBadge label={proposal.status} tone="green" />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function CentrePortal({ auth }: { auth: AuthState }) {
  const [centres, setCentres] = useState<Array<{ id: string; code: string; name: string; totalSeats: number; groundFloorSeats: number }>>([]);
  async function loadCentres() {
    const data = await (await fetch(`${API.ALLOC}/centres`, { headers: { Authorization: `Bearer ${auth.token}` } })).json();
    setCentres(data.centres ?? []);
  }
  return (
    <div style={cardStyle}>
      <h3 style={{ marginTop: 0 }}>Examination Centre Portal</h3>
      <button style={btnPrimary} onClick={loadCentres}>Load Assigned Centres</button>
      <div style={{ marginTop: 12, display: 'grid', gap: 8 }}>
        {centres.map((c) => (
          <div key={c.id} style={{ padding: 10, background: '#f8fafc', borderRadius: 6, fontSize: 13, display: 'flex', justifyContent: 'space-between' }}>
            <span><strong>{c.code}</strong> — {c.name}</span>
            <span>{c.totalSeats} seats ({c.groundFloorSeats} ground-floor)</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function EvaluatorPortal({ auth }: { auth: AuthState }) {
  const [sheets, setSheets] = useState<Array<{ id: string; candidateId: string; shiftNumber: number; status: string }>>([]);
  async function loadQueue() {
    const data = await (await fetch(`${API.SCAN}/scans/review-queue`, { headers: { Authorization: `Bearer ${auth.token}` } })).json();
    setSheets(data.sheets ?? []);
  }
  return (
    <div style={cardStyle}>
      <h3 style={{ marginTop: 0 }}>Evaluator Portal — Manual Sheet Review</h3>
      <button style={btnPrimary} onClick={loadQueue}>Load Manual Review Queue</button>
      {sheets.length === 0 ? <p style={{ color: '#64748b', fontSize: 13 }}>No unreadable sheets currently awaiting manual review.</p> : (
        sheets.map((s) => <div key={s.id} style={{ padding: 8, borderBottom: '1px solid #e2e8f0', fontSize: 13 }}>{s.candidateId} · Shift {s.shiftNumber} · <StatusBadge label={s.status} tone="amber" /></div>)
      )}
    </div>
  );
}

function SupportPortal({ auth }: { auth: AuthState }) {
  const [tickets, setTickets] = useState<Array<{ id: string; subject: string; status: string; priority: string }>>([]);
  async function loadTickets() {
    const data = await (await fetch(`${API.SUPPORT}/support/tickets`, { headers: { Authorization: `Bearer ${auth.token}` } })).json();
    setTickets(data.tickets ?? []);
  }
  return (
    <div style={cardStyle}>
      <h3 style={{ marginTop: 0 }}>Support Operations Portal</h3>
      <button style={btnPrimary} onClick={loadTickets}>Load Support Tickets</button>
      {tickets.length === 0 ? <p style={{ color: '#64748b', fontSize: 13 }}>No open support tickets.</p> : (
        tickets.map((t) => (
          <div key={t.id} style={{ padding: 10, borderBottom: '1px solid #e2e8f0', fontSize: 13, display: 'flex', justifyContent: 'space-between' }}>
            <span><strong>{t.subject}</strong></span>
            <span><StatusBadge label={t.priority} tone="amber" /> <StatusBadge label={t.status} tone="blue" /></span>
          </div>
        ))
      )}
    </div>
  );
}

function DepartmentPortal({ auth }: { auth: AuthState }) {
  const [deliveries, setDeliveries] = useState<Array<{ id: string; departmentCode: string; revisionNumber: number; status: string }>>([]);
  async function loadDeliveries() {
    const data = await (await fetch(`${API.DEPT}/departments/deliveries`, { headers: { Authorization: `Bearer ${auth.token}` } })).json();
    setDeliveries(data.deliveries ?? []);
  }
  return (
    <div style={cardStyle}>
      <h3 style={{ marginTop: 0 }}>Department Portal</h3>
      <button style={btnPrimary} onClick={loadDeliveries}>Load Department Deliveries</button>
      {deliveries.length === 0 ? <p style={{ color: '#64748b', fontSize: 13 }}>No department deliveries recorded yet.</p> : (
        deliveries.map((d) => <div key={d.id} style={{ padding: 8, borderBottom: '1px solid #e2e8f0', fontSize: 13 }}>{d.departmentCode} · Rev {d.revisionNumber} · <StatusBadge label={d.status} tone="green" /></div>)
      )}
    </div>
  );
}

function FinancePortal({ auth }: { auth: AuthState }) {
  const [data, setData] = useState<{ payments: Array<{ id: string; amountPaise: number; status: string }>; refunds: Array<{ id: string; amountPaise: number; status: string }> } | null>(null);
  async function loadPayments() {
    setData(await (await fetch(`${API.PAY}/payments`, { headers: { Authorization: `Bearer ${auth.token}` } })).json());
  }
  return (
    <div style={cardStyle}>
      <h3 style={{ marginTop: 0 }}>Finance & Audit Portal</h3>
      <button style={btnPrimary} onClick={loadPayments}>Load Payments & Refunds</button>
      {data && (
        <div style={{ marginTop: 12, fontSize: 13 }}>
          <strong>Payments: {data.payments.length}</strong> · <strong>Refunds: {data.refunds.length}</strong>
        </div>
      )}
    </div>
  );
}

function GovernancePortal({ auth }: { auth: AuthState }) {
  const [logs, setLogs] = useState<Array<{ id: string; action: string; actorRole: string; resourceType: string; createdAt: string }>>([]);
  async function loadAudit() {
    const data = await (await fetch(`${API.CONFIG}/audit-logs`, { headers: { Authorization: `Bearer ${auth.token}` } })).json();
    setLogs(data.logs ?? []);
  }
  return (
    <div style={cardStyle}>
      <h3 style={{ marginTop: 0 }}>Governance & Approval Portal</h3>
      <button style={btnPrimary} onClick={loadAudit}>Load Governance Audit Trail</button>
      {logs.length === 0 ? <p style={{ color: '#64748b', fontSize: 13 }}>No audit events recorded yet.</p> : (
        logs.map((l) => (
          <div key={l.id} style={{ padding: 8, borderBottom: '1px solid #e2e8f0', fontSize: 12 }}>
            <StatusBadge label={l.action} tone="blue" /> · {l.actorRole} · {l.resourceType}
          </div>
        ))
      )}
    </div>
  );
}
