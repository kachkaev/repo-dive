// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test } from "@effect/vitest";
import { vi } from "vitest";

import { scrollToHashTarget } from "./scroll-to-hash-target.ts";

/** MutationObserver callbacks run as a microtask after the change. */
const flushMutations = () => new Promise((resolve) => setTimeout(resolve, 0));

const addSection = (id: string) => {
  const heading = document.createElement("h2");
  heading.id = id;
  document.body.append(heading);
  return heading;
};

/** How far down the target sits in the page, were it tall enough. */
const targetY = 1000;
const viewportHeight = 800;

/**
 * happy-dom lays nothing out, so the page's height is whatever a test says it
 * is, and a jump goes as far towards the target as that height lets it.
 */
const page = { height: 5000 };
const scrollIntoView = vi.fn<
  (options?: boolean | ScrollIntoViewOptions) => void
>(() => {
  globalThis.scrollTo(0, Math.min(targetY, page.height - viewportHeight));
});

beforeEach(() => {
  page.height = 5000;
  scrollIntoView.mockClear();
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(
    scrollIntoView,
  );
  vi.spyOn(document.documentElement, "scrollHeight", "get").mockImplementation(
    () => page.height,
  );
  vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(
    viewportHeight,
  );
});

afterEach(() => {
  document.body.replaceChildren();
  globalThis.location.hash = "";
  globalThis.scrollTo(0, 0);
  vi.restoreAllMocks();
});

test("scrolls to the section the fragment names once it is drawn", async () => {
  globalThis.location.hash = "#commits-per-month";
  scrollToHashTarget();
  addSection("lines-of-code");
  await flushMutations();
  expect(scrollIntoView).not.toHaveBeenCalled();

  const target = addSection("commits-per-month");
  await flushMutations();
  expect(scrollIntoView).toHaveBeenCalledOnce();
  expect(scrollIntoView.mock.contexts[0]).toBe(target);
  expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "instant" });

  // Once the heading is in place, later changes leave the page alone.
  addSection("churn-per-month");
  await flushMutations();
  expect(scrollIntoView).toHaveBeenCalledOnce();
});

test("jumps again while the page is too short to lift the heading", async () => {
  globalThis.location.hash = "#contributors";
  scrollToHashTarget();
  page.height = 1200;
  addSection("contributors");
  await flushMutations();
  expect(globalThis.scrollY).toBe(400);

  page.height = 1500;
  addSection("footer");
  await flushMutations();
  expect(globalThis.scrollY).toBe(700);

  page.height = 2500;
  addSection("more");
  await flushMutations();
  expect(globalThis.scrollY).toBe(targetY);
  addSection("even-more");
  await flushMutations();
  expect(scrollIntoView).toHaveBeenCalledTimes(3);
});

test("scrolls right away to a section already on the page", () => {
  globalThis.location.hash = "#contributors";
  addSection("contributors");
  scrollToHashTarget();
  expect(scrollIntoView).toHaveBeenCalledOnce();
});

test("decodes the fragment", async () => {
  globalThis.location.hash = "#caf%C3%A9";
  scrollToHashTarget();
  addSection("café");
  await flushMutations();
  expect(scrollIntoView).toHaveBeenCalledOnce();
});

test("stays put once the reader scrolls before the section arrives", async () => {
  globalThis.location.hash = "#contributors";
  scrollToHashTarget();
  globalThis.scrollTo(0, 500);
  addSection("contributors");
  await flushMutations();
  expect(scrollIntoView).not.toHaveBeenCalled();
});

test("stays put once the reader scrolls after a jump cut short", async () => {
  globalThis.location.hash = "#contributors";
  scrollToHashTarget();
  page.height = 1200;
  addSection("contributors");
  await flushMutations();
  globalThis.scrollTo(0, 100);
  page.height = 5000;
  addSection("more");
  await flushMutations();
  expect(scrollIntoView).toHaveBeenCalledOnce();
});

test("stays put once the reader clicks, even without scrolling", async () => {
  globalThis.location.hash = "#contributors";
  scrollToHashTarget();
  page.height = 1200;
  addSection("contributors");
  await flushMutations();
  globalThis.dispatchEvent(new PointerEvent("pointerdown"));
  page.height = 5000;
  addSection("more-bars");
  await flushMutations();
  expect(scrollIntoView).toHaveBeenCalledOnce();
});

test("does nothing without a usable fragment", async () => {
  for (const hash of ["", "#", "#%E0"]) {
    globalThis.location.hash = hash;
    scrollToHashTarget();
  }
  addSection("");
  await flushMutations();
  expect(scrollIntoView).not.toHaveBeenCalled();
});
