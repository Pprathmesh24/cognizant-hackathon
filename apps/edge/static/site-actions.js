// The site's own page actions. Definitions are data from actions.json. Each call goes to this
// origin's server, which checks who is asking.
import { DECLINED, read, send } from "./call.js";

// Asks the page to show a person exactly what the server says would happen. Without a page
// that can ask, the answer is no.
const review = (definition, args, sly, signal) => new Promise((resolve, reject) => {
  signal?.addEventListener("abort", () => reject(new Error("Nobody answered in time. Nothing was changed.")), { once: true });
  const asked = new CustomEvent("approval-needed", { cancelable: true, detail: { definition, args, sly, signal, resolve } });
  if (dispatchEvent(asked)) resolve({ reason: "A person must review this on the site's own page. Nothing was changed." });
});

export async function registerActions(actions) {
  const list = await (await fetch(new URL("actions.json", import.meta.url))).json();
  for (const definition of list) {
    const { name, how } = definition;
    actions.register({
      ...definition,
      execute: async (args, { requestId, slyData, signal } = {}) => {
        let result;
        // No answer does not mean that nothing happened. The page is told that it cannot know.
        const sent = (body) => send("act", name, body).catch((e) => { if (definition.effect !== "read") dispatchEvent(new CustomEvent("site-changed", { detail: { name, ok: null } })); throw e; });
        if (how === "get") result = await read("act", name, args, slyData);
        else if (how === "post") result = await sent({ args, sly_data: slyData, request_id: requestId });
        else {
          const { approval, reason } = await review(definition, args, slyData, signal);
          result = approval ? await sent({ args, sly_data: slyData, request_id: requestId, approval }) : reason ? { ok: false, reason } : DECLINED;
        }
        // Agreed to, but only this page can make the visit: the tool belongs to another agentic site.
        if (result.visit) {
          const visit = result.visit;
          result = await new Promise((resolve) => { if (dispatchEvent(new CustomEvent("visit-agreed", { cancelable: true, detail: { visit, resolve } }))) resolve({ ok: false, reason: "This works only on the site's own page. Nothing was sent." }); });
        }
        // Lets the consent card show exactly what would be attached to a partner call.
        if (result.sly_data) dispatchEvent(new CustomEvent("private-context", { detail: result.sly_data }));
        if (definition.effect !== "read") dispatchEvent(new CustomEvent("site-changed", { detail: { name, ok: result.ok === true } }));
        return result;
      },
    });
  }
}
