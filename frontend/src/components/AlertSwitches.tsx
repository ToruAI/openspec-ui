import { useId, type ReactNode } from 'react';
import { Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ChimeState } from '../hooks/useChime';
import type { NotifyState } from '../hooks/useNotifications';

/** How the board reaches someone who looks elsewhere; each is omitted where the browser has none. */
export interface Alerts {
  notification?: { state: NotifyState; onToggle: () => void };
  sound?: { state: ChimeState; onToggle: () => void; onPlay: () => void };
}

const NOTIFICATION_HINT: Record<NotifyState, string> = {
  off: 'From your browser',
  on: 'From your browser',
  blocked: 'Blocked in this browser. Allow it for this site, then switch it on again',
};

const SOUND_HINT: Record<ChimeState, string> = {
  off: 'One short chime',
  on: 'One short chime',
  muted: 'Your browser keeps it silent until you click anywhere on this page',
};

function Row({ label, hint, on, onToggle, children }: {
  label: string;
  hint: string;
  on: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-3 border-t border-border pt-3">
      <div className="min-w-0 flex-1">
        <p id={id} className="text-sm font-medium">{label}</p>
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>
      </div>
      {children}
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={id}
        aria-describedby={`${id}-hint`}
        onClick={onToggle}
        className="group -my-2 -mr-1 flex h-11 w-12 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          className={cn(
            'flex h-5 w-9 items-center rounded-full p-0.5 transition-colors motion-reduce:transition-none',
            on ? 'bg-primary' : 'bg-muted-foreground/40'
          )}
        >
          <span
            className={cn(
              'h-4 w-4 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none',
              on && 'translate-x-4'
            )}
          />
        </span>
      </button>
    </div>
  );
}

export function AlertSwitches({ notification, sound }: Alerts) {
  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-semibold">Tell me when a change needs me</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          For example when its last task is checked, while you look at another window.
        </p>
      </div>
      {notification && (
        <Row
          label="Notification"
          hint={NOTIFICATION_HINT[notification.state]}
          on={notification.state === 'on'}
          onToggle={notification.onToggle}
        />
      )}
      {sound && (
        <Row label="Sound" hint={SOUND_HINT[sound.state]} on={sound.state !== 'off'} onToggle={sound.onToggle}>
          <Button variant="outline" size="sm" onClick={sound.onPlay} aria-label="Play the sound" className="h-8 px-2.5 text-xs">
            <Play className="h-3 w-3" />
            Play
          </Button>
        </Row>
      )}
    </div>
  );
}
