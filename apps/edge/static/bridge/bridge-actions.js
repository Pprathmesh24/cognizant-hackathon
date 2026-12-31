// Actions this site shares with other agentic sites. This runs on this site's own origin,
// inside the bridge frame or window. Calls are sent without cookies, so another site can never
// act as whoever is signed in here. Private access travels in slyData and the server checks it.
import { DECLINED, read, send } from "../call.js";
const quiet = { credentials: "omit" };

/** The exact details, from this site's own records, in this site's own window. */
function ask(shown, caller) {
  return new Promise((resolve) => {
    const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
    const box = document.createElement("dialog");
    box.style.cssText = "max-width:560px;width:88%;border:1px solid #888;border-radius:10px;padding:24px;font:17px/1.5 system-ui";
    const title = el("h2", shown.ok ? shown.title : "This can't go ahead"); title.tabIndex = -1; title.autofocus = true;
    const lines = document.createElement("ul"); lines.append(...(shown.ok ? shown.lines : [shown.reason]).map((l) => el("li", l)));
    const end = (yes) => { box.close(); box.remove(); resolve(yes); };
    const no = el("button", shown.ok ? "Don't do this" : "Close"); no.onclick = () => end(false);
    box.addEventListener("cancel", (e) => { e.preventDefault(); end(false); });
    box.append(title, el("p", `Asked for by ${caller}.`), lines);
    if (shown.ok) { const yes = el("button", "Confirm"); yes.onclick = () => end(true); yes.style.marginRight = "12px"; box.append(yes); }
    box.append(no); document.body.append(box); box.showModal();
  });
}

export async function registerActions(actions) {
  const list = await (await fetch(new URL("actions.json", import.meta.url))).json();
  for (const definition of list) {
    const { name, how } = definition;
    actions.register({
      ...definition,
      execute: async (args, { requestId, slyData, callerOrigin } = {}) => {
        if (how === "get") return read("shared", name, args, slyData, quiet);
        if (how === "post") return send("shared", name, { args, sly_data: slyData, request_id: requestId }, quiet);
        const shown = await read("shared-review", name, args, slyData, quiet);
        if (!(await ask(shown, callerOrigin))) return shown.ok ? DECLINED : { ok: false, reason: shown.reason };
        return send("shared", name, { args, sly_data: slyData, request_id: requestId, approval: shown.approval }, quiet);
      },
    });
  }
}
