import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import api from '../api';
import AuthScenery from '../components/AuthScenery';
import { ASSETS } from '../data/productThumbs';

export default function EmailVerificationPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const email = location.state?.email || '';
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setSubmitting(true);
    try {
      await api.post('/auth/verify-email', { email, code });
      navigate('/login', { state: { verified: true } });
    } catch (err) {
      setError(err.response?.data?.message || 'Could not verify the code. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    setError('');
    setMessage('');
    setResending(true);
    try {
      const { data } = await api.post('/auth/resend-verification', { email });
      setMessage(data.message || 'If the account needs verification, a new code has been sent.');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not resend the code. Please try again.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="auth-register-page">
      <div className="auth-register-visual auth-meadow-bg" style={{ backgroundImage: `url(${ASSETS.background})` }}>
        <AuthScenery />
      </div>
      <main className="auth-register-form-panel">
        <div className="register-card mockup-register-card">
          <h1>VERIFY EMAIL</h1>
          {email ? (
            <>
              <p className="verification-instructions">
                Enter the six-digit code sent to <strong>{email}</strong>. It expires in 10 minutes.
              </p>
              <form onSubmit={handleSubmit} className="register-form mockup-form">
                <label>
                  verification code
                  <input
                    type="text"
                    name="code"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                  />
                </label>
                {error && <p className="form-error">{error}</p>}
                {message && <p className="form-success">{message}</p>}
                <button type="submit" className="btn-moss register-btn" disabled={submitting || code.length !== 6}>
                  {submitting ? 'VERIFYING…' : 'VERIFY EMAIL'}
                </button>
              </form>
              <button type="button" className="link-btn resend-code-btn" onClick={handleResend} disabled={resending}>
                {resending ? 'sending…' : 'resend code'}
              </button>
            </>
          ) : (
            <>
              <p className="verification-instructions">Start by registering so we know which email address to verify.</p>
              <Link to="/register" className="btn-moss verification-register-link">Go to registration</Link>
            </>
          )}
        </div>
        <Link to="/login" className="register-back-link">← log in</Link>
      </main>
    </div>
  );
}
