import { useState } from 'react';
import { Undo2 } from 'lucide-react';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { undo } from '../core/actions';
import { changeName, changeSummary, finishTypingFirst, useSaving } from '../core/saving';

/** What is not saved yet, or what keeps it from being saved. */
export function Unsaved() {
  const saving = useSaving();
  const [open, setOpen] = useState(false);
  if (!saving) return null;
  const { tone, title, detail, changes, canUndo, busy, actions } = saving;
  const { revertChange } = useGalaxyDataStore.getState();
  const listed = changes.length > 0;
  return (
    <div
      className="cls-panel cls-unsaved"
      {...finishTypingFirst}
      data-tone={tone}
      role={tone === 'warn' || tone === 'bad' ? 'alert' : 'status'}
    >
      <h2 className="cls-label">
        {title}
        {listed && (
          <button
            type="button"
            className="cls-link"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Hide the list' : 'See what changed'}
          </button>
        )}
      </h2>
      {(!listed || tone === 'bad') && <p>{detail}</p>}
      {listed && open && (
        <ul>
          {changes.map((c) => (
            <li key={`${c.kind}-${c.id}`}>
              <span>
                {changeName(c)}
                <small>{changeSummary(c)}</small>
              </span>
              <button
                type="button"
                className="cls-link"
                aria-label={`Revert ${changeName(c)}`}
                disabled={busy || Boolean(c.lock)}
                onClick={() => revertChange(c.kind, c.id)}
              >
                Revert
              </button>
            </li>
          ))}
        </ul>
      )}
      <footer>
        {canUndo && (
          <button
            type="button"
            className="cls-button"
            aria-label="Undo the last change"
            disabled={busy}
            onClick={undo}
          >
            <Undo2 aria-hidden="true" />
            Undo
          </button>
        )}
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            className="cls-button"
            data-kind={
              action.primary ? 'primary' : action.label === 'Discard' ? 'danger' : undefined
            }
            disabled={busy}
            onClick={action.run}
          >
            {action.label}
          </button>
        ))}
      </footer>
    </div>
  );
}
