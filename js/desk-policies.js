/**
 * Reads policies.html as the single source of truth so published HTML policies and agent answers never drift.
 */
export class DeskPolicies {
  static URL = new URL("../policies.html", import.meta.url).href;

  static async read() {
    if (typeof DOMParser === "undefined") {
      throw new Error("DeskPolicies.read() requires a browser DOMParser to parse policies.html.");
    }
    const response = await fetch(DeskPolicies.URL);
    if (!response.ok) {
      throw new Error(`Could not read risk policies (${response.status}).`);
    }
    const html = await response.text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    const sections = [];
    for (const sec of doc.querySelectorAll("main section")) {
      const heading = sec.querySelector("h2")?.textContent?.trim() || "";
      const paragraphs = Array.from(sec.querySelectorAll("p"), (p) => p.textContent.trim()).filter(Boolean);
      const rows = Array.from(sec.querySelectorAll("tbody tr"), (tr) =>
        Array.from(tr.querySelectorAll("td"), (td) => td.textContent.trim()),
      );
      sections.push({ heading, paragraphs, rows });
    }
    return { source: "policies.html", sections };
  }
}
