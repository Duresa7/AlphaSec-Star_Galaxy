import { useEffect, useRef } from 'react';
import { loadTurnstile, TURNSTILE_SITE_KEY } from '@/lib/turnstile';
import type { CaptchaControls } from '@/hooks/useCaptcha';

function TurnstileWidget({ onToken, onFailure }: Pick<CaptchaControls, 'onToken' | 'onFailure'>) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let widgetId: string | undefined;

    loadTurnstile().then(
      (turnstile) => {
        if (cancelled || !containerRef.current) return;
        widgetId = turnstile.render(containerRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          appearance: 'interaction-only',
          size: 'flexible',
          callback: (token) => onToken(token),
          'expired-callback': () => onToken(null),
          'timeout-callback': () => onToken(null),
          'error-callback': () => {
            onToken(null);
            onFailure();
            return true;
          },
        });
      },
      () => {
        if (!cancelled) onFailure();
      },
    );

    return () => {
      cancelled = true;
      if (widgetId) window.turnstile?.remove(widgetId);
      onToken(null);
    };
  }, [onToken, onFailure]);

  return <div ref={containerRef} />;
}

export function CaptchaCheck({ captcha }: { captcha: CaptchaControls | null }) {
  if (!captcha) return null;

  return (
    <div className="captcha-check">
      <TurnstileWidget
        key={captcha.widgetKey}
        onToken={captcha.onToken}
        onFailure={captcha.onFailure}
      />
      {captcha.failed && (
        <p className="captcha-check__problem" role="alert">
          The security check couldn't finish. Check your connection, then try again.{' '}
          <button type="button" className="captcha-check__retry" onClick={captcha.onRetry}>
            Try again
          </button>
        </p>
      )}
    </div>
  );
}
