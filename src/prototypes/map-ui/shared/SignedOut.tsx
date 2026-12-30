import { setSignedOut, useProto } from '../core/store';

export function SignedOut() {
  const signedOut = useProto((s) => s.signedOut);
  if (!signedOut) return null;
  return (
    <div className="p-signed-out" role="dialog" aria-modal="true" aria-label="Signed out">
      <h2 className="p-heading">You are signed out</h2>
      <p>The live map returns to the main site here.</p>
      <button
        type="button"
        className="p-button p-primary"
        autoFocus
        onClick={() => setSignedOut(false)}
      >
        Sign back in
      </button>
    </div>
  );
}
