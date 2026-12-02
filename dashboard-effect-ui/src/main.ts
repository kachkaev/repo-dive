import "./styles.css";

import { Effect, Layer } from "effect";
import { BrowserHost } from "effect/ui/html";

import { App } from "./app.ts";
import { scrollToHashTarget } from "./app/shared/scroll-to-hash-target.ts";

const rootElement = document.querySelector("#root");
if (!rootElement) {
  throw new Error("Missing #root element");
}

scrollToHashTarget();
Layer.launch(BrowserHost.mount(App, {}, rootElement)).pipe(Effect.runFork);
