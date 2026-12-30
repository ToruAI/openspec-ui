import { describe, it, expect } from 'vitest';
import { deltaSummary, goalOf, section, specDeltas } from './review';

describe('review', () => {
  it('takes the goal from the proposal, section by section', () => {
    const proposal = '# Add refunds\n\n## Why\nRefunds are all-or-nothing.\n\n### Detail\nmore\n\n## What Changes\n- Partial refunds\n\n## Impact\nBilling';
    expect(goalOf(proposal)).toEqual({ why: 'Refunds are all-or-nothing.\n\n### Detail\nmore', what: '- Partial refunds' });
    expect(goalOf('# Title only')).toEqual({ why: null, what: null });
    expect(goalOf(null)).toEqual({ why: null, what: null });
  });

  it('does not take a heading inside a code block for a section', () => {
    expect(section('## Why\n```\n## What Changes\n```\nstill why\n## What Changes\nreal', 'Why')).toBe('```\n## What Changes\n```\nstill why');
  });

  it('reads what a change does to the specs from its delta files', () => {
    const deltas = specDeltas([
      {
        path: 'specs/billing/spec.md',
        content: [
          '## ADDED Requirements',
          '### Requirement: Partial refund',
          'The system SHALL refund part of an order.',
          '#### Scenario: Half',
          '- **WHEN** half is refunded',
          '#### Scenario: Twice',
          '## MODIFIED Requirements',
          '### Requirement: Refund receipt',
          '#### Scenario: Mail',
          '## REMOVED Requirements',
          '### Requirement: Full refund only',
          '## RENAMED Requirements',
          '- FROM: `### Requirement: Refund`',
          '- TO: `### Requirement: Refund an order`',
        ].join('\n'),
      },
      { path: 'specs/notes/spec.md', content: 'No headings here' },
    ]);
    expect(deltas[0].capability).toBe('billing');
    expect(deltas[0].requirements).toEqual([
      { op: 'added', name: 'Partial refund', scenarios: 2 },
      { op: 'modified', name: 'Refund receipt', scenarios: 1 },
      { op: 'removed', name: 'Full refund only', scenarios: 0 },
      { op: 'renamed', name: 'Refund an order', scenarios: 0 },
    ]);
    expect(deltas[1].requirements).toEqual([]);
    expect(deltaSummary(deltas)).toBe('1 added, 1 modified, 1 removed, 1 renamed');
    expect(deltaSummary([])).toBeNull();
  });
});
