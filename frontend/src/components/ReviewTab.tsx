import ReactMarkdown from 'react-markdown';
import { ArrowRight, GitBranch, Loader2 } from 'lucide-react';
import type { Change, ChangeDetail, SpecContent } from '../types';
import { cn } from '@/lib/utils';
import { ATTENTION, shellWord, stageOf } from '@/lib/board';
import { waitingSummary, changeArtifacts } from '@/lib/artifacts';
import { deltaSummary, goalOf, specDeltas } from '@/lib/review';
import type { DeltaOp } from '@/lib/review';
import { CopyButton } from './CopyButton';
import { TasksDocument } from './TasksDocument';

// Three columns share the width, so the text is set smaller and tighter than in the full documents.
const compact =
  'break-words text-[13px] leading-relaxed text-foreground/90 [&_p]:my-1.5 [&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-4 [&_li]:my-0.5 ' +
  '[&_strong]:font-semibold [&_code]:font-mono [&_code]:text-xs [&_a]:text-primary [&_a]:underline [&_h3]:mt-3 [&_h3]:text-[13px] [&_h3]:font-semibold [&_h4]:mt-2 [&_h4]:font-semibold [&>*:first-child]:mt-0';
const compactTasks =
  '[&_article]:max-w-none [&_h1]:hidden [&_h2]:!mb-1 [&_h2]:!mt-3 [&_h2]:!text-[13px] [&_h2]:!font-semibold [&_h3]:!mb-1 [&_h3]:!mt-2 [&_h3]:!text-[13px] [&_p]:!my-1 [&_p]:!text-[13px] [&>div>*:first-child_h2]:!mt-0 [&_.text-sm]:text-[13px]';

const OPS: Record<DeltaOp, { mark: string; label: string; color: string }> = {
  added: { mark: '+', label: 'Added', color: 'text-emerald-700 dark:text-emerald-400' },
  modified: { mark: '~', label: 'Modified', color: 'text-amber-700 dark:text-amber-400' },
  removed: { mark: '−', label: 'Removed', color: 'text-red-700 dark:text-red-400' },
  renamed: { mark: '→', label: 'Renamed to', color: 'text-sky-700 dark:text-sky-400' },
};

interface ReviewTabProps {
  change: Change;
  detail: ChangeDetail | null;
  loading: boolean;
  /** Files of the proposal, spec deltas and tasks, as the other tabs show them */
  files: (artifactId: string) => SpecContent[];
  /** Branch, when the change sits in a linked git worktree */
  branch?: string | null;
  /** Opens the full document; absent when the change has no such artifact */
  onOpen: (artifactId: string) => void;
  has: (artifactId: string) => boolean;
}

/** Where the change stands and what a person does next, in the files' terms. */
function Verdict({ change, branch }: { change: Change; branch?: string | null }) {
  const stats = change.taskStats;
  const count = stats ? `${stats.done}/${stats.total}` : null;
  const kind = change.attention?.kind;
  const stage = stageOf(change);
  let headline: string;
  let note: React.ReactNode = null;
  if (kind === 'review') {
    headline = `${count} tasks checked, not verified`;
    note = (
      <>
        A checkmark is a mark an agent or a person made in <code className="font-mono text-xs">tasks.md</code>. This board does not run
        anything and does not know whether tests passed. Read the change, run your checks, then archive it:
      </>
    );
  } else if (kind === 'ready') {
    headline = `Planned and not started: 0/${stats?.total ?? 0} tasks checked`;
    note = 'Everything the workflow requires before work begins is written. It waits for someone to start it.';
  } else if (kind === 'missing_artifacts' || kind === 'unreadable') {
    headline = change.attention!.reason;
    note =
      kind === 'missing_artifacts'
        ? 'Tasks are being checked before the workflow says work may begin. Write what is missing, or stop the work.'
        : 'Fix the change folder so OpenSpec can read it. Until then the board cannot tell its stage.';
  } else if (stage === 'in_progress') {
    headline = `${count} tasks checked`;
    note = 'Work is under way. Nothing waits for you here.';
  } else if (stage === 'archived') {
    headline = 'Archived';
    note = 'This change is done and its spec deltas are merged into the specs.';
  } else {
    headline = waitingSummary(changeArtifacts(change)) ?? 'Being planned';
    note = 'Planning is not finished. Nothing waits for you here.';
  }
  const meta = kind ? ATTENTION[kind] : null;
  const command = `openspec archive ${shellWord(change.name)}`;
  return (
    <div
      className={cn('rounded-lg border px-4 py-3', meta ? 'border-foreground/15 bg-muted/40' : 'border-border/70 bg-transparent')}
      data-testid="review-verdict"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {meta && <meta.Icon className={cn('h-4 w-4 shrink-0', meta.color)} aria-hidden />}
        {meta && <span className={cn('text-xs font-semibold', meta.color)}>{meta.label}</span>}
        <span className="text-sm font-semibold text-foreground">{headline}</span>
        {branch && (
          <span className="flex items-center gap-1 text-xs text-muted-foreground" title={`In a git worktree on branch ${branch}`}>
            <GitBranch className="h-3.5 w-3.5" aria-hidden />
            <span translate="no" className="font-mono">{branch}</span>
          </span>
        )}
      </div>
      {note && <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-muted-foreground">{note}</p>}
      {kind === 'review' && (
        <div className="mt-2 flex max-w-xl items-center gap-1 rounded-md bg-background pl-3 ring-1 ring-border">
          <code translate="no" className="min-w-0 flex-1 select-all overflow-x-auto whitespace-nowrap py-2 font-mono text-[13px]">{command}</code>
          <CopyButton text={command} label="Copy the archive command" />
        </div>
      )}
      {kind === 'review' && branch && (
        <p className="mt-2 text-xs text-muted-foreground">
          This copy is in a worktree. Run the command where you want the specs updated, usually after merging the branch.
        </p>
      )}
    </div>
  );
}

function Column({
  title,
  aside,
  onOpen,
  openLabel,
  children,
}: {
  title: string;
  aside?: string | null;
  onOpen?: () => void;
  openLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col" aria-label={title}>
      <div className="mb-2 flex h-7 items-baseline gap-2 border-b border-border/70">
        <h3 className="text-[13px] font-semibold text-foreground">{title}</h3>
        {aside && <span className="truncate text-xs tabular-nums text-muted-foreground">{aside}</span>}
        {onOpen && (
          <button
            type="button"
            onClick={onOpen}
            className="-my-2 -mr-2 ml-auto inline-flex min-h-11 shrink-0 lg:min-h-9 items-center gap-1 rounded px-2 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {openLabel}
            <ArrowRight className="h-3 w-3" aria-hidden />
          </button>
        )}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-2 text-[13px] text-muted-foreground">{children}</p>;
}

/**
 * One screen to judge a change by: why it exists, what it does to the specs
 * and what was checked off, next to each other. The other tabs hold the full
 * documents.
 */
export function ReviewTab({ change, detail, loading, files, branch, onOpen, has }: ReviewTabProps) {
  const proposal = files('proposal')[0]?.content ?? detail?.proposal ?? null;
  const goal = goalOf(proposal);
  const deltas = specDeltas(files('specs'));
  const tasks = files('tasks')[0]?.content ?? null;
  const stats = change.taskStats;
  const waiting = !detail && loading;

  return (
    <div className="space-y-5">
      <Verdict change={change} branch={branch} />
      {waiting ? (
        <div role="status" className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" aria-hidden />
          Loading…
        </div>
      ) : (
        <div className="grid gap-x-6 gap-y-6 lg:grid-cols-3">
          <Column title="Goal" onOpen={has('proposal') ? () => onOpen('proposal') : undefined} openLabel="Proposal">
            {goal.why || goal.what ? (
              <div className="space-y-3">
                {goal.why && (
                  <article className={compact}>
                    <ReactMarkdown>{goal.why}</ReactMarkdown>
                  </article>
                )}
                {goal.what && (
                  <div>
                    <div className="mb-1 text-xs font-medium text-muted-foreground">What changes</div>
                    <article className={compact}>
                      <ReactMarkdown>{goal.what}</ReactMarkdown>
                    </article>
                  </div>
                )}
              </div>
            ) : change.summary ? (
              <p className={compact}>{change.summary}</p>
            ) : (
              <Empty>No goal written: the proposal has no Why section.</Empty>
            )}
          </Column>

          <Column
            title="Spec changes"
            aside={deltaSummary(deltas)}
            onOpen={has('specs') ? () => onOpen('specs') : undefined}
            openLabel="Full text"
          >
            {deltas.length === 0 ? (
              <Empty>This change touches no specs.</Empty>
            ) : (
              <ul className="space-y-3">
                {deltas.map((delta) => (
                  <li key={delta.path}>
                    <div className="font-mono text-xs font-medium text-foreground/80">{delta.capability}</div>
                    {delta.requirements.length === 0 ? (
                      <Empty>No requirement headings found in {delta.path}.</Empty>
                    ) : (
                      <ul className="mt-1 space-y-1">
                        {delta.requirements.map((req, i) => {
                          const op = OPS[req.op];
                          return (
                            <li key={`${req.name}-${i}`} className="flex items-baseline gap-2 text-[13px] leading-snug">
                              <span className={cn('w-3 shrink-0 text-center font-mono font-semibold', op.color)} aria-hidden>
                                {op.mark}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="sr-only">{op.label}: </span>
                                {req.name}
                                {req.scenarios > 0 && (
                                  <span className="ml-1.5 whitespace-nowrap text-[11px] text-muted-foreground">
                                    {req.scenarios} {req.scenarios === 1 ? 'scenario' : 'scenarios'}
                                  </span>
                                )}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Column>

          <Column
            title="Tasks"
            aside={stats && stats.total > 0 ? `${stats.done}/${stats.total} checked` : null}
          >
            {tasks ? (
              <div className={compactTasks}>
                <TasksDocument content={tasks} />
              </div>
            ) : (
              <Empty>No tasks written yet.</Empty>
            )}
          </Column>
        </div>
      )}
    </div>
  );
}
