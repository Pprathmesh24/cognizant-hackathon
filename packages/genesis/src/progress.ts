/** What is being done right now, from the runtime's own events. Nothing is shown that has not begun, and it goes as soon as it has ended. */
const DOING: Array<[RegExp, string]> = [
  [/^(?:get|read|list|show|look_up|lookup|find|search|recall|fetch)_/, "Looking up"], [/^(?:check|verify|compare|test)_/, "Checking"], [/^(?:quote|requote|price|estimate)_/, "Pricing"],
  [/^(?:prepare|plan)_/, "Preparing"], [/^(?:save|remember|store|record|report)_/, "Saving"], [/^(?:reserve|book|order)_/, "Asking to book"], [/^cancel_/, "Asking to cancel"], [/^(?:propose|draft)_/, "Drafting"], [/^(?:submit|send)_/, "Sending"],
];
const words = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase().slice(0, 50);
/** "website_check_free_dates" as "Checking free dates". Works for a tool nobody here has seen before. */
export function doing(tool: string, who?: string): string {
  const name = tool.replace(/^website_/, "").replace(/^ext_[a-z0-9]{2,8}_/, "").replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase(), hit = DOING.find(([r]) => r.test(name)), text = hit ? `${hit[1]} ${words(name.replace(hit[0], ""))}` : `Using ${words(name)}`;
  return who ? `${who}: ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text;
}
interface Event { phase: string; kind: string; id?: string; tool?: string; toolKind?: string; origin?: string; peerOrigin?: string; brand?: string; network?: string }
export class Progress {
  private now = new Map<string, string>(); private brands = new Map<string, string>();
  constructor(private home: string) {}
  /** Returns what to show, or null when this event changes nothing. */
  take(e: Event): string | null {
    if (!e.id || (e.kind !== "tool" && e.kind !== "remote_call")) return null;
    if (e.phase === "end") return this.now.delete(e.id) ? this.text() : null; if (e.phase !== "start") return null;
    if (e.kind === "remote_call") { const who = String(e.brand || e.network).slice(0, 60); if (e.peerOrigin) this.brands.set(e.peerOrigin, who); this.now.set(e.id, `Asking ${who}`); return this.text(); }
    if (e.toolKind === "remote network" || e.toolKind === "linked network" || !e.tool) return null;
    const who = e.origin && e.origin !== this.home ? this.brands.get(e.origin) ?? e.origin : undefined;
    this.now.set(e.id, e.toolKind === "agent" ? `Working with the ${words(e.tool)}` : doing(e.tool, who)); return this.text();
  }
  /** The newest step that is still going on. When two sites are asked at once, both are named. */
  private text() { const all = [...this.now.values()], last = all.at(-1) ?? "", asking = all.filter((t) => t.startsWith("Asking ") && !t.startsWith("Asking to")); return asking.length > 1 && last.startsWith("Asking ") ? `Asking ${asking.map((t) => t.slice(7)).join(" and ")}` : last; }
}
