// Meetings come from the lemlist inbox: a conversation tagged "meeting booked" is one booked meeting.
// The tag holds no client, so the client is the one whose campaign the person last replied to.
import { lemlist, type BantScorer, type InboxMsg } from "./apis";
import type { Config, MeetingCfg } from "./config";
import { ymd } from "./dates";
import { q } from "./db";

export const DEFAULT_TAG = "meeting booked";
/** What we learned about a tagged contact, kept between runs so each one is looked up once. */
export type InboxCache = Record<string, { at: string; campaignId?: string; leadId?: string; /** Chat state when Claude last asked to score it. */ asked?: string }>;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

// BANT lives on the lemlist contact, in four number fields (1 to 3). People edit them from the team page or in lemlist.
// A chat with no score yet is scored once by Claude, and the result is written into the same fields.
export const BANT_FIELDS = { budget: "bantBudget", authority: "bantAuthority", need: "bantNeed", timeline: "bantTimeline" } as const;
type Part = keyof typeof BANT_FIELDS;
const PARTS = Object.keys(BANT_FIELDS) as Part[];
const score = (v: unknown) => { const n = Number(v); return v !== "" && v != null && Number.isInteger(n) && n >= 1 && n <= 3 ? n : undefined; };
export function bantFromFields(fields: Record<string, unknown>) {
  const out: Partial<Record<Part, number>> = {};
  for (const k of PARTS) { const v = score(fields[BANT_FIELDS[k]]); if (v) out[k] = v; }
  return out;
}
const plain = (s: string) => s.replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
/** The chat as plain lines, oldest first, cut to the newest part if it is long. */
export function transcript(msgs: InboxMsg[], max = 6000) {
  const lines = msgs.filter((m) => m.createdAt).sort((a, b) => (a.createdAt! < b.createdAt! ? -1 : 1)).map((m) => {
    const t = plain(`${m.subject ? m.subject + ": " : ""}${m.message ?? m.body ?? m.text ?? ""}`).slice(0, 1500);
    return t ? `${/repl/i.test(m.type ?? "") ? "PROSPECT" : "US"}: ${t}` : "";
  }).filter(Boolean).join("\n");
  return lines.length > max ? lines.slice(-max) : lines;
}

export async function meetingsFromInbox(api: ReturnType<typeof lemlist>, cfg: Config, cache: InboxCache = {}, scorer?: BantScorer) {
  const want = norm(cfg.meetingTag ?? DEFAULT_TAG), problems: string[] = [];
  const label = (await api.inboxLabels()).find((l) => norm(l.name ?? "") === want);
  if (!label) return { meetings: [] as MeetingCfg[], problems: [`No lemlist inbox tag named "${cfg.meetingTag ?? DEFAULT_TAG}". No meetings shown.`], cache, tagged: 0, noCampaign: 0, scored: { had: 0, ai: 0, none: 0, failed: 0, noText: 0 }, msgKeys: [] as string[] };

  // The same conversation sits in several teammates' inboxes. Count each contact once.
  const tagged = new Map<string, { name: string; at: string }>();
  for (const u of await api.teamUserIds())
    for (const c of await api.inbox(u)) {
      if (!c.contactId || !c.labels?.includes(label._id)) continue;
      const at = c.lastRepliedAt ?? c.lastActivityAt ?? "", old = tagged.get(c.contactId);
      if (!old || at > old.at) tagged.set(c.contactId, { name: c.contact?.fullName || c.contact?.email || "Unnamed", at });
    }

  const next: InboxCache = {}, meetings: MeetingCfg[] = [], lost = new Map<string, number>();
  const scored = { had: 0, ai: 0, none: 0, failed: 0, noText: 0 }, keys = new Set<string>();
  for (const [id, t] of tagged) {
    let contact: ReturnType<typeof api.contact> | undefined;
    const getContact = () => (contact ??= api.contact(id).catch(() => ({ campaigns: [] as string[], fields: {} as Record<string, unknown> })));
    let hit = cache[id];
    if (!hit || hit.at !== t.at || !hit.campaignId) {
      const asked = hit?.asked;
      const msgs = (await api.inboxMessages(id)).filter((m) => m.campaignId && m.createdAt).sort((a, b) => (a.createdAt! < b.createdAt! ? 1 : -1));
      const m = msgs.find((x) => /repl/i.test(x.type ?? "")) ?? msgs[0];
      hit = { at: t.at, campaignId: m?.campaignId, leadId: m?.leadId, asked };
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
    // Scores can change at any time, so they are read fresh on every run.
    const c = await getContact();
    let bant = bantFromFields(c.fields);
    if (Object.keys(bant).length === 4) scored.had++;
    else if (scorer && hit.asked !== t.at) {
      // Not scored yet: ask Claude once per state of the chat. Only parts with no valid score are written, so a number typed by a person stays.
      try {
        const raw = await api.inboxMessages(id), chat = transcript(raw);
        // No readable text: say which field names the messages carry (names only), and try again next run.
        if (!chat) { scored.noText++; for (const m of raw) for (const k of Object.keys(m)) keys.add(k); scored.none++; next[id] = hit; throw 0; }
        const ai = await scorer(chat, String(c.fields.jobTitle ?? ""));
        if (ai) {
          const missing = Object.fromEntries(PARTS.filter((k) => !bant[k]).map((k) => [BANT_FIELDS[k], ai[k]]));
          await api.setContactFields(id, missing);
          bant = { ...ai, ...bant }; scored.ai++;
        } else scored.none++;
        hit.asked = t.at;
      } catch (e) { if (e !== 0) scored.failed++; }
    } else scored.none++;
    meetings.push({ client: camp.client, lead: t.name, status: "booked", contactId: id, ...(company ? { company } : {}), ...(when ? { date: when } : {}), ...bant });
  }
  const n = [...lost.values()].reduce((a, b) => a + b, 0);
  if (n) problems.push(`${n} tagged ${n === 1 ? "chat is" : "chats are"} not counted: no client owns the campaign (${[...lost].slice(0, 4).map(([k, v]) => `${k}: ${v}`).join("; ")}${lost.size > 4 ? "; …" : ""}).`);
  return { meetings, problems, cache: next, tagged: tagged.size, noCampaign: lost.get("no campaign found") ?? 0, scored, msgKeys: [...keys].sort() };
}

/** Score edits sent from the team page. Anything not exactly the expected shape is dropped. */
export function parseEdits(raw: string) {
  let list: unknown; try { list = JSON.parse(raw); } catch { return []; }
  const ok = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 3;
  return (Array.isArray(list) ? list.slice(0, 200) : []).flatMap((e) =>
    e && typeof e.c === "string" && /^ctc_[A-Za-z0-9]{5,40}$/.test(e.c) && ok(e.b) && ok(e.a) && ok(e.n) && ok(e.t)
      ? [{ contactId: e.c as string, fields: { [BANT_FIELDS.budget]: e.b, [BANT_FIELDS.authority]: e.a, [BANT_FIELDS.need]: e.n, [BANT_FIELDS.timeline]: e.t } }] : []);
}

