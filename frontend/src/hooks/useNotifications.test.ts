import { describe, it, expect, vi } from 'vitest';
import type { Change, Source } from '../types';
import { attentionKinds, newlyWaiting } from './useNotifications';

const WEB: Source[] = [{ id: 'web', name: 'web', path: '/code/web/openspec', valid: true }];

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

describe('useNotifications', () => {
  it('takes the first good load as the baseline and tells many arrivals in one notification', async () => {
    const { renderHook, act } = await import('@testing-library/react');
    const { useNotifications } = await import('./useNotifications');
    const shown: string[] = [];
    class FakeNotification {
      static permission = 'granted';
      static requestPermission = async () => 'granted';
      onclick: (() => void) | null = null;
      constructor(title: string) {
        shown.push(title);
      }
      close() {}
    }
    Object.defineProperty(window, 'Notification', { value: FakeNotification, configurable: true });
    localStorage.setItem('openspec-notify', 'true');
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const onNews = vi.fn();
    const options = (changes: Change[], ready: boolean) => ({ changes, sources: WEB, ready, whereOf: () => 'web', onOpen: () => {}, onNews });

    const hook = renderHook((props) => useNotifications(props), { initialProps: options([], false) });
    expect(hook.result.current.state).toBe('on');
    // The first load failed: nothing is a baseline yet, and nothing is news.
    hook.rerender(options([], false));
    hook.rerender(options([change('a', 'review'), change('b', 'ready')], true));
    expect(shown).toEqual([]);
    hook.rerender(options([change('a', 'review'), change('b', 'ready'), change('c', 'review')], true));
    expect(shown).toEqual(['c: review']);
    hook.rerender(options(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => change(id, 'review')), true));
    // d, e, f and g are new, and b now waits for a different reason: five at once, told together.
    expect(shown).toEqual(['c: review', '5 changes need you']);
    expect(onNews).toHaveBeenCalledTimes(2);
    // Looking at the board: the queue shows it, no notification.
    focus.mockReturnValue(true);
    hook.rerender(options(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => change(id, 'review')), true));
    expect(shown).toHaveLength(2);
    await act(async () => hook.result.current.toggle());
    expect(hook.result.current.state).toBe('off');
    expect(localStorage.getItem('openspec-notify')).toBe('false');
    // Looking elsewhere with notifications off: the sound may still be on.
    expect(onNews).toHaveBeenCalledTimes(2);
    focus.mockReturnValue(false);
    hook.rerender(options(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((id) => change(id, 'review')), true));
    expect(onNews).toHaveBeenCalledTimes(3);
    expect(shown).toHaveLength(2);
    focus.mockRestore();
  });

  it('is quiet about what already waits in a repo found while the board runs', async () => {
    const { renderHook } = await import('@testing-library/react');
    const { useNotifications } = await import('./useNotifications');
    const shown: string[] = [];
    class FakeNotification {
      static permission = 'granted';
      onclick: (() => void) | null = null;
      constructor(title: string) {
        shown.push(title);
      }
      close() {}
    }
    Object.defineProperty(window, 'Notification', { value: FakeNotification, configurable: true });
    localStorage.setItem('openspec-notify', 'true');
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const source = (id: string, of?: string): Source => ({
      id, name: id, path: `/code/${id}/openspec`, valid: true, ...(of ? { worktree: { of, branch: 'fix' } } : {}),
    });
    const at = (sourceId: string, name: string) => ({ ...change(name, 'review'), id: `${sourceId}/${name}`, sourceId });
    const options = (changes: Change[], sources: Source[]) => ({ changes, sources, ready: true, whereOf: () => '', onOpen: () => {} });

    const hook = renderHook((props) => useNotifications(props), { initialProps: options([], WEB) });
    const api = [...WEB, source('api')];
    hook.rerender(options([at('api', 'old')], api));
    expect(shown).toEqual([]);
    // From now on the repo is known: what finishes there is news.
    hook.rerender(options([at('api', 'old'), at('api', 'new')], api));
    expect(shown).toEqual(['new: review']);
    // A worktree's change listed before the worktree itself is told once the worktree is known.
    const changes = [at('api', 'old'), at('api', 'new'), at('api@fix', 'late')];
    hook.rerender(options(changes, api));
    expect(shown).toHaveLength(1);
    hook.rerender(options(changes, [...api, source('api@fix', 'api')]));
    expect(shown).toEqual(['new: review', 'late: review']);
    focus.mockRestore();
  });
});
