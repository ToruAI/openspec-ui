import { useEffect, useRef } from 'react';
import { ChevronLeft, GitBranch, Hand } from 'lucide-react';
import type { Change } from '../types';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ATTENTION, NEEDS_YOU_META, ago, attentionDetail } from '@/lib/board';

export interface NeedsYouRepo {
  name: string;
  color: string;
  branch: string | null;
}

interface RowProps {
  change: Change;
  repo: NeedsYouRepo | null;
  now: number;
  onClick: () => void;
}

/** One change that waits: what it is, where it lives, what state it is in, since when. */
function Row({ change, repo, now, onClick }: RowProps) {
  const meta = ATTENTION[change.attention!.kind];
  const since = ago(change.lastActivityAt, now);
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        data-attention={change.attention!.kind}
        title={change.attention!.reason}
        className={cn(
          'flex min-h-11 w-full items-start gap-2 rounded-lg border border-border/70 bg-card px-2.5 py-2 text-left',
          'transition-[border-color,box-shadow] duration-150 hover:border-foreground/20 hover:shadow-sm',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background'
        )}
      >
        <meta.Icon className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', meta.color)} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span translate="no" className="min-w-0 flex-1 break-words text-[13px] font-semibold leading-snug text-foreground">
              {change.name}
            </span>
            {since && (
              <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground" title="Since its files last changed">
                {since}
              </span>
            )}
          </span>
          <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
            <span className={cn('font-medium', meta.color)}>{meta.label}</span>
            <span aria-hidden> · </span>
            {attentionDetail(change)}
          </span>
          {repo && (
            <span className="mt-1 flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', repo.color)} aria-hidden />
              <span className="truncate">{repo.name}</span>
              {repo.branch && (
                <span className="flex min-w-0 items-center gap-0.5" title={`Worktree on branch ${repo.branch}`}>
                  <GitBranch className="h-3 w-3 shrink-0" aria-hidden />
                  <span translate="no" className="truncate font-mono text-[10.5px]">{repo.branch}</span>
                </span>
              )}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

interface NeedsYouListProps {
  changes: Change[];
  repoOf: (change: Change) => NeedsYouRepo | null;
  now: number;
  onOpen: (change: Change) => void;
}

export function NeedsYouList({ changes, repoOf, now, onOpen }: NeedsYouListProps) {
  if (changes.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border/80 px-3 py-6 text-center text-xs text-muted-foreground">
        Nothing waits for you
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-2" aria-label={NEEDS_YOU_META.label}>
      {changes.map((change) => (
        <Row key={change.id} change={change} repo={repoOf(change)} now={now} onClick={() => onOpen(change)} />
      ))}
    </ul>
  );
}

interface NeedsYouPanelProps extends NeedsYouListProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * The queue beside the board: every change that waits for a person, across
 * repos and worktrees. Collapses to a rail that keeps the count in view.
 */
export function NeedsYouPanel({ open, onOpenChange, changes, ...list }: NeedsYouPanelProps) {
  const count = changes.length;
  // Folding swaps one button for the other: keep the keyboard where it was.
  const toggle = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  useEffect(() => {
    if (moveFocus.current) toggle.current?.focus();
    moveFocus.current = false;
  }, [open]);
  const set = (next: boolean) => {
    moveFocus.current = true;
    onOpenChange(next);
  };
  if (!open) {
    return (
      <button
        ref={toggle}
        type="button"
        onClick={() => set(true)}
        aria-expanded={false}
        aria-label={`Show what needs you (${count})`}
        title={NEEDS_YOU_META.hint}
        className={cn(
          'flex w-10 shrink-0 flex-col items-center gap-2 self-start rounded-lg border py-3 transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          count > 0
            ? 'border-foreground/25 bg-card text-foreground hover:border-foreground/40'
            : 'border-border/70 bg-card/40 text-muted-foreground hover:border-foreground/20 hover:text-foreground'
        )}
      >
        <Hand className="h-4 w-4" aria-hidden />
        <span className="text-xs font-semibold tabular-nums">{count}</span>
        <span className="rotate-180 text-xs font-medium [writing-mode:vertical-rl]">{NEEDS_YOU_META.label}</span>
      </button>
    );
  }
  return (
    <section className="flex min-h-0 w-64 shrink-0 flex-col xl:w-72" aria-label={NEEDS_YOU_META.label}>
      <div className="flex h-9 items-center gap-2 px-1" title={NEEDS_YOU_META.hint}>
        <Hand className="h-4 w-4 shrink-0 text-foreground" aria-hidden />
        <h2 className="truncate text-[13px] font-semibold text-foreground">{NEEDS_YOU_META.label}</h2>
        <span className="text-xs tabular-nums text-muted-foreground" aria-label={`${count} ${count === 1 ? 'change' : 'changes'}`}>
          {count}
        </span>
        <Button
          ref={toggle}
          variant="ghost"
          size="icon"
          className="ml-auto h-7 w-7"
          onClick={() => set(false)}
          aria-label="Hide what needs you"
          aria-expanded
          title="Hide"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4 pr-1 pt-1">
        <NeedsYouList changes={changes} {...list} />
      </div>
    </section>
  );
}
