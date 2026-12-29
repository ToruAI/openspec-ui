import { describe, it, expect } from 'vitest';
import type { Change } from '../types';
import { attentionKinds, newlyWaiting } from './useNotifications';

const change = (id: string, kind: 'review' | 'ready' | null, status: Change['status'] = 'done'): Change =>
  ({ id, name: id, sourceId: 'web', status, attention: kind ? { kind, reason: 'r' } : null }) as Change;

describe('notifications', () => {
  it('tell about a change only when it starts to wait, or waits for a new reason', () => {
    const seen = attentionKinds([change('a', null), change('b', 'ready'), change('c', 'review')]);
    const news = newlyWaiting(seen, [
      change('a', 'review'), // just finished
      change('b', 'ready'), // still waiting for a start: said already
      change('c', 'review'),
      change('d', 'ready'), // new on the board
      change('e', null),
    ]);
    expect(news.map((c) => c.id)).toEqual(['a', 'd']);
  });

  it('stay quiet about archived changes and say it again when the reason changes', () => {
    const seen = attentionKinds([change('a', 'ready'), change('b', 'review')]);
    const news = newlyWaiting(seen, [change('a', 'review'), change('b', 'review', 'archived')]);
    expect(news.map((c) => c.id)).toEqual(['a']);
  });
});
