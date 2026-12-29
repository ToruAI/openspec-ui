import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Copies text; the icon turns into a check only when the clipboard took it. */
export function CopyButton({ text, label, className }: { text: string; label: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(text);
      setState('ok');
    } catch {
      // Clipboard blocked (plain http on some browsers): the text stays selectable.
      setState('failed');
    }
    timer.current = setTimeout(() => setState('idle'), 1600);
  };

  return (
    <>
      <button
        type="button"
        onClick={copy}
        aria-label={label}
        title={label}
        className={cn(
          'relative inline-grid h-11 w-11 shrink-0 sm:h-9 sm:w-9 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          className
        )}
      >
        <Copy
          className={cn(
            'col-start-1 row-start-1 h-4 w-4 transition-[opacity,scale] duration-150 motion-reduce:transition-opacity',
            state === 'ok' && 'scale-50 opacity-0 motion-reduce:scale-100'
          )}
          aria-hidden
        />
        <Check
          className={cn(
            'col-start-1 row-start-1 h-4 w-4 text-emerald-600 transition-[opacity,scale] duration-150 motion-reduce:transition-opacity dark:text-emerald-400',
            state !== 'ok' && 'scale-50 opacity-0 motion-reduce:scale-100'
          )}
          aria-hidden
        />
      </button>
      <span className={state === 'failed' ? 'shrink-0 pr-2 text-xs text-muted-foreground' : 'sr-only'} role="status">
        {state === 'ok' ? 'Copied' : state === 'failed' ? 'Select it to copy' : ''}
      </span>
    </>
  );
}
