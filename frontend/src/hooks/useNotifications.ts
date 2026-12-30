import { useCallback, useEffect, useRef, useState } from 'react';
import type { AttentionKind, Change, Source } from '../types';
import { ATTENTION, attentionDetail, repoIdOf, repoSources } from '@/lib/board';

const STORAGE_KEY = 'openspec-notify';
/** More than this at once is told in one notification. */
const MAX_SEPARATE = 3;

export type NotifyState = 'off' | 'on' | 'blocked';

/** Changes that started to wait, or wait for a different reason, since `seen` was taken. */
export function newlyWaiting(seen: Map<string, AttentionKind | null>, changes: Change[]): Change[] {
  return changes.filter((c) => {
    const kind = c.status === 'archived' ? null : (c.attention?.kind ?? null);
    return kind !== null && seen.get(c.id) !== kind;
  });
}

export function attentionKinds(changes: Change[]): Map<string, AttentionKind | null> {
  return new Map(changes.map((c) => [c.id, c.status === 'archived' ? null : (c.attention?.kind ?? null)]));
}

/** Browsers only offer notifications on https and localhost, so not on a phone over plain http. */
export function notificationsAvailable(): boolean {
  return !__DEMO__ && typeof window !== 'undefined' && typeof Notification !== 'undefined' && window.isSecureContext !== false;
}

function stored(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

interface Options {
  changes: Change[];
  /** Every repo and worktree on the board, loaded together with `changes` */
  sources: Source[];
  /** False until a list has loaded, and while loading fails: what waits at the first good load is the baseline, not news */
  ready: boolean;
  /** Where the change lives, for the notification text */
  whereOf: (change: Change) => string;
  onOpen: (change: Change) => void;
  /** Called once for each batch of news, whether or not notifications are on */
  onNews?: () => void;
}

/**
 * Tells the person when a change starts to need them, while they look at
 * another tab or window. Off until switched on; permission is asked on that click.
 */
export function useNotifications({ changes, sources, ready, whereOf, onOpen, onNews }: Options) {
  const available = notificationsAvailable();
  const [state, setState] = useState<NotifyState>(() => {
    if (!available) return 'off';
    if (Notification.permission === 'denied') return stored() ? 'blocked' : 'off';
    return stored() && Notification.permission === 'granted' ? 'on' : 'off';
  });
  const seen = useRef<{ kinds: Map<string, AttentionKind | null>; repos: Set<string> } | null>(null);
  const latest = useRef({ whereOf, onOpen, onNews });
  useEffect(() => {
    latest.current = { whereOf, onOpen, onNews };
  });

  useEffect(() => {
    if (!ready) return;
    const before = seen.current;
    // A change can arrive a moment before its repo or worktree: leave it for the next look.
    const listed = changes.filter((c) => sources.some((s) => s.id === c.sourceId));
    seen.current = { kinds: attentionKinds(listed), repos: new Set(repoSources(sources).map((s) => s.id)) };
    if (!before) return;
    // Someone looking at the board sees the queue change: a notification is for when they look elsewhere.
    if (document.hasFocus()) return;
    // What already waits in a repo that has just been found is that repo's baseline, not news.
    const news = newlyWaiting(before.kinds, listed).filter((c) => before.repos.has(repoIdOf(sources, c.sourceId)));
    if (news.length === 0) return;
    latest.current.onNews?.();
    if (state !== 'on' || !available) return;
    try {
      // One each while they are few; one for all when many arrive together, so none is dropped.
      if (news.length > MAX_SEPARATE) {
        const names = news.map((c) => c.name);
        const note = new Notification(`${news.length} changes need you`, {
          body: `${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}`,
          tag: 'openspec-ui-many',
        });
        note.onclick = () => {
          window.focus();
          note.close();
        };
        return;
      }
      for (const change of news) {
        const meta = ATTENTION[change.attention!.kind];
        // The same tag from two open tabs of the board replaces, instead of doubling.
        const note = new Notification(`${change.name}: ${meta.label.toLowerCase()}`, {
          body: `${attentionDetail(change)} · ${latest.current.whereOf(change)}`,
          tag: change.id,
        });
        note.onclick = () => {
          window.focus();
          latest.current.onOpen(change);
          note.close();
        };
      }
    } catch {
      // Some browsers only allow notifications from a service worker: the queue still shows it.
    }
  }, [changes, sources, ready, state, available]);

  // Turned on or off in another tab of the board: follow it.
  useEffect(() => {
    if (!available) return;
    const follow = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      setState(event.newValue === 'true' && Notification.permission === 'granted' ? 'on' : 'off');
    };
    window.addEventListener('storage', follow);
    return () => window.removeEventListener('storage', follow);
  }, [available]);

  const toggle = useCallback(async () => {
    if (!available) return;
    const save = (on: boolean) => {
      try {
        localStorage.setItem(STORAGE_KEY, String(on));
      } catch {
        // Storage blocked: the choice lasts for this visit.
      }
    };
    if (state === 'on') {
      save(false);
      setState('off');
      return;
    }
    let permission = Notification.permission;
    if (permission === 'default') {
      try {
        permission = await Notification.requestPermission();
      } catch {
        permission = 'denied';
      }
    }
    save(permission === 'granted');
    setState(permission === 'granted' ? 'on' : permission === 'denied' ? 'blocked' : 'off');
  }, [available, state]);

  return { available, state, toggle };
}
