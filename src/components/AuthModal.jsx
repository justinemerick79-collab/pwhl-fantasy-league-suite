import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/FeedbackContext';
import { Sheet } from './ui/Sheet';
import { Button } from './ui/Button';
import { TextField } from './ui/Form';
import { InlineError } from './ui/States';
import { authErrorMessage } from '../services/authErrors';

// Official 4-colour Google "G" mark.
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="w-5 h-5" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

const textButton = 'min-h-[44px] px-2 text-sm font-medium text-[var(--brand-primary-hover)] hover:underline cursor-pointer disabled:opacity-50';

export default function AuthModal({ isOpen, onClose, initialMode = 'login' }) {
  const [isLogin, setIsLogin] = useState(initialMode !== 'signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const { login, signup, loginWithGoogle, resetPassword } = useAuth();
  const toast = useToast();

  // Clear typed credentials and errors whenever the sheet closes.
  function handleClose() {
    setEmail('');
    setPassword('');
    setError('');
    setIsLogin(initialMode !== 'signup');
    onClose();
  }

  function showError(err) {
    console.error('Auth error:', err);
    setError(authErrorMessage(err) || '');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (isLogin) {
        await login(email, password);
      } else {
        await signup(email, password);
      }
      setLoading(false);
      handleClose();
      return;
    } catch (err) {
      showError(err);
    }
    setLoading(false);
  }

  async function handleGoogleSignIn() {
    setError('');
    setLoading(true);
    try {
      await loginWithGoogle();
      setLoading(false);
      handleClose();
      return;
    } catch (err) {
      showError(err);
    }
    setLoading(false);
  }

  async function handleForgotPassword() {
    const address = email.trim();
    if (!address) {
      setError('Enter your email first.');
      return;
    }
    setError('');
    setResetting(true);
    try {
      await resetPassword(address);
      toast('Reset email sent');
    } catch (err) {
      // Never reveal whether an account exists for this email.
      if (err?.code === 'auth/user-not-found') {
        toast('Reset email sent');
      } else {
        showError(err);
      }
    }
    setResetting(false);
  }

  function switchMode() {
    setError('');
    setIsLogin(v => !v);
  }

  const busy = loading || resetting;

  return (
    <Sheet open={isOpen} onClose={handleClose} ariaLabel={isLogin ? 'Sign in' : 'Create account'}>
      <div className="flex flex-col items-center gap-3 mb-5">
        <img src="/brand/jailbreak-logo-360.webp" alt="Jailbreak Fantasy Hockey" width="83" height="56" className="h-14 w-auto mx-auto" />
        <h2 className="text-xl font-bold text-[var(--text-primary)]">{isLogin ? 'Sign in' : 'Create account'}</h2>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => { setEmail(e.target.value); setError(''); }}
          required
        />
        <TextField
          label="Password"
          type="password"
          autoComplete={isLogin ? 'current-password' : 'new-password'}
          hint={isLogin ? undefined : '6 or more characters'}
          value={password}
          onChange={(e) => { setPassword(e.target.value); setError(''); }}
          required
        />

        {isLogin && (
          <div className="-mt-2 flex justify-end">
            <button type="button" onClick={handleForgotPassword} disabled={busy} className={`${textButton} -mr-2`}>
              Forgot password?
            </button>
          </div>
        )}

        <InlineError>{error}</InlineError>

        <Button type="submit" variant="primary" size="lg" fullWidth loading={loading} disabled={resetting}>
          {isLogin ? 'Sign in' : 'Create account'}
        </Button>
      </form>

      <div className="my-4 flex items-center gap-3" aria-hidden="true">
        <div className="flex-1 h-px bg-slate-200" />
        <span className="text-xs text-[var(--text-secondary)]">or</span>
        <div className="flex-1 h-px bg-slate-200" />
      </div>

      {/* Provider stack. Add "Continue with Apple" here later, same size and rank as Google (Apple 4.8).
          signInWithPopup fails in iOS web views: the native build needs a redirect / native flow. */}
      <div className="flex flex-col gap-2">
        <Button variant="secondary" size="lg" fullWidth onClick={handleGoogleSignIn} disabled={busy}>
          <GoogleMark />
          Continue with Google
        </Button>
      </div>

      <div className="mt-3 flex items-center justify-center text-sm text-[var(--text-secondary)]">
        <span>{isLogin ? 'New here?' : 'Have an account?'}</span>
        <button type="button" onClick={switchMode} className={textButton}>
          {isLogin ? 'Create account' : 'Sign in'}
        </button>
      </div>
    </Sheet>
  );
}
