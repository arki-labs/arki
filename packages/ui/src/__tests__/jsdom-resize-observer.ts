/** jsdom has no ResizeObserver, and react-resizable-panels needs one to mount. Nothing is laid out in jsdom, so it never reports a size. */
class IdleResizeObserver implements ResizeObserver {
  observe() {
    /* jsdom lays nothing out: no size ever changes. */
  }
  unobserve() {
    /* jsdom lays nothing out: no size ever changes. */
  }
  disconnect() {
    /* Nothing is observed. */
  }
}

globalThis.ResizeObserver ??= IdleResizeObserver;
