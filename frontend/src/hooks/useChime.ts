import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'openspec-sound';
/** Tabs of the board hear of a change at the same time: the first one to ring keeps the others quiet this long. */
const ONE_TAB_MS = 1500;

/** `muted`: switched on, but the browser plays nothing until the first click on the page. */
export type ChimeState = 'off' | 'on' | 'muted';

/** Needs no https, unlike notifications. */
export function chimeAvailable(): boolean {
  return !__DEMO__ && typeof window !== 'undefined' && typeof AudioContext !== 'undefined';
}

function stored(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

let context: AudioContext | null = null;
let rest: ReturnType<typeof setTimeout> | undefined;

/** Let go of the sound card between chimes: a board stays open all day. */
function restAfter(ms: number) {
  clearTimeout(rest);
  rest = setTimeout(() => void context?.suspend().catch(() => {}), ms);
}

/** Start the audio. False when the browser holds it back until someone clicks. */
async function wake(): Promise<boolean> {
  try {
    context ??= new AudioContext();
    clearTimeout(rest);
    // Without a click, resume() neither succeeds nor fails: it waits.
    await Promise.race([context.resume(), new Promise((r) => setTimeout(r, 300))]);
    const awake = context.state === 'running';
    restAfter(awake ? 1000 : 0);
    return awake;
  } catch {
    return false;
  }
}

/** Two soft rising notes. False when the browser did not let them out. */
async function chime(): Promise<boolean> {
  if (!(await wake()) || !context) return false;
  const start = context.currentTime + 0.02;
  for (const [note, at] of [[659.25, 0], [880, 0.14]]) {
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.frequency.value = note;
    volume.gain.setValueAtTime(0.0001, start + at);
    volume.gain.exponentialRampToValueAtTime(0.2, start + at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.5);
    tone.connect(volume).connect(context.destination);
    tone.start(start + at);
    tone.stop(start + at + 0.55);
  }
  restAfter(1000);
  return true;
}

/** Run `ring` in one tab only. Browsers offer locks on https and localhost; elsewhere every tab rings. */
async function inOneTab(ring: () => Promise<void>) {
  if (!navigator.locks) return ring();
  await navigator.locks.request('openspec-ui-chime', { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    await ring();
    await new Promise((r) => setTimeout(r, ONE_TAB_MS));
  });
}

/** A short sound for the moments the board would notify about. Off until switched on. */
export function useChime() {
  const available = chimeAvailable();
  const [state, setState] = useState<ChimeState>(() => (available && stored() ? 'muted' : 'off'));

  // After a reload the browser holds sound back until the first click or key: find out, and wait for one.
  useEffect(() => {
    if (state !== 'muted') return;
    let current = true;
    const unlock = () =>
      void wake().then((awake) => {
        if (awake && current) setState((s) => (s === 'muted' ? 'on' : s));
      });
    unlock();
    window.addEventListener('click', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      current = false;
      window.removeEventListener('click', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [state]);

  // Turned on or off in another tab of the board: follow it.
  useEffect(() => {
    if (!available) return;
    const follow = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) setState(event.newValue === 'true' ? 'muted' : 'off');
    };
    window.addEventListener('storage', follow);
    return () => window.removeEventListener('storage', follow);
  }, [available]);

  const play = useCallback(() => void chime(), []);

  const toggle = useCallback(() => {
    const on = state === 'off';
    try {
      localStorage.setItem(STORAGE_KEY, String(on));
    } catch {
      // Storage blocked: the choice lasts for this visit.
    }
    if (!on) return setState('off');
    // Hearing it once says what was switched on.
    setState('on');
    void chime().then((heard) => {
      if (!heard) setState((s) => (s === 'on' ? 'muted' : s));
    });
  }, [state]);

  const ring = useCallback(() => {
    if (state === 'off') return;
    void inOneTab(async () => {
      if (!(await chime())) setState((s) => (s === 'on' ? 'muted' : s));
    }).catch(() => {});
  }, [state]);

  return { available, state, toggle, play, ring };
}
