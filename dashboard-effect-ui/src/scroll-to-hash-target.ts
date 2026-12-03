/**
 * Input that shows the reader has taken over, even where it does not move the
 * page: a click on a control, a key, a wheel or a touch at the bottom of the
 * page.
 */
const takeoverEvents = ["pointerdown", "keydown", "wheel", "touchstart"];

/**
 * Brings the section a link points to (`…/#commits-per-month`) into view once
 * the report has drawn it. The browser looks for a fragment's target only
 * while the page loads, and the report reveals its sections one per frame
 * after that, so on its own a link to anything but the top would land on the
 * top.
 *
 * A heading usually arrives before anything below it, when the page does not
 * yet reach far enough down to lift it to the top: the scroll stops at the
 * bottom of the page. So the jump repeats on every change to the page until
 * it stops short of the bottom, with the heading where its `scroll-margin-top`
 * puts it — or until the reader moves the page or touches it at all: they
 * have moved on, and a late jump would yank the page from under them, say as
 * a filter they clicked makes the page taller. A fragment that names no
 * section keeps waiting until then, at the cost of one lookup per DOM change.
 *
 * Each jump is instant, as the browser's own is on load: a smooth scroll down
 * a page that is still being drawn reads as a glitch.
 */
export function scrollToHashTarget(): void {
  let selector: string;
  try {
    const id = decodeURIComponent(globalThis.location.hash.slice(1));
    if (id === "") {
      return;
    }
    selector = `#${CSS.escape(id)}`;
  } catch {
    // A malformed escape (`#%E0`) can name no section.
    return;
  }

  // Where this code last left the page: anything else moved it since.
  let scrolledTo = globalThis.scrollY;
  const scrollToTarget = (): boolean => {
    if (Math.abs(globalThis.scrollY - scrolledTo) > 1) {
      return true;
    }
    const target = document.querySelector(selector);
    if (!target) {
      return false;
    }
    target.scrollIntoView({ behavior: "instant" });
    scrolledTo = globalThis.scrollY;
    // Short of the bottom of the page, nothing cut the scroll short: the
    // heading is in place, and content arriving below will not move it.
    const { scrollHeight, clientHeight } = document.documentElement;
    return scrollHeight - clientHeight - scrolledTo > 1;
  };

  if (scrollToTarget()) {
    return;
  }
  const takeover = new AbortController();
  const observer = new MutationObserver(() => {
    if (scrollToTarget()) {
      takeover.abort();
    }
  });
  takeover.signal.addEventListener("abort", () => {
    observer.disconnect();
  });
  for (const type of takeoverEvents) {
    globalThis.addEventListener(
      type,
      () => {
        takeover.abort();
      },
      { capture: true, passive: true, signal: takeover.signal },
    );
  }
  observer.observe(document.body, { childList: true, subtree: true });
}
