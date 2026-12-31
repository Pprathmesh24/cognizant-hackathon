// Juniper & Rye's own business rules. Nothing here comes from Vow or Genesis.
export const DISHES = [
  { id: "beef", name: "Slow-cooked featherblade, horseradish mash", menus: ["beef"], contains: ["milk", "celery", "mustard", "sulphites"], diets: ["gluten-free"] },
  { id: "trout", name: "Chalk-stream trout, brown shrimp butter", menus: ["trout"], contains: ["fish", "crustaceans", "milk"], diets: ["gluten-free"] },
  { id: "garden", name: "Charred squash, hazelnut and black garlic", menus: ["garden"], contains: ["nuts", "soya"], diets: ["vegan", "vegetarian", "gluten-free", "dairy-free"] },
  { id: "children", name: "Roast chicken, buttered peas and chips", menus: ["children"], contains: ["milk"], diets: ["gluten-free"] },
  { id: "bread", name: "Rye sourdough, cultured butter", menus: ["starter"], contains: ["gluten", "milk"], diets: ["vegetarian"] },
  { id: "tart", name: "Damson and almond tart", menus: ["pudding"], contains: ["gluten", "nuts", "egg", "milk"], diets: ["vegetarian"] },
  { id: "pear", name: "Poached pear, oat crumb", menus: ["pudding"], contains: ["oats", "sulphites"], diets: ["vegan", "vegetarian", "dairy-free"] },
];
export const PRICES = { beef: 6200, trout: 5900, garden: 4900, children: 2200 };
export const EXTRAS = { late_supper: { name: "Late supper: sausage or halloumi rolls", price: 650 }, welcome_canapes: { name: "Welcome canapes, four each", price: 950 }, cheese_course: { name: "Three British cheeses, one board per table", price: 725 } };
/** Plates made apart from the rest. Dishes that already suit a diet cost nothing more. */
export const DIETS = { vegetarian: { name: "vegetarian", price: 0 }, vegan: { name: "vegan", price: 0 }, gluten_free: { name: "gluten-free", price: 350 }, dairy_free: { name: "dairy-free", price: 350 }, nut_free: { name: "nut-free, plated apart", price: 600 } };
/** Days the kitchen is already cooking somewhere else. */
const BUSY = ["2027-06-19", "2027-07-03", "2027-08-14"];
export const isBusy = (day) => BUSY.includes(day);
const MINIMUM = 30, SERVER_FEE = 14_500, KITCHEN_FEE = 85_000;

// By hand: the built-in formatter loads its language data on first use, which costs a new Worker several milliseconds.
export const pounds = (pence) => { const p = Math.round(Math.abs(pence)); return `£${pence < 0 && p ? "-" : ""}${String(Math.floor(p / 100)).replace(/\B(?=(\d{3})+$)/g, ",")}.${String(p % 100).padStart(2, "0")}`; };

/** Per-head prices, plates made apart, one server for every 12 guests, a kitchen fee, and 4% off from 100 meals. */
export function quote({ by_menu, by_diet = {}, extras = [], date = null, withdrawn = [] }) {
  const counts = Object.fromEntries(Object.keys(PRICES).map((k) => [k, by_menu[k] ?? 0]));
  if (Object.values(counts).some((n) => !Number.isInteger(n) || n < 0 || n > 600)) return { ok: false, reason: "Meal counts must be whole numbers." };
  const meals = Object.values(counts).reduce((a, b) => a + b, 0);
  if (meals < MINIMUM) return { ok: false, reason: `We cater for ${MINIMUM} guests or more.` };
  if (extras.some((e) => !Object.hasOwn(EXTRAS, e)) || new Set(extras).size !== extras.length) return { ok: false, reason: "We do not offer that extra." };
  if (date && isBusy(date)) return { ok: false, reason: `We are already cooking for another wedding on ${date}.` };
  const gone = withdrawn.find((id) => counts[id] > 0);
  if (gone) return { ok: false, reason: `We no longer serve the ${gone} main. Choose another for those ${counts[gone]} guests.` };
  const diets = Object.fromEntries(Object.entries(by_diet).filter(([, n]) => n !== 0));
  if (Object.entries(diets).some(([k, n]) => !Object.hasOwn(DIETS, k) || !Number.isInteger(n) || n < 0) || Object.values(diets).reduce((a, b) => a + b, 0) > meals) return { ok: false, reason: "The dietary counts do not match the number of meals." };
  const apart = Object.entries(diets).reduce((sum, [k, n]) => sum + n * DIETS[k].price, 0);
  const food = Object.entries(counts).reduce((sum, [k, n]) => sum + n * PRICES[k], 0) + extras.reduce((sum, e) => sum + EXTRAS[e].price * meals, 0);
  const discount = meals >= 100 ? Math.round(food * 0.04) : 0;
  const servers = Math.ceil(meals / 12);
  const total = food - discount + apart + servers * SERVER_FEE + KITCHEN_FEE;
  return { ok: true, date, meals, counts, diets, extras, food, apart, discount, servers, service: servers * SERVER_FEE, kitchen: KITCHEN_FEE, total };
}

export const describe = (q) => ({ meals: q.meals, by_menu: q.counts, dietary: q.diets, special_plates: pounds(q.apart), extras: q.extras.map((e) => EXTRAS[e].name), food: pounds(q.food), discount: pounds(q.discount), service: `${q.servers} servers, ${pounds(q.service)}`, kitchen: pounds(q.kitchen), total: pounds(q.total) });
