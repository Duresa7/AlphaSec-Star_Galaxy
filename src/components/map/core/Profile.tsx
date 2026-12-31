import { useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { LogOut, UserRound } from 'lucide-react';
import { getInitials } from '@/utils/format';
import { useAccount } from './account';

/** Their own picture, which only some ways of signing in come with. Otherwise their initials. */
function Portrait({ name, picture }: { name: string; picture: string | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <span className="p-portrait" aria-hidden="true">
      {picture && picture !== broken ? (
        <img
          src={picture}
          alt=""
          width={28}
          height={28}
          referrerPolicy="no-referrer"
          onError={() => setBroken(picture)}
        />
      ) : (
        getInitials(name.trim().replace(/\s+/g, ' '))
      )}
    </span>
  );
}

/** Who is signed in, and what they can do about that. */
export function Profile({ className, side }: { className: string; side: 'top' | 'bottom' }) {
  const { name, picture, openSettings, signOut } = useAccount();
  const [open, setOpen] = useState(false);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        ref={(el) => setRoot(el?.closest<HTMLElement>('.map-root') ?? null)}
        className={`p-profile ${className}`}
        aria-label={`Signed in as ${name}`}
      >
        <Portrait name={name} picture={picture} />
        <span className="p-profile-name">{name}</span>
      </Popover.Trigger>
      <Popover.Portal container={root}>
        <Popover.Content
          className="p-profile-menu"
          side={side}
          align="end"
          sideOffset={side === 'top' ? 14 : 8}
          collisionPadding={12}
          aria-label="Your account"
        >
          <button type="button" onClick={run(openSettings)}>
            <UserRound aria-hidden="true" /> Settings
          </button>
          <button type="button" onClick={run(signOut)}>
            <LogOut aria-hidden="true" /> Sign out
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
