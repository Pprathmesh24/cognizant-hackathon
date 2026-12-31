import { type CompiledSite, compileSite } from "../../../packages/genesis/src/index.ts";
import { type PartnerKey, PARTNERS, partnerSite, vowSite } from "../../../packages/vow/src/sites.ts";
import { TenantDb } from "./db.ts";
import { type Env, originOf } from "./env.ts";
import { catererPeer } from "./platform.ts";
import { type SiteRow, Wedding } from "./wedding.ts";

/** Which site an address belongs to. */
export type Target = { kind: "vow" } | { kind: "partner"; key: PartnerKey } | { kind: "tenant"; w: Wedding };

export async function findSite(url: URL, env: Env): Promise<Target | null> {
  const suffix = `.${env.BASE_HOST}`, prefix = env.SITE_PREFIX ?? "";
  if (!url.host.endsWith(suffix) || !url.host.startsWith(prefix)) return null;
  const label = url.host.slice(prefix.length, -suffix.length);
  if (label === "vow") return { kind: "vow" };
  for (const key of Object.keys(PARTNERS) as PartnerKey[]) if (PARTNERS[key].host === label) return { kind: "partner", key };
  if (!/^[a-z0-9-]{3,63}$/.test(label)) return null;
  // The host name is what selects a tenant, so this one lookup is not tenant-scoped.
  const site = await env.DB.prepare("SELECT s.* FROM sites s JOIN tenants t ON t.id = s.tenant_id WHERE s.label = ? AND s.status IN ('staged','active') AND t.expires_at > ?").bind(label, new Date().toISOString()).first<SiteRow>();
  return site ? { kind: "tenant", w: new Wedding(env, new TenantDb(env.DB, site.tenant_id), site) } : null;
}

export async function compile(env: Env, target: Target): Promise<{ site: CompiledSite; network: string }> {
  const siteEnv = (label: string) => {
    const baseUrl = originOf(env, label);
    return { baseUrl, model: env.MODEL_NAME, router: { baseUrl: `${baseUrl}/llm/v1`, byokUrl: env.BYOK_ROUTER, publisherFunded: true } };
  };
  if (target.kind === "tenant") return { site: await target.w.compile(), network: target.w.networkName() };
  if (target.kind === "partner") return { site: compileSite(partnerSite(siteEnv(PARTNERS[target.key].host), target.key)), network: PARTNERS[target.key].network };
  const peer = (key: PartnerKey) => `${originOf(env, PARTNERS[key].host)}/${PARTNERS[key].network}`;
  return { site: compileSite(vowSite(siteEnv("vow"), { rooms: peer("rooms"), coaches: peer("coaches"), venue: peer("venue"), photography: peer("photography"), caterer: env.CATERER_URL ? catererPeer(env) : null })), network: "vow" };
}
