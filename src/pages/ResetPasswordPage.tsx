import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { logOwnAction } from '@/data/supabaseStorage';
import { useAuth } from '@/hooks/useAuth';
import { PASSWORD_RULES, validateNewPassword } from '@/hooks/useAuthForm';

type ResetStep = 'awaiting' | 'verifying' | 'form' | 'success' | 'invalid';

const MISSING_LINK_MESSAGE = 'This reset link is missing or incomplete.';

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { verifyRecoveryToken, completePasswordReset } = useAuth();
  const tokenHash = searchParams.get('type') === 'recovery' ? searchParams.get('token_hash') : null;

  const [step, setStep] = useState<ResetStep>(tokenHash ? 'awaiting' : 'invalid');
  const [invalidReason, setInvalidReason] = useState(MISSING_LINK_MESSAGE);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const passwordStrength = PASSWORD_RULES.filter((rule) => rule.test(password)).length;

  // The link is only used on this click, so an email scanner opening it can't spend it.
  const handleContinue = async () => {
    if (!tokenHash) return;
    setStep('verifying');
    const { error: verifyError } = await verifyRecoveryToken(tokenHash);
    if (verifyError) {
      setInvalidReason(verifyError);
      setStep('invalid');
      return;
    }
    navigate('/reset-password', { replace: true });
    setStep('form');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const validationError = validateNewPassword(password, confirmPassword);
    setError(validationError);
    if (validationError) return;

    setSubmitting(true);
    const { error: resetError } = await completePasswordReset(password);
    setSubmitting(false);
    if (resetError) {
      setError(resetError);
      return;
    }
    await logOwnAction('password_reset_completed');
    setStep('success');
  };

  return (
    <main className="reset-password-page">
      <div className="auth-modal__card">
        <p className="auth-modal__eyebrow">AlphaSec United</p>
        <h1 className="auth-modal__title">Reset Password</h1>

        {step === 'awaiting' && (
          <>
            <p className="reset-password-page__text">
              Continue to choose a new password for your account.
            </p>
            <button type="button" className="auth-modal__submit" onClick={handleContinue}>
              Continue
            </button>
          </>
        )}

        {step === 'verifying' && (
          <p className="reset-password-page__text">Checking your reset link...</p>
        )}

        {step === 'invalid' && (
          <>
            <div className="auth-modal__error">{invalidReason}</div>
            <button
              type="button"
              className="auth-modal__submit"
              onClick={() => navigate('/', { state: { showAuthModal: true, authMode: 'forgot' } })}
            >
              Request a new link
            </button>
          </>
        )}

        {step === 'form' && (
          <form onSubmit={handleSubmit} className="auth-modal__form">
            {error && <div className="auth-modal__error">{error}</div>}
            <div className="auth-modal__field">
              <label className="auth-modal__label">New Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="auth-modal__input"
                placeholder="New password"
                autoComplete="new-password"
                required
                autoFocus
              />
              {password.length > 0 && (
                <div className="auth-modal__strength">
                  <div className="auth-modal__strength-bar">
                    <div
                      className="auth-modal__strength-fill"
                      style={{
                        width: `${(passwordStrength / PASSWORD_RULES.length) * 100}%`,
                        background:
                          passwordStrength <= 2
                            ? '#dc3545'
                            : passwordStrength <= 4
                              ? '#f0ad4e'
                              : '#5cb85c',
                      }}
                    />
                  </div>
                  <span className="auth-modal__strength-label">
                    {passwordStrength <= 2 ? 'Weak' : passwordStrength <= 4 ? 'Fair' : 'Strong'}
                  </span>
                </div>
              )}
            </div>
            <div className="auth-modal__field">
              <label className="auth-modal__label">Confirm Password</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="auth-modal__input"
                placeholder="Re-enter new password"
                autoComplete="new-password"
                required
              />
            </div>
            <button type="submit" disabled={submitting} className="auth-modal__submit">
              {submitting ? 'Please wait...' : 'Set new password'}
            </button>
          </form>
        )}

        {step === 'success' && (
          <>
            <div className="auth-modal__success">Your password has been reset.</div>
            <p className="reset-password-page__text">
              You're signed in, and every other device has been signed out.
            </p>
            <Link to="/" className="auth-modal__submit reset-password-page__link">
              Continue to AlphaSec
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
