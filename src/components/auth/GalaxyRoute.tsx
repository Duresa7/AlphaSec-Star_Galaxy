import { Fragment, useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { Waiting } from '@/components/map/arrival/arrival';
import { canDraw3D } from '@/utils/canDraw3D';

const AUTH_GUARD_TIMEOUT_MS = 8_000;

function Notice({
  title,
  children,
  onRetry,
  home,
}: {
  title: string;
  children: string;
  onRetry?: () => void;
  home?: boolean;
}) {
  return (
    <div className="galaxy-access-denied">
      <div className="galaxy-access-denied__card">
        <p className="galaxy-access-denied__eyebrow">Galaxy Map</p>
        <h2 className="galaxy-access-denied__title">{title}</h2>
        <p className="galaxy-access-denied__copy">{children}</p>
        {onRetry && (
          <button type="button" className="galaxy-access-denied__retry" onClick={onRetry}>
            Try again
          </button>
        )}
        {home && (
          <p className="galaxy-access-denied__home">
            <a href="/">Main site</a>
          </p>
        )}
      </div>
    </div>
  );
}

export function GalaxyRoute({ children }: { children: React.ReactNode }) {
  const {
    session,
    profile,
    loading,
    sessionUnconfirmed,
    profileLoadingInitial,
    profileError,
    refreshProfile,
    supabaseConfigured,
  } = useAuth();
  const { canAccessGalaxy } = useRole();
  const location = useLocation();
  const [authWaitExpired, setAuthWaitExpired] = useState(false);

  useEffect(() => {
    if (!loading || session) {
      setAuthWaitExpired(false);
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setAuthWaitExpired(true);
    }, AUTH_GUARD_TIMEOUT_MS);

    return () => window.clearTimeout(timeoutId);
  }, [loading, session]);

  if (!supabaseConfigured) {
    return <Navigate to="/" replace />;
  }

  if (loading && !session && !authWaitExpired) {
    return <Waiting step={0} />;
  }

  if (!session && sessionUnconfirmed) {
    return (
      <Notice
        title="Could not confirm your sign-in"
        // A new page asks the server again at once. The client itself waits a minute.
        onRetry={() => window.location.reload()}
      >
        The server did not answer. The map opens by itself as soon as it does.
      </Notice>
    );
  }

  if (!session) {
    return <Navigate to="/" replace state={{ showAuthModal: true, from: location.pathname }} />;
  }

  if (!canAccessGalaxy) {
    // Without an answer, nobody knows yet what this account may do.
    if (!profile && profileLoadingInitial) return <Waiting step={0} />;
    if (!profile && profileError) {
      return (
        <Notice title="Could not check your access" onRetry={() => void refreshProfile()}>
          The server did not answer. The map opens by itself as soon as it does.
        </Notice>
      );
    }
    return <Notice title="Access Restricted">Galaxy Map access requires approval.</Notice>;
  }

  // Before the map is asked for, so that nobody downloads planets they cannot see.
  if (!canDraw3D()) {
    return (
      <Notice
        title="Your browser can’t show the 3D map"
        onRetry={() => window.location.reload()}
        home
      >
        Turn on graphics acceleration in your browser’s settings and restart the browser. If that
        does not help, try another browser or computer.
      </Notice>
    );
  }

  // Someone else gets a page of their own, without what is half typed on this one.
  return <Fragment key={session.user.id}>{children}</Fragment>;
}
