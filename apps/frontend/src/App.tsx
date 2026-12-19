import { useState, useEffect } from 'react';
import { Routes, Route, Link, useNavigate } from 'react-router-dom';

const IS_PROD = import.meta.env.PROD;
const API = {
  APP: IS_PROD ? '/api/app' : 'http://localhost:4001',
  PAY: IS_PROD ? '/api/pay' : 'http://localhost:4002',
  ALLOC: IS_PROD ? '/api/alloc' : 'http://localhost:4003',
  ADMIT: IS_PROD ? '/api/admit' : 'http://localhost:4004',
  SCAN: IS_PROD ? '/api/scan' : 'http://localhost:4005',
  SCORE: IS_PROD ? '/api/score' : 'http://localhost:4006',
  OBJ: IS_PROD ? '/api/obj' : 'http://localhost:4007',
  RESULT: IS_PROD ? '/api/result' : 'http://localhost:4008',
  NOTIF: IS_PROD ? '/api/notif' : 'http://localhost:4009',
  DEPT: IS_PROD ? '/api/dept' : 'http://localhost:4010',
  CONFIG: IS_PROD ? '/api/config' : 'http://localhost:4011',
  RECRUIT: IS_PROD ? '/api/recruit' : 'http://localhost:4012',
  SUPPORT: IS_PROD ? '/api/support' : 'http://localhost:4013',
  AI: IS_PROD ? '/api/ai' : 'http://localhost:4014',
};

interface AuthState {
  token: string;
  user: { id: string; email: string; role: string; fullName: string };
}

interface ToastItem {
  id: number;
  kind: 'success' | 'error' | 'info';
  text: string;
}

async function safeJson<T = Record<string, unknown>>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return { error: text } as unknown as T;
  }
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
  { path: '/candidate', label: 'Candidate Portal', roles: ['CANDIDATE'] },
  { path: '/admin', label: 'Board Admin', roles: ['ADMIN', 'SUPER_ADMIN', 'EXAM_CONTROLLER'] },
  { path: '/centre', label: 'Centre Ops', roles: ['CENTRE_OPERATOR', 'EXAM_CONTROLLER'] },
  { path: '/evaluator', label: 'Evaluator', roles: ['EVALUATOR', 'SUBJECT_EXPERT', 'SCANNING_OPERATOR'] },
  { path: '/support', label: 'Support Desk', roles: ['SUPPORT_AGENT', 'SUPPORT_MANAGER', 'HELPDESK_OPERATOR', 'ADMIN', 'SUPER_ADMIN'] },
  { path: '/department', label: 'Department', roles: ['RECRUITING_DEPARTMENT'] },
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

const btnPrimary: React.CSSProperties = {
  background: '#1d4ed8',
  color: '#ffffff',
  border: 'none',
  borderRadius: 6,
  padding: '9px 15px',
  cursor: 'pointer',
  fontWeight: 600,
  fontSize: 13,
};

const btnSecondary: React.CSSProperties = {
  background: '#f1f5f9',
  color: '#0f172a',
  border: '1px solid #cbd5e1',
  borderRadius: 6,
  padding: '8px 13px',
  cursor: 'pointer',
  fontSize: 13,
  fontWeight: 500,
};

const inputStyle: React.CSSProperties = {
  padding: '9px 11px',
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
    <span style={{ background: colors.bg, color: colors.fg, padding: '3px 9px', borderRadius: 999, fontSize: 11, fontWeight: 700, letterSpacing: 0.2 }}>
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
      <div className="ph-card" style={cardStyle}>
        <h3 style={{ marginTop: 0, color: '#991b1b' }}>Authentication Required</h3>
        <p style={{ color: '#475569' }}>Please sign in to access the <strong>{portalName}</strong>.</p>
        <Link to="/login" className="ph-btn" style={{ ...btnPrimary, textDecoration: 'none', display: 'inline-block' }}>Go to Sign In</Link>
      </div>
    );
  }
  if (!allowedRoles.includes(auth.user.role)) {
    return (
      <div className="ph-card" style={cardStyle}>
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
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3800);
  }

  function saveAuth(next: AuthState | null) {
    setAuth(next);
    if (next) sessionStorage.setItem('parikshahub_auth', JSON.stringify(next));
    else sessionStorage.removeItem('parikshahub_auth');
  }

  const visibleLinks = auth ? PORTAL_LINKS.filter((l) => l.roles.includes(auth.user.role)) : [];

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
      <header className="ph-header" style={{ background: 'rgba(15, 23, 42, 0.96)', color: '#ffffff', padding: '12px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, borderBottom: '2px solid #d97706' }}>
        <Link to="/" style={{ textDecoration: 'none', color: '#ffffff', display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src="/logo.svg" alt="ParikshaHub Emblem" width={36} height={36} />
          <div>
            <strong style={{ fontSize: 18, letterSpacing: 0.3, display: 'block', lineHeight: 1.1 }}>ParikshaHub</strong>
            <span style={{ fontSize: 11, color: '#cbd5e1' }}>Saptagiri State Recruitment Board</span>
          </div>
        </Link>

        <nav style={{ display: 'flex', gap: 16, fontSize: 13, alignItems: 'center', flexWrap: 'wrap' }}>
          <Link to="/" style={{ color: '#e2e8f0', textDecoration: 'none', fontWeight: 500 }}>Home</Link>
          {!auth && (
            <>
              <a href="/#notices" style={{ color: '#e2e8f0', textDecoration: 'none' }}>Notices</a>
              <a href="/#verify-qr" style={{ color: '#e2e8f0', textDecoration: 'none' }}>Verify QR</a>
            </>
          )}
          {visibleLinks.map((l) => (
            <Link key={l.path} to={l.path} style={{ color: '#93c5fd', textDecoration: 'none', fontWeight: 600 }}>
              {l.label}
            </Link>
          ))}
          {!auth ? (
            <Link to="/login" className="ph-btn" style={{ ...btnPrimary, textDecoration: 'none' }}>Sign In</Link>
          ) : (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: '#cbd5e1' }}>{auth.user.fullName} ({auth.user.role})</span>
              <button onClick={handleLogout} className="ph-btn" style={{ ...btnSecondary, padding: '6px 10px' }}>Sign Out</button>
            </div>
          )}
        </nav>
      </header>

      <main className="ph-main ph-page" style={{ maxWidth: 1180, width: '100%', margin: '0 auto', padding: 24, flex: 1, boxSizing: 'border-box' }}>
        <Routes>
          <Route path="/" element={<PublicPortal />} />
          <Route path="/login" element={<LoginPage onSuccess={(a) => { saveAuth(a); notify('success', `Signed in as ${a.user.fullName}`); navigate(getDefaultPortalForRole(a.user.role)); }} />} />
          <Route path="/candidate" element={<RoleGuard auth={auth} allowedRoles={['CANDIDATE', 'ADMIN', 'SUPER_ADMIN']} portalName="Candidate Portal"><CandidatePortal auth={auth!} notify={notify} /></RoleGuard>} />
          <Route path="/admin" element={<RoleGuard auth={auth} allowedRoles={['ADMIN', 'SUPER_ADMIN', 'EXAM_CONTROLLER']} portalName="Board Administration Portal"><AdminControlCentre auth={auth!} notify={notify} /></RoleGuard>} />
          <Route path="/centre" element={<RoleGuard auth={auth} allowedRoles={['CENTRE_OPERATOR', 'EXAM_CONTROLLER', 'ADMIN', 'SUPER_ADMIN']} portalName="Examination Centre Portal"><CentrePortal auth={auth!} /></RoleGuard>} />
          <Route path="/evaluator" element={<RoleGuard auth={auth} allowedRoles={['EVALUATOR', 'SUBJECT_EXPERT', 'SCANNING_OPERATOR', 'ADMIN', 'SUPER_ADMIN']} portalName="Evaluator Portal"><EvaluatorPortal auth={auth!} /></RoleGuard>} />
          <Route path="/support" element={<RoleGuard auth={auth} allowedRoles={['SUPPORT_AGENT', 'SUPPORT_MANAGER', 'HELPDESK_OPERATOR', 'ADMIN', 'SUPER_ADMIN']} portalName="Support Operations Portal"><SupportPortal auth={auth!} /></RoleGuard>} />
          <Route path="/department" element={<RoleGuard auth={auth} allowedRoles={['RECRUITING_DEPARTMENT', 'ADMIN', 'SUPER_ADMIN']} portalName="Department Portal"><DepartmentPortal auth={auth!} /></RoleGuard>} />
          <Route path="/finance" element={<RoleGuard auth={auth} allowedRoles={['FINANCE_OFFICER', 'ADMIN', 'SUPER_ADMIN']} portalName="Finance & Audit Portal"><FinancePortal auth={auth!} /></RoleGuard>} />
          <Route path="/governance" element={<RoleGuard auth={auth} allowedRoles={['ADMIN', 'SUPER_ADMIN']} portalName="Governance & Approval Portal"><GovernancePortal auth={auth!} /></RoleGuard>} />
        </Routes>
      </main>

      <footer style={{ padding: '18px 24px', fontSize: 12, color: '#475569', borderTop: '1px solid #cbd5e1', background: '#ffffff' }}>
        <div style={{ maxWidth: 1180, margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <img src="/logo.svg" alt="ParikshaHub" width={20} height={20} />
            <span><strong>Saptagiri State Recruitment Board</strong> · ParikshaHub Examination Portal</span>
          </div>
          <div style={{ display: 'flex', gap: 16 }}>
            <span>Accessibility & Scribe Support Available</span>
            <Link to="/login" style={{ color: '#1d4ed8', fontWeight: 600, textDecoration: 'none' }}>Staff & Candidate Sign In</Link>
          </div>
        </div>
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
  const [mode, setMode] = useState<'otp' | 'password' | 'register'>('otp');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [dob, setDob] = useState('1998-05-15');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = setTimeout(() => setOtpCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [otpCooldown]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!email.includes('@')) return setError('Please enter a valid email address.');
    if (mode === 'otp' && otp.trim().length !== 6) return setError('Please enter the 6-digit verification code.');
    if (mode === 'password' && password.length < 6) return setError('Please enter your account password.');
    if (mode === 'register' && (fullName.trim().length < 2 || phone.trim().length < 10)) {
      return setError('Please enter your full name and a valid 10-digit mobile number.');
    }

    setLoading(true);
    try {
      const url =
        mode === 'otp'
          ? `${API.APP}/auth/otp/verify`
          : mode === 'password'
            ? `${API.APP}/auth/login`
            : `${API.APP}/auth/register`;
      const body =
        mode === 'otp'
          ? { email, otp }
          : mode === 'password'
            ? { email, password }
            : { email, fullName, phone, dob };
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await safeJson<{ accessToken?: string; user?: AuthState['user']; error?: string }>(res);
      if (!res.ok) {
        setError(data.error ?? 'Authentication failed. Please verify your code or details.');
      } else if (mode === 'register') {
        setMode('otp');
        setOtp('');
        const otpRes = await fetch(`${API.APP}/auth/otp/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const otpData = await safeJson<{ message?: string; error?: string }>(otpRes);
        if (!otpRes.ok) {
          setNotice('Account created! Click "Send OTP" below to verify your email and sign in.');
        } else {
          setNotice(otpData.message ?? `Account created! Enter the 6-digit verification code sent to ${email} to confirm & sign in.`);
          setOtpCooldown(30);
        }
      } else if (data.accessToken && data.user) {
        onSuccess({ token: data.accessToken, user: data.user });
      }
    } catch {
      setError('Cannot reach Application Service on :4001. Ensure backend services are running.');
    } finally {
      setLoading(false);
    }
  }

  async function sendOtp() {
    setError('');
    if (!email.includes('@')) return setError('Enter your registered email address first.');
    const res = await fetch(`${API.APP}/auth/otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = await safeJson<{ message?: string; error?: string }>(res);
    if (!res.ok) return setError(data.error ?? `Failed to send OTP (HTTP ${res.status}).`);
    setNotice(data.message ?? 'Verification code sent if account exists.');
    setOtpCooldown(30);
  }

  return (
    <div className="ph-card" style={{ maxWidth: 460, margin: '24px auto', ...cardStyle }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        <img src="/logo.svg" alt="ParikshaHub" width={34} height={34} />
        <div>
          <h2 style={{ margin: 0, fontSize: 18 }}>ParikshaHub Portal Sign In</h2>
          <div style={{ fontSize: 12, color: '#64748b' }}>Saptagiri State Recruitment Board</div>
        </div>
      </div>

      <div className="ph-tabs">
        <button type="button" className={`ph-tab ${mode === 'otp' ? 'active' : ''}`} onClick={() => { setMode('otp'); setError(''); }}>Email OTP</button>
        <button type="button" className={`ph-tab ${mode === 'password' ? 'active' : ''}`} onClick={() => { setMode('password'); setError(''); }}>Staff / Password</button>
        <button type="button" className={`ph-tab ${mode === 'register' ? 'active' : ''}`} onClick={() => { setMode('register'); setError(''); }}>Register</button>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 12 }}>
        {mode === 'register' && (
          <>
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full Name (as per official ID)" style={inputStyle} required />
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Mobile Number (10 digits)" style={inputStyle} required />
            <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} style={inputStyle} required />
          </>
        )}
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Registered Email Address" style={inputStyle} required />
        {mode === 'otp' && (
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={otp} onChange={(e) => setOtp(e.target.value)} placeholder="6-digit Email OTP" maxLength={6} style={inputStyle} required />
            <button type="button" className="ph-btn" style={btnSecondary} disabled={otpCooldown > 0} onClick={sendOtp}>
              {otpCooldown > 0 ? `Resend (${otpCooldown}s)` : 'Send OTP'}
            </button>
          </div>
        )}
        {mode === 'password' && (
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Account Password"
              style={inputStyle}
              required
            />
            <button type="button" className="ph-btn" style={btnSecondary} onClick={() => setShowPassword((s) => !s)}>
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        )}
        <button type="submit" className="ph-btn" style={btnPrimary} disabled={loading}>
          {loading
            ? 'Authenticating...'
            : mode === 'otp'
              ? 'Verify OTP & Sign In'
              : mode === 'password'
                ? 'Sign In'
                : 'Create Candidate Account'}
        </button>
      </form>

      {notice && <div style={{ marginTop: 12, padding: 10, background: '#dcfce7', color: '#166534', borderRadius: 6, fontSize: 13 }}>{notice}</div>}
      {error && <div style={{ marginTop: 12, padding: 10, background: '#fee2e2', color: '#991b1b', borderRadius: 6, fontSize: 13 }}>{error}</div>}
    </div>
  );
}

function PublicPortal() {
  const [recruitments, setRecruitments] = useState<Array<{ id: string; code: string; title: string; vacancies: number }>>([]);
  const [kb, setKb] = useState<Array<{ id: string; title: string; body: string }>>([]);
  const [qrToken, setQrToken] = useState('');
  const [qrResult, setQrResult] = useState<{ valid: boolean; reason?: string; centreId?: string; shiftNumber?: number; version?: number } | null>(null);

  useEffect(() => {
    fetch(`${API.RECRUIT}/recruitments/public`).then((r) => r.json()).then((d) => setRecruitments(d.recruitments ?? [])).catch(() => {});
    fetch(`${API.SUPPORT}/support/kb`).then((r) => r.json()).then((d) => setKb(d.articles ?? [])).catch(() => {});
  }, []);

  async function verifyQr() {
    if (!qrToken.trim()) return;
    const res = await fetch(`${API.ADMIT}/admit-cards/verify/${encodeURIComponent(qrToken.trim())}`);
    setQrResult(await res.json());
  }

  return (
    <div style={{ display: 'grid', gap: 22 }}>
      <section className="ph-hero">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
          <div style={{ maxWidth: 680 }}>
            <StatusBadge label="OFFICIAL RECRUITMENT PORTAL · 2026 CYCLE" tone="amber" />
            <h1 style={{ margin: '10px 0 8px', fontSize: 28, lineHeight: 1.2 }}>Saptagiri State Combined Recruitment 2026</h1>
            <p style={{ margin: 0, color: '#dbeafe', fontSize: 14, lineHeight: 1.5 }}>
              Transparent, deterministic examination centre allocation, verifiable QR admit cards, and immutable merit publication.
            </p>
            <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
              <Link to="/login" className="ph-btn" style={{ ...btnPrimary, background: '#d97706', textDecoration: 'none' }}>Apply / Candidate Sign In</Link>
              <a href="#verify-qr" className="ph-btn" style={{ ...btnSecondary, textDecoration: 'none' }}>Verify Admit Card QR</a>
            </div>
          </div>
          <img src="/logo.svg" alt="SSRB Seal" width={72} height={72} style={{ opacity: 0.95 }} />
        </div>

        <div className="ph-stat-strip">
          <div className="ph-stat-box"><div style={{ fontSize: 20, fontWeight: 700 }}>3,200</div><div style={{ fontSize: 12, color: '#dbeafe' }}>Available Posts</div></div>
          <div className="ph-stat-box"><div style={{ fontSize: 20, fontWeight: 700 }}>450</div><div style={{ fontSize: 12, color: '#dbeafe' }}>Exam Centres</div></div>
          <div className="ph-stat-box"><div style={{ fontSize: 20, fontWeight: 700 }}>30</div><div style={{ fontSize: 12, color: '#dbeafe' }}>Districts</div></div>
          <div className="ph-stat-box"><div style={{ fontSize: 20, fontWeight: 700 }}>3 Shifts</div><div style={{ fontSize: 12, color: '#dbeafe' }}>Across 2 Exam Days</div></div>
        </div>
      </section>

      <section>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#475569', marginBottom: 8, textTransform: 'uppercase' }}>Examination Lifecycle</div>
        <div className="ph-lifecycle">
          {['1. Apply', '2. Pay Fee / Waiver', '3. Centre Allocation', '4. Admit Card', '5. Exam & OMR', '6. Merit Result'].map((s) => (
            <span key={s} className="ph-step-pill">{s}</span>
          ))}
        </div>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 16 }}>
        <div id="notices" className="ph-card" style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>Published Recruitment Notifications</h3>
          {recruitments.length === 0 ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>Start backend services to view live published notices.</p>
          ) : (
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

        <div id="verify-qr" className="ph-card" style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>Public Admit Card QR Verification</h3>
          <p style={{ fontSize: 12, color: '#64748b', marginTop: 0 }}>Verify authenticity of any issued admit card QR token; revoked or superseded cards are rejected.</p>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <input value={qrToken} onChange={(e) => setQrToken(e.target.value)} placeholder="Enter QR Token (e.g. QR-...)" style={inputStyle} />
            <button onClick={verifyQr} className="ph-btn" style={btnPrimary}>Verify</button>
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

        <div className="ph-card" style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>Helpdesk & Accessibility</h3>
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
  const [application, setApplication] = useState<{ id: string; status: string } | null>(null);
  const [payment, setPayment] = useState<{ id: string; gatewayRef: string; status: string; amountPaise: number } | null>(null);
  const [admitCard, setAdmitCard] = useState<{ status: string; currentVersion: number; qrToken?: string; centreId?: string; shiftNumber?: number } | null>(null);
  const [resultData, setResultData] = useState<{ result: { rank: number; rawScore: number; normalisedScore: number; isSelected: boolean; wrongCount: number } } | null>(null);
  const [objection, setObjection] = useState<{ id: string; questionNo: number; shiftNumber: number; claimedOption: string; rationale: string; status: string; refundTriggered: boolean } | null>(null);
  const [tickets, setTickets] = useState<Array<{ id: string; subject: string; status: string }>>([]);

  const [pref1, setPref1] = useState('DIST-1');
  const [pref2, setPref2] = useState('DIST-2');
  const [pref3, setPref3] = useState('DIST-3');
  const [groundFloor, setGroundFloor] = useState(false);
  const [scribe, setScribe] = useState(false);
  const [waiver, setWaiver] = useState(false);
  const [objQ, setObjQ] = useState(1);
  const [objOpt, setObjOpt] = useState('B');
  const [objReason, setObjReason] = useState('');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMsg, setTicketMsg] = useState('');
  const [photoVersion, setPhotoVersion] = useState<number | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API.ADMIT}/admit-cards/status/${auth.user.id}`, { headers: { Authorization: `Bearer ${auth.token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) setAdmitCard(d); })
      .catch(() => {});
  }, [auth.user.id, auth.token]);

  async function uploadCandidatePhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      setPhotoPreview(dataUrl);
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const res = await fetch(`${API.APP}/candidates/${auth.user.id}/photo`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
        body: JSON.stringify({ photoBase64: base64 }),
      });
      const data = await safeJson<{ photoVersion?: number; error?: string }>(res);
      if (!res.ok) return notify('error', data.error ?? 'Photo upload failed.');
      setPhotoVersion(data.photoVersion ?? 2);
      notify('success', `Photo v${data.photoVersion ?? 2} uploaded. Priority admit card regeneration queued.`);
    } finally {
      setBusy(false);
    }
  }

  async function submitApplication() {
    setBusy(true);
    try {
      const res = await fetch(`${API.APP}/applications`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
        body: JSON.stringify({ pref1DistrictId: pref1, pref2DistrictId: pref2, pref3DistrictId: pref3, requiresGroundFloor: groundFloor, requiresScribe: scribe, feeWaiverEligible: waiver }),
      });
      const data = await res.json();
      if (!res.ok) return notify('error', data.error ?? 'Could not submit application.');
      setApplication(data);
      notify('success', `Application ${data.id.slice(0, 8)} created (${data.status})`);
    } finally {
      setBusy(false);
    }
  }

  async function initiatePayment() {
    if (!application) return notify('info', 'Please submit an application first.');
    setBusy(true);
    try {
      const res = await fetch(`${API.PAY}/payments/initiate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
        body: JSON.stringify({ applicationId: application.id, purpose: 'EXAM_FEE', idempotencyKey: `ui-${application.id}` }),
      });
      const data = await safeJson<{
        payment?: { id: string; gatewayRef: string; status: string; amountPaise: number };
        razorpayOrderId?: string;
        razorpayKeyId?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.payment) return notify('error', data.error ?? 'Payment initiation failed.');
      setPayment(data.payment);

      const Rzp = (window as unknown as { Razorpay?: new (opts: Record<string, unknown>) => { open: () => void } }).Razorpay;
      if (data.razorpayOrderId && data.razorpayKeyId && Rzp) {
        const payRef = data.payment.gatewayRef;
        const rzp = new Rzp({
          key: data.razorpayKeyId,
          amount: data.payment.amountPaise,
          currency: 'INR',
          name: 'ParikshaHub',
          description: 'Examination Fee',
          order_id: data.razorpayOrderId,
          handler: async () => {
            const cb = await fetch(`${API.PAY}/payments/callback`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ eventKey: `rzp-${payRef}`, gatewayRef: payRef, status: 'SUCCESS' }),
            });
            const cbData = await safeJson<{ payment?: { id: string; gatewayRef: string; status: string; amountPaise: number } }>(cb);
            if (cbData.payment) setPayment(cbData.payment);
            notify('success', 'Razorpay Test payment settled.');
          },
          modal: {
            ondismiss: () => {
              notify('info', 'Razorpay checkout closed. You can retry or use Simulator Approve / Reject below.');
            },
          },
        });
        rzp.open();
        return;
      }

      notify('info', `Payment order created: ₹${data.payment.amountPaise / 100}`);
    } finally {
      setBusy(false);
    }
  }

  async function simulatePayment(status: 'SUCCESS' | 'FAILED') {
    if (!payment) return;
    setBusy(true);
    try {
      const res = await fetch(`${API.PAY}/payments/callback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventKey: `ui-cb-${status}-${payment.gatewayRef}`, gatewayRef: payment.gatewayRef, status }),
      });
      const data = await res.json();
      if (data.payment) setPayment(data.payment);
      notify(status === 'SUCCESS' ? 'success' : 'error', status === 'SUCCESS' ? 'Payment settled via simulator.' : 'Payment rejected via simulator.');
    } finally {
      setBusy(false);
    }
  }

  async function checkAdmitCard() {
    const res = await fetch(`${API.ADMIT}/admit-cards/status/${auth.user.id}`, { headers: { Authorization: `Bearer ${auth.token}` } });
    const data = await res.json();
    setAdmitCard(data);
    notify('info', `Admit card status: ${data.status}`);
  }

  async function downloadPdf() {
    const res = await fetch(`${API.ADMIT}/admit-cards/download/${auth.user.id}`, { headers: { Authorization: `Bearer ${auth.token}` } });
    if (!res.ok) return notify('error', (await res.json()).error ?? 'Admit card is not ready yet.');
    window.open(URL.createObjectURL(await res.blob()), '_blank');
  }

  async function loadResult() {
    const res = await fetch(`${API.RESULT}/results/candidate/${auth.user.id}`, { headers: { Authorization: `Bearer ${auth.token}` } });
    const data = await safeJson<{ result?: { rank: number; rawScore: number; normalisedScore: number; isSelected: boolean; wrongCount: number }; error?: string }>(res);
    if (!res.ok || !data.result) {
      return notify('info', 'Result not published yet. Board Admin can approve and publish results from the Admin portal.');
    }
    setResultData({ result: data.result });
    notify('success', `Loaded Rank #${data.result.rank}`);
  }

  async function submitObjection() {
    if (!window.confirm(`Submit answer key objection for Question ${objQ} (Shift 1)?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`${API.OBJ}/objections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
        body: JSON.stringify({ shiftNumber: 1, questionNo: objQ, claimedOption: objOpt, rationale: objReason || 'Textbook reference', paymentId: 'demo-obj-pay' }),
      });
      const data = await res.json();
      if (!res.ok) return notify('error', data.error ?? 'Objection submission failed.');
      setObjection(data);
      notify('success', `Objection filed for Question ${objQ}`);
    } finally {
      setBusy(false);
    }
  }

  async function createTicket() {
    if (ticketSubject.trim().length < 4 || ticketMsg.trim().length < 4) {
      return notify('error', 'Please enter a subject and message (at least 4 characters each).');
    }
    setBusy(true);
    try {
      const res = await fetch(`${API.SUPPORT}/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
        body: JSON.stringify({ category: 'GENERAL', priority: 'MEDIUM', subject: ticketSubject.trim(), message: ticketMsg.trim() }),
      });
      const data = await res.json();
      if (!res.ok) return notify('error', data.error ?? 'Could not create ticket.');
      setTickets((prev) => [data, ...prev]);
      setTicketSubject('');
      setTicketMsg('');
      notify('success', 'Support ticket created.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <section className="ph-card" style={{ ...cardStyle, background: '#ffffff', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: '0 0 4px', fontSize: 20 }}>Welcome, {auth.user.fullName}</h2>
          <div style={{ fontSize: 13, color: '#475569' }}>{auth.user.email} · <StatusBadge label={auth.user.role} /></div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <StatusBadge label={`App: ${application?.status ?? 'Not Started'}`} tone={application?.status === 'SUBMITTED' ? 'green' : 'amber'} />
          <StatusBadge label={`Fee: ${payment?.status ?? 'Unpaid'}`} tone={payment?.status === 'SUCCESS' ? 'green' : 'amber'} />
          <StatusBadge label={`Card: ${admitCard?.status ?? 'Check Status'}`} tone={admitCard?.status === 'READY' ? 'green' : 'blue'} />
          {resultData && <StatusBadge label={`Rank #${resultData.result.rank}`} tone="green" />}
        </div>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 16 }}>
        <div className="ph-card" style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>1. Application &amp; Exam Preferences</h3>
          <div style={{ fontSize: 12, color: '#475569', marginBottom: 8 }}>Exam: <strong>Saptagiri Combined Recruitment 2026</strong></div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginBottom: 10 }}>
            <select value={pref1} onChange={(e) => setPref1(e.target.value)} style={inputStyle} aria-label="Preference 1">
              <option value="DIST-1">Pref 1: District 1</option>
              <option value="DIST-2">Pref 1: District 2</option>
              <option value="DIST-3">Pref 1: District 3</option>
            </select>
            <select value={pref2} onChange={(e) => setPref2(e.target.value)} style={inputStyle} aria-label="Preference 2">
              <option value="DIST-2">Pref 2: District 2</option>
              <option value="DIST-1">Pref 2: District 1</option>
              <option value="DIST-3">Pref 2: District 3</option>
            </select>
            <select value={pref3} onChange={(e) => setPref3(e.target.value)} style={inputStyle} aria-label="Preference 3">
              <option value="DIST-3">Pref 3: District 3</option>
              <option value="DIST-1">Pref 3: District 1</option>
              <option value="DIST-2">Pref 3: District 2</option>
            </select>
          </div>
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

        <div className="ph-card" style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>2. Exam Fee Payment</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="ph-btn" style={btnPrimary} disabled={busy} onClick={initiatePayment}>Initiate Exam Fee ({waiver ? '₹0 Waiver' : '₹500'})</button>
            {payment && payment.status !== 'SUCCESS' && (
              <>
                <button className="ph-btn" style={btnSecondary} disabled={busy} onClick={() => simulatePayment('SUCCESS')}>Simulator: Approve</button>
                <button className="ph-btn" style={btnSecondary} disabled={busy} onClick={() => simulatePayment('FAILED')}>Simulator: Reject</button>
              </>
            )}
          </div>
          {payment ? (
            <div style={{ marginTop: 12, padding: 10, background: '#f8fafc', borderRadius: 6, fontSize: 13 }}>
              <StatusBadge label={payment.status} tone={payment.status === 'SUCCESS' ? 'green' : 'amber'} />
              <div style={{ marginTop: 6 }}>Amount: <strong>₹{payment.amountPaise / 100}</strong> · Ref: <code>{payment.gatewayRef}</code></div>
            </div>
          ) : (
            <p style={{ fontSize: 12, color: '#64748b', marginTop: 10 }}>Submit your application first, then initiate the ₹500 exam fee.</p>
          )}
        </div>

        <div className="ph-card" style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>3. Admit Card & Result</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <button className="ph-btn" style={btnSecondary} onClick={checkAdmitCard}>Card Status</button>
            <button className="ph-btn" style={btnSecondary} onClick={downloadPdf}>Download PDF</button>
            <button className="ph-btn" style={btnPrimary} onClick={loadResult}>View My Result</button>
          </div>
          <div style={{ marginBottom: 12, padding: 10, background: '#f8fafc', borderRadius: 6, border: '1px solid #e2e8f0', fontSize: 12 }}>
            <label style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>
              Update Candidate Photo (Priority-10 Card Reissue){photoVersion ? ` · v${photoVersion}` : ''}
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              {photoPreview && <img src={photoPreview} alt="Candidate preview" width={48} height={48} style={{ borderRadius: 6, objectFit: 'cover', border: '1px solid #cbd5e1' }} />}
              <input type="file" accept="image/*" disabled={busy} onChange={uploadCandidatePhoto} style={{ fontSize: 12, maxWidth: '100%' }} />
            </div>
          </div>
          {admitCard && (
            <div style={{ border: '1.5px solid #0f2a5c', borderRadius: 10, overflow: 'hidden', marginBottom: 10, background: '#ffffff' }}>
              <div style={{ background: '#0f2a5c', color: '#ffffff', padding: '8px 12px', borderBottom: '3px solid #d97706', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700 }}>PARIKSHAHUB · OFFICIAL ID CARD</div>
                  <div style={{ fontSize: 10, color: '#cbd5e1' }}>Saptagiri State Recruitment Board</div>
                </div>
                <StatusBadge label={admitCard.status} tone={admitCard.status === 'READY' ? 'green' : 'amber'} />
              </div>
              <div style={{ padding: 10, display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', fontSize: 12 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{auth.user.fullName}</div>
                  <div style={{ color: '#475569', fontSize: 11 }}>{auth.user.email}</div>
                  {admitCard.centreId && <div style={{ marginTop: 4 }}>Centre: <strong>{admitCard.centreId}</strong> · Shift {admitCard.shiftNumber ?? 1} · v{admitCard.currentVersion}</div>}
                  {admitCard.qrToken && <div style={{ marginTop: 4 }}>QR: <code>{admitCard.qrToken}</code></div>}
                </div>
                {photoPreview ? (
                  <img src={photoPreview} alt="ID Photo" width={54} height={60} style={{ borderRadius: 6, objectFit: 'cover', border: '1px solid #cbd5e1' }} />
                ) : (
                  <div style={{ width: 54, height: 60, borderRadius: 6, border: '1px dashed #94a3b8', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#64748b', textAlign: 'center' }}>
                    PHOTO<br />v{photoVersion ?? 1}
                  </div>
                )}
              </div>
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

        <div className="ph-card" style={cardStyle}>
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

        <div className="ph-card" style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>5. Support Grievance</h3>
          <input value={ticketSubject} onChange={(e) => setTicketSubject(e.target.value)} placeholder="Subject (min 4 chars)" style={{ ...inputStyle, marginBottom: 8 }} />
          <textarea value={ticketMsg} onChange={(e) => setTicketMsg(e.target.value)} placeholder="Describe your issue (min 4 chars)" style={{ ...inputStyle, marginBottom: 8 }} />
          <button className="ph-btn" style={btnPrimary} disabled={busy} onClick={createTicket}>Create Ticket</button>
          {tickets.length === 0 ? (
            <p style={{ fontSize: 12, color: '#64748b', marginTop: 10 }}>No support tickets submitted in this session.</p>
          ) : (
            tickets.map((t) => (
              <div key={t.id} style={{ marginTop: 8, padding: 8, background: '#f8fafc', borderRadius: 6, fontSize: 12, display: 'flex', justifyContent: 'space-between' }}>
                <span>{t.subject}</span>
                <StatusBadge label={t.status} tone="blue" />
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function AdminControlCentre({ auth, notify }: { auth: AuthState; notify: (kind: ToastItem['kind'], text: string) => void }) {
  const [metrics, setMetrics] = useState<Record<string, unknown> | null>(null);
  const [configs, setConfigs] = useState<Array<{ key: string; value: unknown; currentVersion: number }>>([]);
  const [roster, setRoster] = useState<Array<{
    candidateId: string;
    fullName: string;
    email: string;
    phone: string;
    photoVersion: number;
    hasPhoto: boolean;
    applicationStatus: string;
    pref1DistrictId: string | null;
    paymentStatus: string;
    centreId: string | null;
    centreName: string | null;
    districtId: string | null;
    shiftNumber: number | null;
    seatNumber: number | null;
    admitCardStatus: string;
    admitCardVersion: number;
    resultRank: number | null;
    isSelected: boolean | null;
  }>>([]);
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

  async function loadRoster() {
    const res = await fetch(`${API.NOTIF}/ops/roster`, { headers: { Authorization: `Bearer ${auth.token}` } });
    if (res.ok) {
      const data = await res.json();
      setRoster(data.roster ?? []);
    }
  }

  useEffect(() => {
    void refreshDashboard();
    void loadConfigs();
    void loadRoster();
  }, []);

  async function runAllocationBatch() {
    const res = await fetch(`${API.NOTIF}/ops/run-allocation`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    const data = await safeJson<{ allocated?: number; message?: string; error?: string }>(res);
    if (!res.ok) return notify('error', data.error ?? 'Allocation run failed.');
    notify('success', data.message ?? `Deterministic allocation completed (${data.allocated ?? 0} seats).`);
    void refreshDashboard();
    void loadRoster();
  }

  async function drainAdmitCardQueue() {
    const res = await fetch(`${API.NOTIF}/ops/drain`, { method: 'POST' });
    if (!res.ok) return notify('error', 'Queue drain failed.');
    notify('success', 'Admit card & notification queues processed.');
    void refreshDashboard();
    void loadRoster();
  }

  async function approveCandidateAdmitCard(candidateId: string, fullName: string) {
    const res = await fetch(`${API.NOTIF}/ops/issue-admit-card`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
      body: JSON.stringify({ candidateId }),
    });
    const data = await safeJson<{ approved?: boolean; error?: string }>(res);
    if (!res.ok) return notify('error', data.error ?? 'Could not approve admit card.');
    notify('success', `Admit card approved & issued for ${fullName}.`);
    void refreshDashboard();
    void loadRoster();
  }

  async function approvePublishResults() {
    const res = await fetch(`${API.NOTIF}/ops/publish-results`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
    });
    const data = await safeJson<{ published?: boolean; revisionNumber?: number; totalPublished?: number; error?: string }>(res);
    if (!res.ok) return notify('error', data.error ?? 'Result publication failed.');
    notify('success', `Results Rev ${data.revisionNumber ?? 1} published (${data.totalPublished ?? 0} candidates).`);
    void refreshDashboard();
    void loadRoster();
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
    if (data.id) {
      setProposal(data);
      notify('info', `Proposal created for ${data.configKey}`);
    }
  }

  async function confirmAiProposal() {
    if (!proposal || !window.confirm(`Confirm AI proposal for ${proposal.configKey}?`)) return;
    const data = await (await fetch(`${API.AI}/ai/proposals/${proposal.id}/confirm`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth.token}` },
    })).json();
    if (data.proposal) {
      setProposal(data.proposal);
      notify('success', 'Proposal confirmed.');
    }
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="ph-card" style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Board Administration — Live Metrics</h3>
          <button className="ph-btn" style={btnPrimary} onClick={refreshDashboard}>Refresh Live Metrics</button>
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

      <div className="ph-card" style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <h3 style={{ margin: 0 }}>Board Approvals & Operations</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="ph-btn" style={btnSecondary} onClick={runAllocationBatch}>Run Centre Allocation</button>
            <button className="ph-btn" style={btnPrimary} onClick={drainAdmitCardQueue}>Approve &amp; Process Admit Cards</button>
            <button className="ph-btn" style={btnPrimary} onClick={approvePublishResults}>Approve &amp; Publish Results</button>
          </div>
        </div>
      </div>

      <div className="ph-card" style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>Candidate Roster, Exam Centres &amp; Individual Approvals</h3>
          <button className="ph-btn" style={btnSecondary} onClick={loadRoster}>Refresh Roster</button>
        </div>
        {roster.length === 0 ? <p style={{ color: '#64748b', fontSize: 13 }}>No candidates registered yet.</p> : (
          <div style={{ display: 'grid', gap: 10 }}>
            {roster.map((r) => (
              <div key={r.candidateId} style={{ padding: 12, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, fontSize: 13 }}>
                <div>
                  <strong>{r.fullName}</strong> · <span style={{ color: '#475569' }}>{r.email}</span> · {r.phone}
                  <div style={{ marginTop: 4, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <StatusBadge label={`App: ${r.applicationStatus}`} tone={r.applicationStatus === 'SUBMITTED' ? 'green' : 'amber'} />
                    <StatusBadge label={`Fee: ${r.paymentStatus}`} tone={r.paymentStatus === 'SUCCESS' || r.paymentStatus === 'WAIVED' ? 'green' : 'amber'} />
                    <StatusBadge label={`Photo v${r.photoVersion}`} tone={r.hasPhoto ? 'blue' : 'amber'} />
                    <StatusBadge label={`Card: ${r.admitCardStatus}${r.admitCardVersion ? ` v${r.admitCardVersion}` : ''}`} tone={r.admitCardStatus === 'READY' ? 'green' : 'amber'} />
                    {r.resultRank && <StatusBadge label={`Rank #${r.resultRank}`} tone={r.isSelected ? 'green' : 'blue'} />}
                  </div>
                  <div style={{ marginTop: 4, fontSize: 12, color: '#475569' }}>
                    {r.centreName ? `Exam Centre: ${r.centreName} (${r.centreId}, ${r.districtId}) · Shift ${r.shiftNumber} · Seat #${r.seatNumber}` : `Preferred District: ${r.pref1DistrictId ?? 'Not applied'}`}
                  </div>
                </div>
                <button
                  className="ph-btn"
                  style={btnPrimary}
                  disabled={r.applicationStatus === 'NOT_APPLIED'}
                  onClick={() => approveCandidateAdmitCard(r.candidateId, r.fullName)}
                >
                  Approve Admit Card
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
        <div className="ph-card" style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h3 style={{ margin: 0 }}>Central Configuration Engine</h3>
            <button className="ph-btn" style={btnSecondary} onClick={loadConfigs}>Load Configs</button>
          </div>
          {configs.map((c) => (
            <div key={c.key} style={{ padding: '8px 0', borderBottom: '1px solid #f1f5f9', fontSize: 13, display: 'flex', justifyContent: 'space-between' }}>
              <span><strong>{c.key}</strong></span>
              <span><code>{JSON.stringify(c.value)}</code> <StatusBadge label={`v${c.currentVersion}`} /></span>
            </div>
          ))}
        </div>

        <div className="ph-card" style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>AI Admin Copilot <StatusBadge label="Mock AI Provider" tone="amber" /></h3>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input value={aiQuestion} onChange={(e) => setAiQuestion(e.target.value)} style={inputStyle} />
            <button className="ph-btn" style={btnPrimary} onClick={askAi}>Ask</button>
          </div>
          {aiAnswer && <div style={{ padding: 10, background: '#f8fafc', borderRadius: 6, fontSize: 13, marginBottom: 10 }}>{aiAnswer}</div>}
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} style={inputStyle} />
            <button className="ph-btn" style={btnSecondary} onClick={proposeConfigWithAi}>Propose</button>
          </div>
          {proposal && (
            <div style={{ padding: 10, background: '#fef3c7', borderRadius: 6, fontSize: 13 }}>
              <div><strong>{proposal.configKey}</strong> → <code>{JSON.stringify(proposal.proposedValue)}</code></div>
              <div style={{ fontSize: 12, margin: '4px 0 8px' }}>{proposal.impactSummary}</div>
              {proposal.status === 'PENDING_CONFIRMATION' ? (
                <button className="ph-btn" style={btnPrimary} onClick={confirmAiProposal}>Human Confirm Proposal</button>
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
    <div className="ph-card" style={cardStyle}>
      <h3 style={{ marginTop: 0 }}>Examination Centre Portal</h3>
      <button className="ph-btn" style={btnPrimary} onClick={loadCentres}>Load Assigned Centres</button>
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
    <div className="ph-card" style={cardStyle}>
      <h3 style={{ marginTop: 0 }}>Evaluator Portal — Manual Sheet Review</h3>
      <button className="ph-btn" style={btnPrimary} onClick={loadQueue}>Load Manual Review Queue</button>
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
    <div className="ph-card" style={cardStyle}>
      <h3 style={{ marginTop: 0 }}>Support Operations Portal</h3>
      <button className="ph-btn" style={btnPrimary} onClick={loadTickets}>Load Support Tickets</button>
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
    <div className="ph-card" style={cardStyle}>
      <h3 style={{ marginTop: 0 }}>Department Portal</h3>
      <button className="ph-btn" style={btnPrimary} onClick={loadDeliveries}>Load Department Deliveries</button>
      {deliveries.length === 0 ? <p style={{ color: '#64748b', fontSize: 13 }}>No department deliveries recorded yet.</p> : (
        deliveries.map((d) => <div key={d.id} style={{ padding: 8, borderBottom: '1px solid #e2e8f0', fontSize: 13 }}>{d.departmentCode} · Rev {d.revisionNumber} · <StatusBadge label={d.status} tone="green" /></div>)
      )}
    </div>
  );
}

function FinancePortal({ auth }: { auth: AuthState }) {
  const [data, setData] = useState<{
    payments: Array<{ id: string; candidateId: string; purpose: string; amountPaise: number; gatewayRef: string; status: string }>;
    refunds: Array<{ id: string; objectionId: string; amountPaise: number; status: string }>;
    transactions?: Array<{ id: string; paymentId: string; type: string; amountPaise: number; status: string; gatewayRef: string; createdAt: string }>;
  } | null>(null);

  async function loadPayments() {
    const res = await fetch(`${API.PAY}/payments`, { headers: { Authorization: `Bearer ${auth.token}` } });
    if (res.ok) setData(await res.json());
  }

  useEffect(() => {
    void loadPayments();
  }, []);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="ph-card" style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <h3 style={{ margin: 0 }}>Finance &amp; Audit Portal</h3>
          <button className="ph-btn" style={btnPrimary} onClick={loadPayments}>Refresh Ledger</button>
        </div>
        {data && (
          <div style={{ marginTop: 12, display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 13 }}>
            <StatusBadge label={`Payments: ${data.payments.length}`} tone="blue" />
            <StatusBadge label={`Transactions: ${data.transactions?.length ?? 0}`} tone="green" />
            <StatusBadge label={`Refunds: ${data.refunds.length}`} tone="amber" />
          </div>
        )}
      </div>

      {data && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
          <div className="ph-card" style={cardStyle}>
            <h4 style={{ marginTop: 0 }}>Payment Orders</h4>
            {data.payments.length === 0 ? <p style={{ color: '#64748b', fontSize: 13 }}>No payments recorded.</p> : (
              data.payments.map((p) => (
                <div key={p.id} style={{ padding: '8px 0', borderBottom: '1px solid #e2e8f0', fontSize: 13, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <strong>{p.purpose}</strong> · ₹{p.amountPaise / 100}
                    <div style={{ fontSize: 11, color: '#64748b' }}>Ref: <code>{p.gatewayRef}</code> · {p.candidateId}</div>
                  </div>
                  <StatusBadge label={p.status} tone={p.status === 'SUCCESS' ? 'green' : 'amber'} />
                </div>
              ))
            )}
          </div>

          <div className="ph-card" style={cardStyle}>
            <h4 style={{ marginTop: 0 }}>Transaction &amp; Retry Ledger</h4>
            {!data.transactions?.length ? <p style={{ color: '#64748b', fontSize: 13 }}>No transactions logged.</p> : (
              data.transactions.map((t) => (
                <div key={t.id} style={{ padding: '8px 0', borderBottom: '1px solid #e2e8f0', fontSize: 13, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <strong>{t.type}</strong> · ₹{t.amountPaise / 100}
                    <div style={{ fontSize: 11, color: '#64748b' }}><code>{t.gatewayRef}</code> · {new Date(t.createdAt).toLocaleString()}</div>
                  </div>
                  <StatusBadge label={t.status} tone={t.status === 'SUCCESS' || t.status === 'COMPLETED' ? 'green' : 'amber'} />
                </div>
              ))
            )}
          </div>

          <div className="ph-card" style={cardStyle}>
            <h4 style={{ marginTop: 0 }}>Objection Refunds</h4>
            {data.refunds.length === 0 ? <p style={{ color: '#64748b', fontSize: 13 }}>No refunds issued.</p> : (
              data.refunds.map((r) => (
                <div key={r.id} style={{ padding: '8px 0', borderBottom: '1px solid #e2e8f0', fontSize: 13, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <strong>₹{r.amountPaise / 100}</strong>
                    <div style={{ fontSize: 11, color: '#64748b' }}>Objection: <code>{r.objectionId}</code></div>
                  </div>
                  <StatusBadge label={r.status} tone="green" />
                </div>
              ))
            )}
          </div>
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
    <div className="ph-card" style={cardStyle}>
      <h3 style={{ marginTop: 0 }}>Governance & Approval Portal</h3>
      <button className="ph-btn" style={btnPrimary} onClick={loadAudit}>Load Governance Audit Trail</button>
      {logs.length === 0 ? <p style={{ color: '#64748b', fontSize: 13 }}>No audit events recorded yet.</p> : (
        logs.map((l) => <div key={l.id} style={{ padding: 8, borderBottom: '1px solid #e2e8f0', fontSize: 12 }}><StatusBadge label={l.action} tone="blue" /> · {l.actorRole} · {l.resourceType}</div>)
      )}
    </div>
  );
}
