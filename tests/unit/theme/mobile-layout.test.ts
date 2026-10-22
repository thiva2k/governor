import fs from "node:fs";
import { describe, expect, it } from "vitest";

const styles = fs.readFileSync("src/app/globals.css", "utf8");
const recurringPage = fs.readFileSync("src/app/(app)/recurring/page.tsx", "utf8");

function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return styles.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`))?.[1] ?? "";
}

describe("mobile layout safeguards", () => {
  it("centers the app main column with the former utility spacing", () => {
    const main = rule(".app-main");
    expect(main).toMatch(/display:\s*flex/);
    expect(main).toMatch(/flex-direction:\s*column/);
    expect(main).toMatch(/margin-inline:\s*auto/);
    expect(main).toMatch(/max-width:\s*72rem/);
    expect(main).toMatch(/min-height:\s*100%/);
    expect(main).toMatch(/padding:\s*1\.5rem 1rem/);
    expect(main).toMatch(/width:\s*100%/);
    expect(styles).toMatch(/@media\s*\(min-width:\s*640px\)\s*\{[\s\S]*?\.app-main\s*\{[\s\S]*?padding-inline:\s*1\.5rem/);
    expect(styles).toMatch(/@media\s*\(min-width:\s*1024px\)\s*\{[\s\S]*?\.app-main\s*\{[\s\S]*?padding-inline:\s*2rem/);
  });

  it("keeps iOS text at the intended scale and protects the standalone top safe area", () => {
    expect(styles).toMatch(/-webkit-text-size-adjust:\s*100%/);
    expect(rule(".app-shell")).toMatch(/padding-top:\s*env\(safe-area-inset-top\)/);
    expect(rule(".app-shell")).toMatch(/background:\s*var\(--background\)/);
  });

  it("gives the icon navigation deliberate mobile targets and an active rule", () => {
    expect(rule(".bottom-nav-item,\n.bottom-nav-add")).toMatch(/min-height:\s*3rem/);
    expect(styles).toMatch(/\.bottom-nav-item\.is-active::before\s*\{[\s\S]*height:\s*1px/);
    expect(rule(".bottom-nav-symbol")).toMatch(/height:\s*1\.25rem/);
    expect(rule(".bottom-nav-add .bottom-nav-symbol")).toMatch(/border-radius:\s*9999px/);
  });

  it("defines bounded reveals and completely removes them for reduced motion", () => {
    expect(styles).toContain("@keyframes screen-reveal");
    expect(styles).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*animation:\s*none\s*!important/);
    expect(styles).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*transform:\s*none\s*!important/);
  });

  it("wraps long values and keeps the bottom navigation labels on one line", () => {
    expect(styles).toMatch(/overflow-wrap:\s*anywhere/);
    for (const selector of [".budget-row > p", ".fact-grid strong", ".money-inline", ".transaction-list data", ".account-list data"]) {
      expect(styles).toContain(`${selector},`);
    }
    expect(styles).toMatch(/\.budget-row\s*>\s*p,[\s\S]*min-width:\s*0[\s\S]*overflow-wrap:\s*anywhere/);
    expect(styles).toMatch(/\.compact-list\s+span,\s*\.compact-list\s+strong,[\s\S]*min-width:\s*0[\s\S]*overflow-wrap:\s*anywhere/);
    expect(styles).toMatch(/\.bottom-nav-item,\s*\.bottom-nav-add\s*\{[\s\S]*white-space:\s*nowrap/);
    expect(styles).toMatch(/\.bottom-nav-item,\s*\.bottom-nav-add\s*\{[\s\S]*text-overflow:\s*ellipsis/);
  });

  it("collapses dense two-column content at narrow phone widths", () => {
    const narrowPhone = styles.match(/@media\s*\(max-width:\s*28rem\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(narrowPhone).toMatch(/\.fact-grid,/);
    expect(narrowPhone).toMatch(/grid-template-columns:\s*1fr/);
    expect(narrowPhone).toMatch(/\.form-grid\s*\{[\s\S]*grid-template-columns:\s*1fr/);
    expect(narrowPhone).toMatch(/\.budget-row\s*\{[\s\S]*grid-template-columns:\s*1fr/);
  });

  it("gives forms and choice controls mobile-sized spacing", () => {
    expect(styles).toMatch(/\.entry-form,\s*\.compact-form,\s*\.inline-form\s*\{[\s\S]*display:\s*grid/);
    expect(styles).toMatch(/input:not\(\[type="radio"\]\):not\(\[type="checkbox"\]\),\s*select,\s*textarea\s*\{[\s\S]*min-width:\s*0[\s\S]*width:\s*100%/);
    expect(styles).toMatch(/input\[type="radio"\],\s*input\[type="checkbox"\]\s*\{[\s\S]*min-height:\s*1\.25rem/);
    expect(styles).toMatch(/input\[type="radio"\],\s*input\[type="checkbox"\]\s*\{[\s\S]*padding:\s*0/);
  });

  it("gives form-bearing dense rows their own full-width row", () => {
    expect(styles).toMatch(/\.compact-list\s*>\s*li:has\(>\s*form\),\s*\.transaction-list\s*>\s*li:has\(>\s*form\),\s*\.recurring-list\s*>\s*li:has\(>\s*form\)\s*\{[\s\S]*display:\s*grid[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto/);
    expect(styles).toMatch(/\.compact-list\s*>\s*li:has\(>\s*form\)\s*>\s*form,\s*\.transaction-list\s*>\s*li:has\(>\s*form\)\s*>\s*form,\s*\.recurring-list\s*>\s*li:has\(>\s*form\)\s*>\s*form\s*\{[\s\S]*grid-column:\s*1\s*\/\s*-1[\s\S]*width:\s*100%/);
  });

  it("keeps recurring occurrence details and controls in direct full-width item rows", () => {
    const itemMarkup = recurringPage.match(/<li key=\{item\.id\}>([\s\S]*?)<\/li>/)?.[1] ?? "";
    const summaryMarkup = itemMarkup.match(/<div>([\s\S]*?)<\/div>/)?.[1] ?? "";

    expect(summaryMarkup).not.toContain("item.occurrences.map");
    expect(itemMarkup).toMatch(/\{item\.occurrences\.map\(\(occurrence\) => <section className="recurring-occurrence" key=\{occurrence\.id\}>[\s\S]*?<small>\{formatColomboDate\(occurrence\.dueDate\)\} · \{occurrence\.state\}<\/small>[\s\S]*?<RecurringOccurrenceForm[\s\S]*?\/>[\s\S]*?<\/section>\)\}/);
    expect(styles).toMatch(/\.recurring-list\s*>\s*li\s*>\s*\.recurring-occurrence\s*\{[\s\S]*grid-column:\s*1\s*\/\s*-1/);
  });
});
