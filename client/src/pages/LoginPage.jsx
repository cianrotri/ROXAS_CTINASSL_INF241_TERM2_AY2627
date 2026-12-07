import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import { useAuth } from '../context/AuthContext';
import AuthScenery from '../components/AuthScenery';
import { ASSETS } from '../data/productThumbs';
import { homePathForRole } from '../utils/roleHome';

export default function LoginPage() {
  const { login, loginWithGoogle } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice] = useState(location.state?.verified ? 'Email verified. You can log in now.' : '');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const user = await login(email, password);
      navigate(homePathForRole(user.role));
    } catch (err) {
      if (err.response?.data?.code === 'EMAIL_NOT_VERIFIED') {
        navigate('/verify-email', { state: { email: email.trim() } });
        return;
      }
      setError(
        err.response?.data?.message ||
          (err.request
            ? 'Cannot reach the server. In a terminal, run: cd server && npm run dev'
            : 'Login failed')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSuccess = async (response) => {
    setError('');
    try {
      const user = await loginWithGoogle(response.credential);
      navigate(homePathForRole(user.role));
    } catch (err) {
      setError(err.response?.data?.message || 'Google sign-in failed');
    }
  };

  return (
    <div className="auth-login-page auth-meadow-bg" style={{ backgroundImage: `url(${ASSETS.background})` }}>
      <div className="auth-login-visual">
        <AuthScenery />
      </div>
      <div className="auth-login-form-slot">
        <div className="login-card mockup-login-card">
          <h1>LOG IN</h1>
          {notice && <p className="form-success">{notice}</p>}
          <form onSubmit={handleSubmit} className="stack-form mockup-form">
            <label>
              email
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
            </label>
            <label>
              password
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </label>
            {error && <p className="form-error">{error}</p>}
            <button type="submit" className="btn-moss wide" disabled={submitting}>
              ENTER
            </button>
          </form>
          {import.meta.env.VITE_GOOGLE_CLIENT_ID && (
            <div className="google-login-option">
              <span>or</span>
              <GoogleLogin
                onSuccess={handleGoogleSuccess}
                onError={() => setError('Google sign-in failed. Please try again.')}
                text="signin_with"
                shape="pill"
                width="320"
              />
            </div>
          )}
          <div className="login-links">
            <Link to="/register">register</Link>
            <button
              type="button"
              className="link-btn"
              onClick={() => alert('Please contact admin@chiikawa.shop to reset your password.')}
            >
              forgot password
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
