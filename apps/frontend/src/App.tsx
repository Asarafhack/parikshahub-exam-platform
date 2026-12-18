import { useState, useEffect } from 'react';
import { Routes, Route, Link } from 'react-router-dom';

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

const cardStyle: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid #cbd5e1',
  borderRadius: 8,
  padding: 16,
  boxShadow: '0 1px 2px rgba(15, 23, 42, 0.05)',
};

const btnPrimary: React.CSSProperties = {
  background: '#1e3a8a',
  color: '#ffffff',
  border: 'none',
  borderRadius: 6,
  padding: '8px 14px',
  cursor: 'pointer',
  fontWeight: 600,
};

const btnSecondary: React.CSSProperties = {
  background: '#f1f5f9',
  color: '#0f172a',
  border: '1px solid #cbd5e1',
  borderRadius: 6,
  padding: '7px 12px',
  cursor: 'pointer',
};

const inputStyle: React.CSSProperties = {
  padding: 8,
  borderRadius: 6,
  border: '1px solid #cbd5e1',
  width: '100%',
  boxSizing: 'border-box',
};

export default function App() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('candidate@parikshahub.gov.in');
  const [password, setPassword] = useState('Demo@1234');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('9876543210');
  const [dob, setDob] = useState('1998-05-15');
  const [output, setOutput] = useState<string>('');
  const [error, setError] = useState<string>('');

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const endpoint = mode === 'login' ? `${API.APP}/auth/login` : `${API.APP}/auth/register`;
      const payload = mode === 'login' ? { email, password } : { email, password, fullName, phone, dob };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok) {
        setAuth({ token: data.accessToken, user: data.user });
        setOutput(`Authenticated as ${data.user.fullName} [${data.user.role}]`);
      } else {
        setError(data.error ?? 'Authentication failed');
      }
    } catch {
      setError('Cannot reach Application Service on :4001. Run `npm run dev:all` first.');
    }
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', color: '#0f172a' }}>
      <header style={{ background: '#0f172a', color: '#ffffff', padding: '14px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <strong style={{ fontSize: 20, letterSpacing: 0.3 }}>ParikshaHub</strong>
          <div style={{ fontSize: 12, color: '#94a3b8' }}>Saptagiri State Recruitment Board — Distributed Examination Platform</div>
        </div>
        <nav style={{ display: 'flex', gap: 18, fontSize: 14 }}>
          <Link to="/" style={{ color: '#e2e8f0', textDecoration: 'none' }}>Public Portal</Link>
          <Link to="/candidate" style={{ color: '#e2e8f0', textDecoration: 'none' }}>Candidate Portal</Link>
          <Link to="/admin" style={{ color: '#93c5fd', textDecoration: 'none', fontWeight: 600 }}>Admin & AI Control Centre</Link>
        </nav>
      </header>

      <main style={{ maxWidth: 1200, margin: '0 auto', padding: 24 }}>
        <section style={{ ...cardStyle, marginBottom: 20 }}>
          {!auth ? (
            <form onSubmit={handleAuth} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              {mode === 'register' && (
                <>
                  <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full Name" style={{ padding: 8, borderRadius: 6, border: '1px solid #cbd5e1' }} required />
                  <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone" style={{ padding: 8, borderRadius: 6, border: '1px solid #cbd5e1', width: 130 }} required />
                  <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} style={{ padding: 8, borderRadius: 6, border: '1px solid #cbd5e1' }} required />
                </>
              )}
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" style={{ padding: 8, borderRadius: 6, border: '1px solid #cbd5e1', minWidth: 220 }} required />
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" style={{ padding: 8, borderRadius: 6, border: '1px solid #cbd5e1' }} required />
              <button type="submit" style={btnPrimary}>{mode === 'login' ? 'Sign In' : 'Register'}</button>
              <button type="button" style={btnSecondary} onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
                {mode === 'login' ? 'New Candidate? Register' : 'Back to Login'}
              </button>
              <button type="button" style={btnSecondary} onClick={() => { setMode('login'); setEmail('candidate@parikshahub.gov.in'); setPassword('Demo@1234'); }}>Demo Candidate</button>
              <button type="button" style={btnSecondary} onClick={() => { setMode('login'); setEmail('admin@parikshahub.gov.in'); setPassword('Demo@1234'); }}>Demo Admin</button>
            </form>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <span>Authenticated: <strong>{auth.user.fullName}</strong> ({auth.user.role})</span>
              <button onClick={() => setAuth(null)} style={btnSecondary}>Sign Out</button>
            </div>
          )}
          {error && <div style={{ marginTop: 10, color: '#b91c1c', fontSize: 13 }}>{error}</div>}
          {output && <pre style={{ marginTop: 10, background: '#f1f5f9', padding: 10, borderRadius: 6, fontSize: 12, overflowX: 'auto', maxHeight: 220 }}>{output}</pre>}
        </section>

        <Routes>
          <Route path="/" element={<PublicPortal setOutput={setOutput} />} />
          <Route path="/candidate" element={<CandidatePortal auth={auth} setOutput={setOutput} />} />
          <Route path="/admin" element={<AdminControlCentre auth={auth} setOutput={setOutput} />} />
        </Routes>
      </main>
    </div>
  );
}

function PublicPortal({ setOutput }: { setOutput: (s: string) => void }) {
  const [recruitments, setRecruitments] = useState<Array<{ id: string; code: string; title: string; vacancies: number }>>([]);
  const [kb, setKb] = useState<Array<{ id: string; title: string; body: string }>>([]);
  const [qrToken, setQrToken] = useState('');

  useEffect(() => {
    fetch(`${API.RECRUIT}/recruitments/public`).then((r) => r.json()).then((d) => setRecruitments(d.recruitments ?? [])).catch(() => {});
    fetch(`${API.SUPPORT}/support/kb`).then((r) => r.json()).then((d) => setKb(d.articles ?? [])).catch(() => {});
  }, []);

  async function verifyQr() {
    const res = await fetch(`${API.ADMIT}/admit-cards/verify/${encodeURIComponent(qrToken)}`);
    setOutput(JSON.stringify(await res.json(), null, 2));
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
      <div style={cardStyle}>
        <h3 style={{ marginTop: 0 }}>Published Recruitment Notifications</h3>
        {recruitments.length === 0 ? <p style={{ color: '#64748b' }}>No active recruitments loaded.</p> : (
          <ul style={{ paddingLeft: 18 }}>{recruitments.map((r) => <li key={r.id}><strong>{r.code}</strong>: {r.title} ({r.vacancies} posts)</li>)}</ul>
        )}
      </div>
      <div style={cardStyle}>
        <h3 style={{ marginTop: 0 }}>Public Admit Card QR Verification</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <input value={qrToken} onChange={(e) => setQrToken(e.target.value)} placeholder="Enter QR Token" style={inputStyle} />
          <button onClick={verifyQr} style={btnPrimary}>Verify</button>
        </div>
      </div>
      <div style={cardStyle}>
        <h3 style={{ marginTop: 0 }}>Candidate Helpdesk Knowledge Base</h3>
        {kb.map((a) => (
          <div key={a.id} style={{ marginBottom: 8 }}>
            <strong style={{ fontSize: 13 }}>{a.title}</strong>
            <div style={{ fontSize: 12, color: '#475569' }}>{a.body}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function CandidatePortal({ auth, setOutput }: { auth: AuthState | null; setOutput: (s: string) => void }) {
  const [appId, setAppId] = useState('');
  const [gatewayRef, setGatewayRef] = useState('');
  const [groundFloor, setGroundFloor] = useState(false);
  const [scribe, setScribe] = useState(false);
  const [waiver, setWaiver] = useState(false);
  const [objQ, setObjQ] = useState(1);
  const [objOpt, setObjOpt] = useState('B');
  const [objReason, setObjReason] = useState('');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMsg, setTicketMsg] = useState('');

  async function callApi(url: string, options?: RequestInit) {
    if (!auth) {
      setOutput('Please sign in first.');
      return null;
    }
    const res = await fetch(url, {
      ...options,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}`, ...(options?.headers ?? {}) },
    });
    const data = await res.json();
    setOutput(JSON.stringify(data, null, 2));
    return data;
  }

  async function submitApplication() {
    const data = await callApi(`${API.APP}/applications`, {
      method: 'POST',
      body: JSON.stringify({
        pref1DistrictId: 'DIST-1',
        pref2DistrictId: 'DIST-2',
        pref3DistrictId: 'DIST-3',
        requiresGroundFloor: groundFloor,
        requiresScribe: scribe,
        feeWaiverEligible: waiver,
      }),
    });
    if (data?.id) setAppId(data.id);
  }

  async function initiatePayment() {
    if (!appId) return setOutput('Submit an application first (or enter Application ID).');
    const data = await callApi(`${API.PAY}/payments/initiate`, {
      method: 'POST',
      body: JSON.stringify({ applicationId: appId, purpose: 'EXAM_FEE', idempotencyKey: `ui-${appId}` }),
    });
    if (data?.payment?.gatewayRef) setGatewayRef(data.payment.gatewayRef);
  }

  async function simulatePaymentSuccess() {
    if (!gatewayRef) return setOutput('Initiate payment first.');
    const res = await fetch(`${API.PAY}/payments/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventKey: `ui-cb-${gatewayRef}`, gatewayRef, status: 'SUCCESS' }),
    });
    setOutput(JSON.stringify(await res.json(), null, 2));
  }

  async function downloadPdf() {
    if (!auth) return setOutput('Please sign in first.');
    const res = await fetch(`${API.ADMIT}/admit-cards/download/${auth.user.id}`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    if (!res.ok) {
      setOutput(JSON.stringify(await res.json(), null, 2));
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
    setOutput('Admit Card PDF opened in new tab.');
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
      <div style={cardStyle}>
        <h3 style={{ marginTop: 0 }}>1. Application & Accessibility</h3>
        <label style={{ display: 'block', fontSize: 13 }}><input type="checkbox" checked={groundFloor} onChange={(e) => setGroundFloor(e.target.checked)} /> Require Ground-Floor Seat</label>
        <label style={{ display: 'block', fontSize: 13 }}><input type="checkbox" checked={scribe} onChange={(e) => setScribe(e.target.checked)} /> Require Scribe</label>
        <label style={{ display: 'block', fontSize: 13, marginBottom: 10 }}><input type="checkbox" checked={waiver} onChange={(e) => setWaiver(e.target.checked)} /> Fee Waiver Eligible</label>
        <button style={btnPrimary} onClick={submitApplication}>Submit Application</button>
      </div>

      <div style={cardStyle}>
        <h3 style={{ marginTop: 0 }}>2. Exam Fee Payment</h3>
        <input value={appId} onChange={(e) => setAppId(e.target.value)} placeholder="Application ID" style={{ ...inputStyle, marginBottom: 8 }} />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button style={btnPrimary} onClick={initiatePayment}>Initiate Fee</button>
          {gatewayRef && <button style={btnSecondary} onClick={simulatePaymentSuccess}>Simulate Gateway Success</button>}
        </div>
      </div>

      <div style={cardStyle}>
        <h3 style={{ marginTop: 0 }}>3. Admit Card & Result</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button style={btnSecondary} onClick={() => auth && callApi(`${API.ADMIT}/admit-cards/status/${auth.user.id}`)}>Card Status</button>
          <button style={btnSecondary} onClick={downloadPdf}>Download PDF</button>
          <button style={btnPrimary} onClick={() => auth && callApi(`${API.RESULT}/results/candidate/${auth.user.id}`)}>My Result & Revisions</button>
        </div>
      </div>

      <div style={cardStyle}>
        <h3 style={{ marginTop: 0 }}>4. File Answer Key Objection</h3>
        <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          <input type="number" min={1} max={150} value={objQ} onChange={(e) => setObjQ(Number(e.target.value))} placeholder="Q#" style={inputStyle} />
          <input value={objOpt} onChange={(e) => setObjOpt(e.target.value)} placeholder="Claimed Option" style={inputStyle} />
        </div>
        <input value={objReason} onChange={(e) => setObjReason(e.target.value)} placeholder="Rationale" style={{ ...inputStyle, marginBottom: 8 }} />
        <button style={btnPrimary} onClick={() => callApi(`${API.OBJ}/objections`, {
          method: 'POST',
          body: JSON.stringify({ shiftNumber: 1, questionNo: objQ, claimedOption: objOpt, rationale: objReason || 'Textbook reference', paymentId: 'demo-obj-pay' }),
        })}>Submit Objection</button>
      </div>

      <div style={cardStyle}>
        <h3 style={{ marginTop: 0 }}>5. Support Grievance</h3>
        <input value={ticketSubject} onChange={(e) => setTicketSubject(e.target.value)} placeholder="Subject" style={{ ...inputStyle, marginBottom: 8 }} />
        <textarea value={ticketMsg} onChange={(e) => setTicketMsg(e.target.value)} placeholder="Describe your issue" style={{ ...inputStyle, marginBottom: 8 }} />
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={btnPrimary} onClick={() => callApi(`${API.SUPPORT}/support/tickets`, {
            method: 'POST',
            body: JSON.stringify({ category: 'GENERAL', priority: 'MEDIUM', subject: ticketSubject, message: ticketMsg }),
          })}>Create Ticket</button>
          <button style={btnSecondary} onClick={() => callApi(`${API.SUPPORT}/support/tickets`)}>My Tickets</button>
        </div>
      </div>
    </div>
  );
}

function AdminControlCentre({ auth, setOutput }: { auth: AuthState | null; setOutput: (s: string) => void }) {
  const [metrics, setMetrics] = useState<Record<string, unknown> | null>(null);
  const [configs, setConfigs] = useState<Array<{ key: string; value: unknown; currentVersion: number; requiresTwoPersonApproval: boolean }>>([]);
  const [aiQuestion, setAiQuestion] = useState('How many applications are waiting for payment confirmation?');
  const [aiPrompt, setAiPrompt] = useState('Change the application fee to 600');
  const [proposalId, setProposalId] = useState('');
  const [roleName, setRoleName] = useState('');

  async function refreshDashboard() {
    const res = await fetch(`${API.NOTIF}/ops/dashboard`);
    setMetrics(await res.json());
  }

  async function loadConfigs() {
    if (!auth) return setOutput('Please sign in as Admin.');
    const res = await fetch(`${API.CONFIG}/config`, { headers: { Authorization: `Bearer ${auth.token}` } });
    const data = await res.json();
    setConfigs(data.configs ?? []);
  }

  async function rollbackConfig(key: string) {
    if (!auth) return;
    const res = await fetch(`${API.CONFIG}/config/${key}/rollback/1`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    setOutput(JSON.stringify(await res.json(), null, 2));
    void loadConfigs();
  }

  async function createCustomRole() {
    if (!auth || !roleName) return;
    const res = await fetch(`${API.CONFIG}/rbac/roles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
      body: JSON.stringify({ name: roleName.toUpperCase(), permissions: ['audit:read', 'support:read'] }),
    });
    setOutput(JSON.stringify(await res.json(), null, 2));
  }

  async function askAi() {
    if (!auth) return setOutput('Please sign in as Admin.');
    const res = await fetch(`${API.AI}/ai/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
      body: JSON.stringify({ question: aiQuestion }),
    });
    setOutput(JSON.stringify(await res.json(), null, 2));
  }

  async function proposeConfigWithAi() {
    if (!auth) return setOutput('Please sign in as Admin.');
    const res = await fetch(`${API.AI}/ai/propose-config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
      body: JSON.stringify({ prompt: aiPrompt }),
    });
    const data = await res.json();
    if (data.id) setProposalId(data.id);
    setOutput(JSON.stringify(data, null, 2));
  }

  async function confirmAiProposal() {
    if (!auth || !proposalId) return;
    const res = await fetch(`${API.AI}/ai/proposals/${proposalId}/confirm`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    setOutput(JSON.stringify(await res.json(), null, 2));
  }

  async function viewAuditLogs() {
    if (!auth) return setOutput('Please sign in as Admin.');
    const res = await fetch(`${API.CONFIG}/audit-logs`, { headers: { Authorization: `Bearer ${auth.token}` } });
    setOutput(JSON.stringify(await res.json(), null, 2));
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <h3 style={{ margin: 0 }}>Global Operations Dashboard (Live Metrics)</h3>
          <div style={{ display: 'flex', gap: 8 }}>
            <button style={btnPrimary} onClick={refreshDashboard}>Refresh Live Metrics</button>
            <button style={btnSecondary} onClick={viewAuditLogs}>View Audit Logs</button>
          </div>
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
            <div key={c.key} style={{ padding: '6px 0', borderBottom: '1px solid #f1f5f9', fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span><strong>{c.key}</strong> = <code>{JSON.stringify(c.value)}</code> <small>(v{c.currentVersion})</small></span>
              <button style={btnSecondary} onClick={() => rollbackConfig(c.key)}>Rollback v1</button>
            </div>
          ))}
        </div>

        <div style={cardStyle}>
          <h3 style={{ marginTop: 0 }}>RBAC Custom Role Creator</h3>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <input value={roleName} onChange={(e) => setRoleName(e.target.value)} placeholder="ROLE_NAME (e.g. REGIONAL_AUDITOR)" style={inputStyle} />
            <button style={btnPrimary} onClick={createCustomRole}>Create Role</button>
          </div>

          <h3 style={{ marginTop: 12 }}>AI Admin Copilot <small style={{ color: '#64748b', fontWeight: 400 }}>(Mock AI Provider)</small></h3>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input value={aiQuestion} onChange={(e) => setAiQuestion(e.target.value)} style={inputStyle} />
            <button style={btnPrimary} onClick={askAi}>Ask</button>
          </div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} style={inputStyle} />
            <button style={btnSecondary} onClick={proposeConfigWithAi}>Propose</button>
          </div>
          {proposalId && (
            <button style={btnPrimary} onClick={confirmAiProposal}>Human Confirm Proposal ({proposalId.slice(0, 8)})</button>
          )}
        </div>
      </div>
    </div>
  );
}
