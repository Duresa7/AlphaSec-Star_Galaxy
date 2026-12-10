import { useEffect, useRef } from 'react';
import { loadTurnstile, TURNSTILE_SITE_KEY } from '@/lib/turnstile';

export interface CaptchaControls {
  round: number;
  problem: boolean;
  onToken: (token: string | null) => void;
  onProblem: () => void;
  onRetry: () => void;
}

function TurnstileWidget({ onToken, onProblem }: Pick<CaptchaControls, 'onToken' | 'onProblem'>) {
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
            onProblem();
            return true;
          },
        });
      },
      () => {
        if (!cancelled) onProblem();
      },
    );

    return () => {
      cancelled = true;
      if (widgetId) window.turnstile?.remove(widgetId);
    };
  }, [onToken, onProblem]);

  return <div ref={containerRef} />;
}

export function CaptchaCheck({ captcha }: { captcha: CaptchaControls | null }) {
  if (!captcha) return null;

  return (
    <div className="captcha-check">
      <TurnstileWidget
        key={captcha.round}
        onToken={captcha.onToken}
        onProblem={captcha.onProblem}
      />
      {captcha.problem && (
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
