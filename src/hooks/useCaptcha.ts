import { useCallback, useMemo, useState } from 'react';
import { TURNSTILE_SITE_KEY } from '@/lib/turnstile';

export interface CaptchaControls {
  widgetKey: number;
  failed: boolean;
  onToken: (token: string | null) => void;
  onFailure: () => void;
  onRetry: () => void;
}

const CAPTCHA_REQUIRED = TURNSTILE_SITE_KEY !== '';

export function useCaptcha() {
  const [token, setToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [widgetKey, setWidgetKey] = useState(1);

  const onToken = useCallback((next: string | null) => {
    setToken(next);
    if (next) setFailed(false);
  }, []);
  const onFailure = useCallback(() => setFailed(true), []);
  // A token works for one request only, so each attempt needs a fresh check.
  const renew = useCallback(() => {
    if (!CAPTCHA_REQUIRED) return;
    setToken(null);
    setFailed(false);
    setWidgetKey((key) => key + 1);
  }, []);

  const controls = useMemo<CaptchaControls | null>(
    () => (CAPTCHA_REQUIRED ? { widgetKey, failed, onToken, onFailure, onRetry: renew } : null),
    [widgetKey, failed, onToken, onFailure, renew],
  );

  return {
    controls,
    token: token ?? undefined,
    // When the check cannot run at all, the form may still try and the backend decides.
    waiting: CAPTCHA_REQUIRED && !token && !failed,
    renew,
  };
}
