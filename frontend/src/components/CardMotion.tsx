import { Component, createRef } from 'react';
import type { ReactNode } from 'react';

interface Seen {
  rect: DOMRect;
  stage: string | null;
}

interface CardMotionProps {
  /** Changes identity when new data arrived from the server. Only then do cards move. */
  data: unknown;
  children: ReactNode;
  className?: string;
}

const OUT = 'cubic-bezier(.22,1,.36,1)';
/** More than this at once is a filter or a different board, not work moving. */
const MAX_FLIGHTS = 8;

function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Makes a live update readable: a card that changed column travels there from
 * where it was, and the cards around it close the gap, instead of everything
 * jumping. The data is already in place when the motion starts; the motion
 * only shows what changed. Nothing moves for search, sort or filter, on the
 * first load, or when the reader prefers reduced motion.
 *
 * Cards opt in with `data-card-id` (and `data-stage`). A class component
 * because the positions must be read just before React touches the DOM.
 */
export class CardMotion extends Component<CardMotionProps> {
  private root = createRef<HTMLDivElement>();
  /** Slides and fades on the cards themselves, by card id. */
  private running = new Map<string, Animation[]>();
  /** Travels between columns, by card id: the hidden card and its travelling copy. */
  private flying = new Map<string, Animation[]>();

  private cards(): HTMLElement[] {
    return Array.from(this.root.current?.querySelectorAll<HTMLElement>('[data-card-id]') ?? []);
  }

  getSnapshotBeforeUpdate(prev: CardMotionProps): Map<string, Seen> | null {
    if (prev.data === this.props.data || reducedMotion()) return null;
    const seen = new Map<string, Seen>();
    for (const el of this.cards()) {
      seen.set(el.dataset.cardId!, { rect: el.getBoundingClientRect(), stage: el.dataset.stage ?? null });
    }
    return seen;
  }

  componentDidUpdate(_prev: CardMotionProps, _state: unknown, before: Map<string, Seen> | null) {
    if (!before || before.size === 0) return;
    const cards = this.cards().filter((el) => typeof el.animate === 'function');
    const present = new Set(cards.map((el) => el.dataset.cardId!));
    // A card that left the board takes its motion with it.
    for (const map of [this.running, this.flying]) {
      for (const [id, list] of map) if (!present.has(id)) this.cancel(map, id, list);
    }
    const flights = cards.filter((el) => {
      const was = before.get(el.dataset.cardId!);
      return was && was.stage !== (el.dataset.stage ?? null);
    });
    if (flights.length > MAX_FLIGHTS) return;
    const frame = this.root.current!.getBoundingClientRect();
    const inView = (r: DOMRect) => r.bottom > frame.top && r.top < frame.bottom && r.right > frame.left && r.left < frame.right;

    for (const el of cards) {
      const id = el.dataset.cardId!;
      const was = before.get(id);
      // A slide in progress continues from where the card is on screen now.
      this.cancel(this.running, id);
      const now = el.getBoundingClientRect();
      if (!now.height) continue;
      if (!was) {
        this.track(this.running, id, el.animate({ opacity: [0, 1], translate: ['0 -8px', '0 0'] }, { duration: 260, easing: OUT }));
        continue;
      }
      const dx = was.rect.left - now.left;
      const dy = was.rect.top - now.top;
      // Nothing moved for this card: a travel that is under way goes on undisturbed.
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      this.cancel(this.flying, id);
      // A card scrolled out of sight would travel across the header or the footer.
      if (flights.includes(el) && inView(was.rect) && inView(now)) this.fly(id, el, was.rect, now);
      else if (flights.includes(el)) this.track(this.running, id, el.animate({ opacity: [0, 1] }, { duration: 260, easing: OUT }));
      else this.track(this.running, id, el.animate({ translate: [`${dx}px ${dy}px`, '0 0'] }, { duration: 300, easing: OUT }));
    }
  }

  componentWillUnmount() {
    this.stopFlights();
    for (const [id, list] of this.running) this.cancel(this.running, id, list);
  }

  private cancel(map: Map<string, Animation[]>, id: string, list = map.get(id)) {
    map.delete(id);
    list?.forEach((a) => a.cancel());
  }

  /** Remember a running animation so a newer update can cut it short; forget it when it ends. */
  private track(map: Map<string, Animation[]>, id: string, animation: Animation) {
    map.set(id, [...(map.get(id) ?? []), animation]);
    const forget = () => {
      const left = (map.get(id) ?? []).filter((a) => a !== animation);
      if (left.length > 0) map.set(id, left);
      else map.delete(id);
      if (map === this.flying && map.size === 0) this.watchScrolling(false);
    };
    animation.finished.then(forget, forget);
  }

  /**
   * The travelling copy is pinned to the window while the real card scrolls
   * with its column: once the person scrolls, the copy would land in the wrong
   * place, so the travel ends and the real card shows where it is.
   */
  private stopFlights = () => {
    for (const [id, list] of this.flying) this.cancel(this.flying, id, list);
    this.watchScrolling(false);
  };

  /**
   * Columns scroll, so a card moving out of one would be cut off at its edge.
   * A copy travels above the board instead (and below the header and any open
   * dialog); the real card is already in its new place, invisible but
   * clickable, and takes over when the copy arrives.
   */
  private fly(id: string, el: HTMLElement, from: DOMRect, to: DOMRect) {
    const ghost = el.cloneNode(true) as HTMLElement;
    ghost.removeAttribute('data-card-id');
    ghost.setAttribute('data-card-flight', '');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    Object.assign(ghost.style, {
      position: 'fixed',
      left: `${to.left}px`,
      top: `${to.top}px`,
      width: `${to.width}px`,
      height: `${to.height}px`,
      margin: '0',
      zIndex: '30',
      pointerEvents: 'none',
      boxShadow: '0 18px 40px -12px rgb(0 0 0 / 0.35)',
    });
    document.body.appendChild(ghost);
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    const tilt = Math.max(-3, Math.min(3, dx / 120));
    const duration = 400;
    const hide = el.animate({ opacity: [0, 0] }, { duration, fill: 'none' });
    const travel = ghost.animate(
      [
        { translate: `${dx}px ${dy}px`, rotate: '0deg', scale: 1 },
        { translate: `${dx * 0.45}px ${dy * 0.45 - 10}px`, rotate: `${tilt}deg`, scale: 1.03, offset: 0.45 },
        { translate: '0 0', rotate: '0deg', scale: 1 },
      ],
      { duration, easing: OUT }
    );
    const done = () => ghost.remove();
    travel.finished.then(done, done);
    hide.finished.then(
      () => {
        if (!el.isConnected) return;
        this.track(
          this.running,
          id,
          el.animate(
            { boxShadow: ['0 0 0 2px var(--ring), 0 0 0 0 transparent', '0 0 0 2px transparent, 0 0 0 0 transparent'] },
            { duration: 900, easing: 'ease-out' }
          )
        );
      },
      () => {}
    );
    this.track(this.flying, id, hide);
    this.track(this.flying, id, travel);
    this.watchScrolling(true);
  }

  /**
   * Whether the person scrolls is read from the wheel and from touch, not from `scroll` events:
   * a column that just lost a card gets shorter than its scroll position, the browser moves it
   * back by itself and reports that as scrolling too, which would end every travel out of a
   * scrolled column.
   */
  private watchScrolling(on: boolean) {
    for (const type of ['wheel', 'touchmove'] as const) {
      if (on) window.addEventListener(type, this.stopFlights, { capture: true, passive: true });
      else window.removeEventListener(type, this.stopFlights, { capture: true });
    }
  }

  render() {
    return (
      <div ref={this.root} className={this.props.className}>
        {this.props.children}
      </div>
    );
  }
}
