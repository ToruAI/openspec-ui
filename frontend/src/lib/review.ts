import type { SpecContent } from '../types';

/** A markdown section by its heading text, without the heading. Null when absent or empty. */
export function section(markdown: string, heading: string): string | null {
  const lines = markdown.split('\n');
  const want = heading.trim().toLowerCase();
  let level = 0;
  let fenced = false;
  const body: string[] = [];
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const match = fenced ? null : /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (level === 0) {
      if (match && match[2].toLowerCase() === want) level = match[1].length;
      continue;
    }
    if (match && match[1].length <= level) break;
    body.push(line);
  }
  const text = body.join('\n').trim();
  return text || null;
}

/** What the change is for, in its author's words: the proposal's Why and What Changes. */
export function goalOf(proposal: string | null | undefined): { why: string | null; what: string | null } {
  if (!proposal) return { why: null, what: null };
  return { why: section(proposal, 'Why'), what: section(proposal, 'What Changes') };
}

export type DeltaOp = 'added' | 'modified' | 'removed' | 'renamed';

export interface DeltaRequirement {
  op: DeltaOp;
  name: string;
  scenarios: number;
}

export interface SpecDelta {
  /** Capability the delta belongs to: the folder under specs/ */
  capability: string;
  path: string;
  requirements: DeltaRequirement[];
}

const OP_HEADING = /^##\s+(ADDED|MODIFIED|REMOVED|RENAMED)\s+Requirements\s*$/i;
const REQUIREMENT = /^###\s+Requirement:\s*(.+?)\s*$/i;
const SCENARIO = /^####\s+Scenario:/i;
const RENAME_TO = /^\s*[-*]\s*TO:\s*`?###\s+Requirement:\s*(.+?)`?\s*$/i;

function capabilityOf(path: string): string {
  const parts = path.split('/').filter(Boolean);
  const at = parts.lastIndexOf('specs');
  const rest = at >= 0 ? parts.slice(at + 1) : parts;
  return rest.length > 1 ? rest.slice(0, -1).join('/') : (rest[0] ?? path).replace(/\.md$/, '');
}

/**
 * What a change does to the specs, read from its delta files: which
 * requirements it adds, modifies, removes or renames, per capability.
 */
export function specDeltas(files: SpecContent[]): SpecDelta[] {
  return files.map((file) => {
    const requirements: DeltaRequirement[] = [];
    let op: DeltaOp | null = null;
    let fenced = false;
    for (const line of file.content.split('\n')) {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      if (fenced) continue;
      const heading = OP_HEADING.exec(line);
      if (heading) {
        op = heading[1].toLowerCase() as DeltaOp;
        continue;
      }
      if (/^##\s/.test(line)) op = null;
      if (!op) continue;
      const requirement = REQUIREMENT.exec(line);
      const renamed = op === 'renamed' ? RENAME_TO.exec(line) : null;
      if (requirement) requirements.push({ op, name: requirement[1], scenarios: 0 });
      else if (renamed) requirements.push({ op, name: renamed[1], scenarios: 0 });
      else if (SCENARIO.test(line) && requirements.length > 0) requirements[requirements.length - 1].scenarios += 1;
    }
    return { capability: capabilityOf(file.path), path: file.path, requirements };
  });
}

/** "2 added, 1 modified": the delta in one line. */
export function deltaSummary(deltas: SpecDelta[]): string | null {
  const count = (op: DeltaOp) => deltas.reduce((n, d) => n + d.requirements.filter((r) => r.op === op).length, 0);
  const parts = (['added', 'modified', 'removed', 'renamed'] as DeltaOp[])
    .map((op) => [count(op), op] as const)
    .filter(([n]) => n > 0)
    .map(([n, op]) => `${n} ${op}`);
  return parts.length > 0 ? parts.join(', ') : null;
}
