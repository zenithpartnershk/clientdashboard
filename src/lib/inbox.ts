// Meetings come from the lemlist inbox: a conversation tagged "meeting booked" is one booked meeting.
// The tag holds no client, so the client is the one whose campaign the person last replied to.
import { lemlist } from "./apis";
import type { Config, MeetingCfg } from "./config";
import { ymd } from "./dates";
import { q } from "./db";

export const DEFAULT_TAG = "meeting booked";
/** What we learned about a tagged contact, kept between runs so each one is looked up once. */
export type InboxCache = Record<string, { at: string; campaignId?: string; leadId?: string }>;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

// BANT lives on the lemlist contact. Four number fields hold a score typed by hand (1 to 3).
// One AI column holds lemlist's own guess as text, like "B=1 A=3 N=2 T=1". A hand score always wins.
const PARTS = [["budget", "bantBudget", "B"], ["authority", "bantAuthority", "A"], ["need", "bantNeed", "N"], ["timeline", "bantTimeline", "T"]] as const;
export const DEFAULT_AUTO_FIELD = "bANTAuto";
const score = (v: unknown) => { const n = Number(v); return v !== "" && v != null && Number.isInteger(n) && n >= 1 && n <= 3 ? n : undefined; };
export function bantFromFields(fields: Record<string, unknown>, autoField = DEFAULT_AUTO_FIELD) {
  const auto = String(fields[autoField] ?? ""), out: Partial<Record<(typeof PARTS)[number][0], number>> = {};
  let hand = 0;
  for (const [key, field, letter] of PARTS) {
    const h = score(fields[field]), a = score(auto.match(new RegExp(`\\b${letter}\\s*[=:]\\s*([1-3])\\b`, "i"))?.[1]);
    if (h) hand++;
    if (h ?? a) out[key] = h ?? a;
  }
  return { scores: out, by: Object.keys(out).length < 4 ? "none" : hand ? "hand" : "auto" } as const;
}

export async function meetingsFromInbox(api: ReturnType<typeof lemlist>, cfg: Config, cache: InboxCache = {}) {
  const want = norm(cfg.meetingTag ?? DEFAULT_TAG), problems: string[] = [];
  const label = (await api.inboxLabels()).find((l) => norm(l.name ?? "") === want);
  if (!label) return { meetings: [] as MeetingCfg[], problems: [`No lemlist inbox tag named "${cfg.meetingTag ?? DEFAULT_TAG}". No meetings shown.`], cache, tagged: 0, noCampaign: 0, scored: { hand: 0, auto: 0, none: 0 } };

  // The same conversation sits in several teammates' inboxes. Count each contact once.
  const tagged = new Map<string, { name: string; at: string }>();
  for (const u of await api.teamUserIds())
    for (const c of await api.inbox(u)) {
      if (!c.contactId || !c.labels?.includes(label._id)) continue;
      const at = c.lastRepliedAt ?? c.lastActivityAt ?? "", old = tagged.get(c.contactId);
      if (!old || at > old.at) tagged.set(c.contactId, { name: c.contact?.fullName || c.contact?.email || "Unnamed", at });
    }

  const next: InboxCache = {}, meetings: MeetingCfg[] = [], lost = new Map<string, number>();
  const scored = { hand: 0, auto: 0, none: 0 };
  for (const [id, t] of tagged) {
    let contact: ReturnType<typeof api.contact> | undefined;
    const getContact = () => (contact ??= api.contact(id).catch(() => ({ campaigns: [] as string[], fields: {} as Record<string, unknown> })));
    let hit = cache[id];
    if (!hit || hit.at !== t.at || !hit.campaignId) {
      const msgs = (await api.inboxMessages(id)).filter((m) => m.campaignId && m.createdAt).sort((a, b) => (a.createdAt! < b.createdAt! ? 1 : -1));
      const m = msgs.find((x) => /repl/i.test(x.type ?? "")) ?? msgs[0];
      hit = { at: t.at, campaignId: m?.campaignId, leadId: m?.leadId };
      // Some chats (LinkedIn or WhatsApp only) carry no campaign on their messages. Then use the contact's newest campaign that a client owns.
      if (!hit.campaignId) {
        const ids = (await getContact()).campaigns;
        hit.campaignId = (await q<{ id: string }>(
          `select id from campaigns where id in (select json_array_elements_text($1::json)) order by (client_id is null), created_at desc nulls last limit 1`, [JSON.stringify(ids)]))[0]?.id;
      }
    }
    next[id] = hit;
    const camp = hit.campaignId ? (await q<{ name: string; client: string | null }>(
      `select ca.name, c.name client from campaigns ca left join clients c on c.id = ca.client_id where ca.id = $1`, [hit.campaignId]))[0] : undefined;
    if (!camp?.client) { const k = camp?.name ?? "no campaign found"; lost.set(k, (lost.get(k) ?? 0) + 1); continue; }
    const company = hit.leadId ? (await q<{ lead_company: string }>(
      `select lead_company from activities where lead_id = $1 and lead_company is not null and lead_company <> '' order by created_at desc limit 1`, [hit.leadId]))[0]?.lead_company : undefined;
    const when = t.at && !Number.isNaN(Date.parse(t.at)) ? ymd(new Date(t.at), cfg.timezone ?? "UTC") : undefined;
    // Scores can change at any time in lemlist, so they are read fresh on every run.
    const bant = bantFromFields((await getContact()).fields, cfg.bantAutoField);
    scored[bant.by]++;
    meetings.push({ client: camp.client, lead: t.name, status: "booked", ...(company ? { company } : {}), ...(when ? { date: when } : {}), ...bant.scores });
  }
  const n = [...lost.values()].reduce((a, b) => a + b, 0);
  if (n) problems.push(`${n} tagged ${n === 1 ? "chat is" : "chats are"} not counted: no client owns the campaign (${[...lost].slice(0, 4).map(([k, v]) => `${k}: ${v}`).join("; ")}${lost.size > 4 ? "; …" : ""}).`);
  return { meetings, problems, cache: next, tagged: tagged.size, noCampaign: lost.get("no campaign found") ?? 0, scored };
}
