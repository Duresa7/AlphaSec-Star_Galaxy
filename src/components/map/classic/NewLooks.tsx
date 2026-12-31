import { useEffect, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Sparkles, X } from 'lucide-react';
import { useRole } from '@/hooks/useRole';
import { switchLook } from '../core/actions';
import { IconButton } from '../core/fields';
import { knowsNewLooks } from '../core/look';
import modernPicture from './pictures/modern.webp';
import consolePicture from './pictures/console.webp';

const NEW_LOOKS = [
  { id: 'modern', name: 'Modern', picture: modernPicture },
  { id: 'console', name: 'Console', picture: consolePicture },
] as const;

/** Late enough for the tour of someone who is new here to come first. */
const NOTE_DELAY_MS = 1500;

/** The way to the new looks, with a note that points at it until someone has seen them. */
export function NewLooks({ quiet }: { quiet: boolean }) {
  const { isAdmin } = useRole();
  const [open, setOpen] = useState(false);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [known, setKnown] = useState(knowsNewLooks.get);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), NOTE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div className="cls-new">
      {settled && !known && !quiet && !open && (
        <div className="cls-callout" role="note">
          <button type="button" onClick={() => setOpen(true)}>
            <b>New!</b> Try our new map designs
          </button>
          <IconButton
            label="Dismiss"
            onClick={() => {
              knowsNewLooks.set();
              setKnown(true);
            }}
          >
            <X aria-hidden="true" />
          </IconButton>
        </div>
      )}
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          ref={(el) => setRoot(el?.closest<HTMLElement>('.map-root') ?? null)}
          className="cls-button cls-try"
        >
          <Sparkles aria-hidden="true" />
          Try our new look
        </Popover.Trigger>
        <Popover.Portal container={root}>
          <Popover.Content
            className="cls-panel cls-chooser"
            side="top"
            align="start"
            sideOffset={12}
            collisionPadding={12}
            aria-label="Try our new look"
          >
            <div>
              {NEW_LOOKS.map(({ id, name, picture }) => (
                <button key={id} type="button" onClick={() => switchLook(id, isAdmin)}>
                  <img src={picture} alt="" width={216} height={131} />
                  {name}
                </button>
              ))}
            </div>
            <p>You can always switch back.</p>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
