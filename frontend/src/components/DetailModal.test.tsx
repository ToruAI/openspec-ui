import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Change, ChangeDetail } from '../types';

const detail: ChangeDetail = {
  id: 'repo/research-split',
  name: 'research-split',
  sourceId: 'repo',
  status: 'in_progress',
  proposal: null,
  design: null,
  specs: [],
  tasks: { raw: '- [x] api\n- [ ] db', stats: { done: 1, total: 2 } },
  schema: 'research-first',
  artifacts: [],
  isPlanningComplete: false,
  error: null,
  warnings: [],
  documents: [
    { artifactId: 'research', files: [{ path: 'research.md', content: '# Findings' }] },
    { artifactId: 'tasks', files: [{ path: 'tasks/backend.md', content: '- [x] api\n- [ ] db' }] },
  ],
};

const refetch = vi.fn();
vi.mock('../hooks/useApi', () => ({
  useChange: () => ({ change: detail, loading: false, error: null, refetch }),
}));
vi.mock('../hooks/useMediaQuery', () => ({ useIsMobile: () => false }));

const { DetailModal } = await import('./DetailModal');

describe('DetailModal', () => {
  const change: Change = {
    id: 'repo/research-split',
    name: 'research-split',
    sourceId: 'repo',
    status: 'in_progress',
    hasProposal: false,
    hasSpecs: false,
    hasTasks: true,
    hasDesign: false,
    taskStats: { done: 1, total: 2 },
    schema: 'research-first',
    artifacts: [
      { id: 'research', outputPath: 'research.md', status: 'done', requires: [], missingDeps: [] },
      { id: 'proposal', outputPath: 'proposal.md', status: 'ready', requires: ['research'], missingDeps: [] },
      { id: 'tasks', outputPath: 'tasks/*.md', status: 'done', requires: ['research'], missingDeps: [] },
    ],
    isPlanningComplete: false,
    applyRequires: ['tasks'],
    error: null,
    warnings: [],
  };

  it('shows one tab per artifact in chain order, written or not, and the schema', () => {
    render(<DetailModal change={change} onClose={vi.fn()} />);
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).toEqual(['Review', 'Research', 'Proposalnext', 'Tasks']);
    expect(screen.getByText('research-first')).toBeInTheDocument();
  });

  it('renders tasks as a checklist rather than raw [x] markers', () => {
    render(<DetailModal change={change} onClose={vi.fn()} />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Tasks/ }));
    expect(screen.getByText('Done:')).toBeInTheDocument();
    expect(screen.queryByText(/\[x\]/)).not.toBeInTheDocument();
  });

  it('says what an artifact that is not written yet is waiting for', () => {
    render(
      <DetailModal
        change={{
          ...change,
          artifacts: [
            ...change.artifacts,
            { id: 'plan', outputPath: 'plan.md', status: 'blocked', requires: ['proposal'], missingDeps: ['proposal'] },
          ],
        }}
        onClose={vi.fn()}
      />
    );
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Proposal/ }));
    expect(screen.getByText(/next artifact to write/)).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Plan/ }));
    expect(screen.getByText(/waits for proposal/)).toBeInTheDocument();
  });

  it('shows the files an artifact wrote, wherever its schema puts them', () => {
    detail.documents = [{ artifactId: 'design', files: [{ path: 'design/api.md', content: '# API' }] }];
    render(
      <DetailModal
        change={{
          ...change,
          artifacts: [{ id: 'design', outputPath: 'design/*.md', status: 'done', requires: [], missingDeps: [] }],
        }}
        onClose={vi.fn()}
      />
    );
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Review', 'Design']);
    expect(screen.getByText('API')).toBeInTheDocument();
  });

  it('reloads the documents when a live update brings a new copy of the change', () => {
    refetch.mockClear();
    const { rerender } = render(<DetailModal change={change} onClose={vi.fn()} />);
    expect(refetch).not.toHaveBeenCalled();
    rerender(<DetailModal change={{ ...change, taskStats: { done: 2, total: 2 } }} onClose={vi.fn()} />);
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('shows the error instead of the chain when OpenSpec cannot read the change', () => {
    render(<DetailModal change={{ ...change, artifacts: [], error: 'Invalid .openspec.yaml: schema is required' }} onClose={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('schema is required');
  });

  describe('review', () => {
    const finished: Change = {
      ...change,
      name: 'add-refunds',
      status: 'done',
      schema: 'spec-driven',
      taskStats: { done: 2, total: 2 },
      artifacts: ['proposal', 'specs', 'tasks'].map((id) => ({ id, outputPath: `${id}.md`, status: 'done' as const, requires: [], missingDeps: [] })),
      isPlanningComplete: true,
      attention: { kind: 'review', reason: '2/2 tasks checked, not verified. Review it, then archive' },
    };
    const written = () => {
      detail.documents = [
        { artifactId: 'proposal', files: [{ path: 'proposal.md', content: '## Why\nRefunds are all-or-nothing.\n\n## What Changes\n- Partial refunds\n\n## Impact\nBilling' }] },
        {
          artifactId: 'specs',
          files: [{ path: 'specs/billing/spec.md', content: '## ADDED Requirements\n### Requirement: Partial refund\n#### Scenario: Half\n- **WHEN** x\n## REMOVED Requirements\n### Requirement: Full refund only\n' }],
        },
        { artifactId: 'tasks', files: [{ path: 'tasks.md', content: '- [x] 1.1 api\n- [x] 1.2 ui' }] },
      ];
    };

    it('opens a finished change on the review: goal, spec changes and tasks, and what the checkmarks do not say', () => {
      written();
      render(<DetailModal change={finished} branch="agent/refunds" onClose={vi.fn()} />);
      expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Review');
      expect(screen.getByTestId('review-verdict')).toHaveTextContent('2/2 tasks checked, not verified');
      expect(screen.getByTestId('review-verdict')).toHaveTextContent('does not know whether tests passed');
      expect(screen.getByText('openspec archive add-refunds')).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Goal' })).toHaveTextContent('Refunds are all-or-nothing.');
      expect(screen.getByRole('region', { name: 'Goal' })).not.toHaveTextContent('Billing');
      const specs = screen.getByRole('region', { name: 'Spec changes' });
      expect(specs).toHaveTextContent('1 added, 1 removed');
      expect(specs).toHaveTextContent('Added: Partial refund1 scenario');
      expect(specs).toHaveTextContent('Removed: Full refund only');
      expect(screen.getByRole('region', { name: 'Tasks' })).toHaveTextContent('2/2 checked');
      expect(screen.getAllByText('agent/refunds').length).toBeGreaterThan(0);
    });

    it('opens a change that is under way on its first document, with the review one click away', () => {
      written();
      render(<DetailModal change={{ ...finished, status: 'in_progress', taskStats: { done: 1, total: 2 }, attention: null }} onClose={vi.fn()} />);
      expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Proposal');
      expect(screen.queryByText('openspec archive add-refunds')).not.toBeInTheDocument();
    });

    it('has no review for an archived change', () => {
      written();
      render(<DetailModal change={{ ...finished, name: '2026-08-12-add-refunds', status: 'archived', attention: null }} onClose={vi.fn()} />);
      expect(screen.queryByRole('tab', { name: 'Review' })).not.toBeInTheDocument();
    });
  });
});
