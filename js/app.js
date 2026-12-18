import { DeskPage } from "./desk-page.js";

/**
 * Shared singleton page controller imported identically by index.html, site.js, and site-actions.js.
 */
export class App {
  static page = new DeskPage(typeof document !== "undefined" ? document : null);

  static start() {
    if (typeof document !== "undefined") {
      App.page.mount();
    }
  }
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => App.start());
  } else {
    App.start();
  }
}
