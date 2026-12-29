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
  private running = new Map<string, Animation[]>();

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
    const flights = cards.filter((el) => {
      const was = before.get(el.dataset.cardId!);
      return was && was.stage !== (el.dataset.stage ?? null);
    });
    if (flights.length > MAX_FLIGHTS) return;

    for (const el of cards) {
      const id = el.dataset.cardId!;
      const was = before.get(id);
      this.running.get(id)?.forEach((a) => a.cancel());
      this.running.delete(id);
      const now = el.getBoundingClientRect();
      if (!now.height) continue;
      if (!was) {
        this.track(id, el.animate({ opacity: [0, 1], translate: ['0 -8px', '0 0'] }, { duration: 260, easing: OUT }));
        continue;
      }
      const dx = was.rect.left - now.left;
      const dy = was.rect.top - now.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      if (flights.includes(el)) this.fly(id, el, was.rect, now);
      else this.track(id, el.animate({ translate: [`${dx}px ${dy}px`, '0 0'] }, { duration: 300, easing: OUT }));
    }
  }

  componentWillUnmount() {
    this.running.forEach((list) => list.forEach((a) => a.cancel()));
  }

  private track(id: string, animation: Animation) {
    this.running.set(id, [...(this.running.get(id) ?? []), animation]);
  }

  /**
   * Columns scroll, so a card moving out of one would be cut off at its edge.
   * A copy travels above the page instead; the real card is already in its new
   * place, invisible but clickable, and takes over when the copy arrives.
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
      zIndex: '60',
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
          id,
          el.animate(
            { boxShadow: ['0 0 0 2px var(--ring), 0 0 0 0 transparent', '0 0 0 2px transparent, 0 0 0 0 transparent'] },
            { duration: 900, easing: 'ease-out' }
          )
        );
      },
      () => {}
    );
    this.running.set(id, [hide, travel]);
  }

  render() {
    return (
      <div ref={this.root} className={this.props.className}>
        {this.props.children}
      </div>
    );
  }
}
