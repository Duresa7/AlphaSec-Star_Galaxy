import { useState, useCallback, useEffect, type FormEvent } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useCaptcha } from '@/hooks/useCaptcha';

export type AuthFormMode = 'login' | 'signup' | 'forgot';

// Matches the auth backend's minimum interval between emails to one address.
const RESET_EMAIL_COOLDOWN_SECONDS = 60;
const RESET_EMAIL_SENT_MESSAGE =
  "If an account exists for that email, we've sent a link to reset your password. If you signed up with Google, use Continue with Google instead.";
const RESET_EMAIL_RATE_LIMITED_MESSAGE =
  'Too many reset emails have been requested. Please wait a few minutes and try again.';

const PASSWORD_RULES = [
  { test: (p: string) => p.length >= 8, label: '8+ characters' },
  { test: (p: string) => /[A-Z]/.test(p), label: 'Uppercase letter' },
  { test: (p: string) => /[a-z]/.test(p), label: 'Lowercase letter' },
  { test: (p: string) => /\d/.test(p), label: 'A digit' },
  { test: (p: string) => /[^A-Za-z0-9]/.test(p), label: 'Special character' },
];

export { PASSWORD_RULES };

export function validateSignupSubmission({
  displayName,
  password,
  confirmPassword,
  requirePassword,
}: {
  displayName: string;
  password?: string;
  confirmPassword?: string;
  requirePassword: boolean;
}): { error: string | null; displayName: string | null } {
  const normalizedDisplayName = displayName.trim();
  if (!normalizedDisplayName) {
    return { error: 'Display name is required', displayName: null };
  }

  if (!requirePassword) {
    return { error: null, displayName: normalizedDisplayName };
  }

  const passwordError = validateNewPassword(password ?? '', confirmPassword ?? '');
  if (passwordError) {
    return { error: passwordError, displayName: null };
  }

  return { error: null, displayName: normalizedDisplayName };
}

export function validateNewPassword(password: string, confirmPassword: string): string | null {
  const failedRules = PASSWORD_RULES.filter((r) => !r.test(password));
  if (failedRules.length > 0) {
    return `Password requires: ${failedRules.map((r) => r.label).join(', ')}`;
  }
  if (password !== confirmPassword) {
    return 'Passwords do not match';
  }
  return null;
}

export function useAuthForm(onSuccess: () => void, initialMode: AuthFormMode = 'login') {
  const { signIn, signUp, signInWithGoogle, requestPasswordReset } = useAuth();
  const [mode, setMode] = useState<AuthFormMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [galaxyMapRequested, setGalaxyMapRequested] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [resetCooldown, setResetCooldown] = useState(0);
  const captcha = useCaptcha();

  const coolingDown = resetCooldown > 0;
  useEffect(() => {
    if (!coolingDown) return;
    const interval = window.setInterval(
      () => setResetCooldown((seconds) => Math.max(0, seconds - 1)),
      1000,
    );
    return () => window.clearInterval(interval);
  }, [coolingDown]);

  const resetForm = useCallback((options?: { keepSuccessMessage?: boolean }) => {
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setDisplayName('');
    setGalaxyMapRequested(false);
    setError(null);
    if (!options?.keepSuccessMessage) {
      setSuccessMessage(null);
    }
  }, []);

  const switchMode = useCallback(
    (newMode: AuthFormMode, options?: { keepSuccessMessage?: boolean }) => {
      setMode(newMode);
      resetForm(options);
    },
    [resetForm],
  );

  const passwordStrength =
    mode === 'signup' ? PASSWORD_RULES.filter((r) => r.test(password)).length : 0;

  const handleGoogleAuth = useCallback(async () => {
    setError(null);
    setSuccessMessage(null);

    const validatedSignup =
      mode === 'signup'
        ? validateSignupSubmission({
            displayName,
            requirePassword: false,
          })
        : { error: null, displayName: null };

    if (validatedSignup.error) {
      setError(validatedSignup.error);
      return;
    }

    setGoogleSubmitting(true);
    try {
      const { error: err } = await signInWithGoogle({
        mode: mode === 'signup' ? 'signup' : 'login',
        displayName: validatedSignup.displayName ?? undefined,
        galaxyMapRequested: mode === 'signup' ? galaxyMapRequested : undefined,
        redirectTo: window.location.href,
      });

      if (err) {
        setError(err);
      }
    } finally {
      setGoogleSubmitting(false);
    }
  }, [displayName, galaxyMapRequested, mode, signInWithGoogle]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    const validatedSignup =
      mode === 'signup'
        ? validateSignupSubmission({
            displayName,
            password,
            confirmPassword,
            requirePassword: true,
          })
        : { error: null, displayName: null };

    if (validatedSignup.error) {
      setError(validatedSignup.error);
      return;
    }

    if (mode === 'signup') {
      setDisplayName(validatedSignup.displayName!);
    }

    const token = captcha.token;
    setSubmitting(true);
    try {
      if (mode === 'forgot') {
        const outcome = await requestPasswordReset(email, token);
        if (outcome.status === 'sent') {
          setSuccessMessage(RESET_EMAIL_SENT_MESSAGE);
          setResetCooldown(RESET_EMAIL_COOLDOWN_SECONDS);
        } else {
          setError(
            outcome.status === 'rate_limited' ? RESET_EMAIL_RATE_LIMITED_MESSAGE : outcome.error,
          );
        }
      } else if (mode === 'login') {
        const { error: err } = await signIn(email, password, token);
        if (err) {
          setError(err);
          return;
        }
        onSuccess();
      } else {
        const { error: err } = await signUp({
          email,
          password,
          displayName: validatedSignup.displayName!,
          galaxyMapRequested,
          captchaToken: token,
        });
        if (err) {
          setError(err);
          return;
        }
        setSuccessMessage(
          "Account created! Check your email to confirm, then sign in. If you don't see it, check your spam folder.",
        );
        switchMode('login', { keepSuccessMessage: true });
      }
    } finally {
      setSubmitting(false);
      captcha.renew();
    }
  };

  const resetCoolingDown = mode === 'forgot' && resetCooldown > 0;
  const submitDisabled = submitting || googleSubmitting || resetCoolingDown || captcha.waiting;
  const submitLabel = submitting
    ? 'Please wait...'
    : resetCoolingDown
      ? `Send again in ${resetCooldown}s`
      : captcha.waiting
        ? 'Running security check…'
        : mode === 'login'
          ? 'Sign In'
          : mode === 'signup'
            ? 'Create Account'
            : 'Send reset link';

  return {
    mode,
    email,
    setEmail,
    password,
    setPassword,
    confirmPassword,
    setConfirmPassword,
    displayName,
    setDisplayName,
    galaxyMapRequested,
    setGalaxyMapRequested,
    error,
    submitting,
    googleSubmitting,
    successMessage,
    submitLabel,
    submitDisabled,
    passwordStrength,
    captcha: captcha.controls,
    switchMode,
    handleGoogleAuth,
    handleSubmit,
  };
}
