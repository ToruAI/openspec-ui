// Runs in every page before the app does. It records what a test cannot read from the
// screen, and plays the parts of the desktop a headless browser does not have.
(() => {
  // The page under test always has focus; `__away` plays the person looking at another window.
  Document.prototype.hasFocus = () => window.__away !== true;

  // Headless browsers show no notifications: record what the page asks for instead.
  window.__notes = [];
  class FakeNotification {
    static permission = 'default';
    static requestPermission() {
      FakeNotification.permission = 'granted';
      return Promise.resolve('granted');
    }
    constructor(title, options) {
      window.__notes.push({ title, body: options?.body ?? '' });
    }
    close() {}
  }
  window.Notification = FakeNotification;

  // The browser's own rules for sound apply; count the notes that really start.
  window.__tones = 0;
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (...args) {
    if (this.context.state === 'running') window.__tones += 1;
    return start.apply(this, args);
  };

  // Count the copies of cards that travel between columns, and time the last one.
  window.__flights = 0;
  window.__flightMs = null;
  new MutationObserver((records) => {
    for (const r of records) {
      for (const n of r.addedNodes) {
        if (n.nodeType !== 1 || !n.hasAttribute('data-card-flight')) continue;
        window.__flights += 1;
        n.__born = performance.now();
      }
      for (const n of r.removedNodes) {
        if (n.nodeType === 1 && n.hasAttribute('data-card-flight')) window.__flightMs = performance.now() - n.__born;
      }
    }
  }).observe(document, { childList: true, subtree: true });

  // Errors survive a reload, so the check at the end of a test sees all of them.
  const report = (message) => {
    const all = JSON.parse(sessionStorage.getItem('__errors') ?? '[]');
    sessionStorage.setItem('__errors', JSON.stringify([...all, String(message)]));
  };
  const consoleError = console.error;
  console.error = (...args) => {
    report(args.map(String).join(' '));
    consoleError.apply(console, args);
  };
  // Capture: a script, style or image that does not load does not bubble.
  window.addEventListener('error', (e) => report(e.message ?? `not loaded: ${e.target?.src ?? e.target?.href}`), true);
  window.addEventListener('unhandledrejection', (e) => report(`unhandled: ${e.reason}`));
})();
