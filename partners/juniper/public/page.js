import { boot } from "/runtime/index.js";
import { read } from "./action-definitions.js";
const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
document.querySelector("#peer").textContent = `${location.origin}/juniper_and_rye`;
const { mains } = await read("page", "get_menus");
const about = { beef: "Contains milk, celery, mustard, sulphites", trout: "Contains fish, crustaceans, milk", garden: "Vegan. Contains nuts, soya", children: "Contains milk" };
for (const m of mains) { const row = el("div"); row.className = "dish"; row.append(el("b", m.dish), el("span", `${m.per_head} a head`), el("small", about[m.menu])); document.querySelector("#menu").append(row); }
await boot("#app");
