import { allowanceView } from "./allowance.ts";
import type { Blueprint } from "../../../packages/genesis/src/index.ts";
import { coverageLines, dietTotals, standingWords } from "../../../packages/vow/src/logistics.ts";
import { describePhotos } from "../../../packages/vow/src/photography.ts";
import { milesTo } from "../../../packages/vow/src/stay.ts";
import { clock, money } from "../../../packages/vow/src/types.ts";
import { describeVenue } from "../../../packages/vow/src/venue.ts";
import { type Actor, originOf } from "./env.ts";
import { SCOPES } from "./oauth.ts";
import { googleView } from "./google.ts";
import { clientCode } from "./keys.ts";
import { livePass, passesView, pickupSheet } from "./passes.ts";
import { servicesView } from "./services.ts";
import { openChanges, watching } from "./watch.ts";
import { tastingRow } from "./workspace.ts";
import type { Wedding } from "./wedding.ts";

/** Everything only the couple's page shows. */
function couplesPage(w: Wedding, actor: Actor) {
  const wedding = w.site.kind === "wedding";
  return Promise.all([
    w.vendors(), w.db.all<any>("SELECT id, vendor_key, scopes, created_at, expires_at, revoked_at, last_used_at FROM grants WHERE tenant_id = ?1 ORDER BY created_at DESC LIMIT 20"),
    w.db.all<any>("SELECT id, label, planned, spent FROM budget_lines WHERE tenant_id = ?1"), w.guestRows(),
    w.db.all<any>("SELECT seq, at, kind, detail FROM events WHERE tenant_id = ?1 ORDER BY seq DESC LIMIT 60"), w.meals(), w.db.one<any>("SELECT * FROM proposals WHERE tenant_id = ?1 AND status = 'waiting' ORDER BY created_at DESC LIMIT 1"),
    w.db.all<any>("SELECT a.name, m.role FROM members m JOIN accounts a ON a.id = m.account_id WHERE m.tenant_id = ?1 ORDER BY m.joined_at"),
    w.db.all<any>("SELECT id, client_name, client_id, scopes, role, subject, created_at, expires_at, revoked_at, last_used_at FROM oauth_grants WHERE tenant_id = ?1 ORDER BY created_at DESC LIMIT 20"),
    w.db.all<any>("SELECT trip, status, late, who, at FROM pickup_log WHERE tenant_id = ?1"),
    wedding ? googleView(w, actor) : null, tastingRow(w), wedding ? servicesView(w) : [], openChanges(w), watching(w), passesView(w), allowanceView(w, actor),
  ]);
}

/** What one role may see. The page shows only this, so hiding something in the page is never the control. */
export async function viewState(w: Wedding, actor: Actor, operator: boolean) {
  // Only what this person may see is read. The couple's page asks for everything at the same moment, so it is one trip.
  const [, more] = await Promise.all([
    actor.role === "public" || actor.role === "helper" ? Promise.all([w.row(), w.services()]) : actor.role === "guest" ? Promise.all([w.row(), w.services(), w.answers(), w.guestRow(actor.subject)]) : w.load(),
    actor.role === "couple" ? couplesPage(w, actor) : null,
  ]);
  const row = await w.row();
  const p = row.profile;
  const service = w.site.kind === "service" ? (JSON.parse(w.site.blueprint!) as Blueprint) : null;
  const base = {
    kind: w.site.kind, label: w.site.label, network: w.networkName(), role: actor.role, subject: actor.subject, operator, kept: !!actor.kept, status: w.site.status, paused: !!w.site.paused_at,
    couple: { a: p.partnerA, b: p.partnerB }, date: p.date, venue: p.venue, place: p.place, address: p.address, dressCode: p.dressCode, style: p.style, story: p.story, arriveBy: clock(p.arriveBy), ceremony: clock(p.ceremonyAt), endsAt: clock(p.endsAt),
    schedule: p.schedule.map((s) => ({ ...s, at: clock(s.at) })), weddingUrl: await w.origin(), eventRef: await w.origin(),
    service: service && { title: service.title, purpose: service.purpose, responsibilities: service.responsibilities },
  };
  const services = (await w.services()).map((s) => ({ label: s.label, title: (JSON.parse(s.blueprint!) as Blueprint).title, url: `${originOf(w.env, s.label)}/`, version: s.version, depth: s.depth }));
  if (actor.role === "public") return base;
  if (actor.role === "helper") {
    const pass = await livePass(w.db, actor.subject);
    return pass ? { ...base, subject: pass.name, helper: { endsAt: pass.ends_at, pickups: await pickupSheet(w, pass) } } : { ...base, role: "public", subject: null };
  }

  if (actor.role === "guest") {
    const g = await w.guestRow(actor.subject);
    if (!g) return base;
    const trips = (await w.answers()).coach?.quote.trips ?? [];
    const place = g.travel === "air" ? "airport" : g.travel === "train" ? "station" : null;
    const show = (t: (typeof trips)[number]) => ({ id: t.id, from: t.from, leaves: clock(t.departs), arrives: clock(t.arrives), vehicle: t.vehicles.map((v) => v.name).join(" and ") });
    return {
      ...base, services,
      menusGone: p.menusGone,
      me: {
        name: g.name, status: g.status, menu: g.menu, diet: g.diet, travel: g.travel, readyAt: g.ready_at === null ? null : clock(g.ready_at), needsRoom: !!g.needs_room, stepFree: !!g.step_free, room: g.room,
        trip: trips.filter((t) => t.id === g.trip).map(show)[0] ?? null, otherTrips: g.trip ? trips.filter((t) => t.place === place && t.id !== g.trip && t.departs > (g.ready_at ?? 0)).map(show) : [],
      },
    };
  }

  if (actor.role === "vendor") {
    const vendor = (await w.vendors()).find((v) => v.key === actor.subject);
    const live = await w.db.one<any>("SELECT expires_at FROM grants WHERE tenant_id = ?1 AND vendor_key = ?2 AND revoked_at IS NULL AND expires_at > ?3", actor.subject, new Date().toISOString());
    return { ...base, vendor: { name: vendor?.name ?? "Not connected", peerUrl: await w.peerUrl(), sharedUntil: live?.expires_at ?? null, meals: live ? await w.meals() : null } };
  }

  const [facts, card, states, plan, answers] = [await w.facts(), await w.card(), await w.suggestions(), await w.plan(), await w.answers()];
  const settled = [...states.values()].map((s) => ({ key: s.key, state: s.state, owner: s.owner, snoozeUntil: s.snoozeUntil }));
  const logistics = {
    facts, plan: { ready: plan.ready, checks: plan.checks, covered: coverageLines(plan.coverage), standing: standingWords(plan.standing), cost: money(plan.cost), budget: money(plan.budget), allocated: (await w.guestRows()).filter((g) => g.room || g.trip).length },
    stay: answers.stay && { id: answers.stay.id, status: answers.stay.status, code: answers.stay.code, total: money(answers.stay.total), lines: answers.stay.quote.lines.map((l) => ({ hotel: l.hotel, kind: l.kind.replace("_", "-"), rooms: l.rooms, miles: milesTo(l) })) },
    coach: answers.coach && { id: answers.coach.id, status: answers.coach.status, code: answers.coach.code, total: money(answers.coach.total), trips: answers.coach.quote.trips.map((t) => ({ id: t.id, from: t.from, leaves: clock(t.departs), arrives: clock(t.arrives), passengers: t.passengers, stepFree: t.step_free, vehicles: t.vehicles.map((v) => v.name) })) },
  };
  if (actor.role === "delegate") {
    const mine = settled.filter((s) => s.owner === actor.subject);
    return { ...base, services, handling: mine.map((m) => m.key), logistics: mine.length ? logistics : null };
  }

  const [vendors, grants, budget, guests, events, meals, proposal, partners, assistants, pickupLog, google, tasting, outside, changes, watched, passes, ai] = more!;
  const waiting = proposal && { id: proposal.id, hash: proposal.hash, author: proposal.author, corrections: JSON.parse(proposal.corrections), blueprint: JSON.parse(proposal.blueprint) as Blueprint };
  const caterer = vendors.find((v) => v.key === "caterer"), codeFor = caterer && (await clientCode(w.env, w.db.tenant, caterer));
  return {
    ...base, services, logistics, proposal: waiting, owner: !!actor.owner, partners,
    suggestion: card && { ...card, state: states.get(card.members[0]!)!.state, placement: states.get(card.members[0]!)!.placement }, needs: settled,
    internal: row.internal && { title: row.internal.title, agents: row.internal.agents.map((a) => a.name), hash: row.internal_hash, blueprint: row.internal },
    vendors: vendors.map((v) => ({ key: v.key, name: v.name, purpose: v.purpose, siteUrl: v.site_url, peerUrl: v.peer_url, contact: v.contact, canProve: !!v.public_key, ...(v.key === "caterer" ? { clientCode: codeFor } : {}) })),
    grants: grants.map((g) => ({ id: g.id, vendor: g.vendor_key, scopes: JSON.parse(g.scopes), expiresAt: g.expires_at, revokedAt: g.revoked_at, lastUsedAt: g.last_used_at })),
    ai, google, tasting, outside, assistants: assistants.map((g) => ({ id: g.id, name: g.client_name, from: new URL(g.client_id).host, by: g.subject, scopes: (JSON.parse(g.scopes) as string[]).map((s) => SCOPES[s]?.text ?? s), expiresAt: g.expires_at, revokedAt: g.revoked_at, lastUsedAt: g.last_used_at })), mcpUrl: `${await w.origin()}/mcp`,
    meals, changes, watching: watched, passes, pickupLog, menusGone: p.menusGone, byDiet: dietTotals(await w.guests()), conflicts: await w.conflicts(),
    details: Object.fromEntries((await w.details()).map((d) => [d.key, { value: d.value, version: d.version }])),
    agreed: (["venue", "photography"] as const).map((k) => { const x = answers[k]; return { kind: k, answer: x && { id: x.id, status: x.status, code: x.code, total: money(x.total), lines: Object.entries(k === "venue" ? describeVenue(x.quote as any) : describePhotos(x.quote as any)).filter(([f]) => f !== "total").map(([f, v]) => `${f.replaceAll("_", " ")}: ${Array.isArray(v) ? v.join("; ") : v}`) } }; }),
    mealQuote: answers.meals && { id: answers.meals.id, total: money(answers.meals.total), meals: (answers.meals.request as any)?.confirmed_meals, version: answers.meals.version, status: answers.meals.status, code: answers.meals.code },
    budget: budget.map((b) => ({ ...b, plannedText: money(b.planned), spentText: money(b.spent) })), travelBudget: p.travelBudget,
    guests: guests.map((g) => ({ id: g.id, name: g.name, household: g.household, status: g.status, menu: g.menu, diet: g.diet, travel: g.travel, needsRoom: !!g.needs_room, stepFree: !!g.step_free, room: g.room, trip: g.trip })),
    events: events.map((e) => ({ seq: e.seq, at: e.at, kind: e.kind, detail: JSON.parse(e.detail) })), peerUrl: await w.peerUrl(), catererUrl: w.env.CATERER_URL,
  };
}
