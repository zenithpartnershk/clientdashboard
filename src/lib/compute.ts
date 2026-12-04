// All dashboard numbers, worked out in the browser from a client's data file.
import { addDays, diffDays, mondayOf } from "./dates";
import { TYPES, type ClientPayload, type MeetingRow } from "./payload";
import { QUALIFIED_AT, bantTotal } from "./bant";

export type Channel = "all" | "email" | "linkedin" | "calls";
export type Sel = { from: string | null; to: string; channel: Channel; sprint: number | null };

const T = Object.fromEntries(TYPES.map((t, i) => [t, i])) as Record<(typeof TYPES)[number], number>;
const chan = TYPES.map((t) => (t.startsWith("emails") || t.endsWith(":e") ? "email" : t.startsWith("linkedin") || t.endsWith(":l") ? "linkedin" : "other"));
const LI_ACTION = new Set([T.linkedinInviteDone, T.linkedinSent, T.linkedinVoiceNoteDone, T.linkedinVisitDone, T.linkedinLike]);
const LI_REACH = new Set([T.linkedinInviteDone, T.linkedinSent, T.linkedinVoiceNoteDone]);
const INT = new Set([T["int:e"], T["int:l"], T["int:o"]]), NOT = new Set([T["not:e"], T["not:l"], T["not:o"]]);
const REPLY = new Set([T.emailsReplied, T.linkedinReplied]);
const isAction = (t: number) => t === T.emailsSent || LI_ACTION.has(t);
const rate = (a: number, b: number) => (b > 0 ? a / b : null);

function pick(p: ClientPayload, s: Sel) {
  const lo = s.from ? diffDays(s.from, p.day0) : -Infinity, hi = diffDays(s.to, p.day0);
  const ev = s.channel === "calls" ? [] : p.ev.filter((e) =>
    e[0] >= lo && e[0] <= hi && (s.channel === "all" || chan[e[1]] === s.channel) && (s.sprint == null || p.campaigns[e[3]].sprint === s.sprint));
  const calls = s.channel === "email" || s.channel === "linkedin" || s.sprint != null ? [] : p.calls.filter((c) => c[0] >= lo && c[0] <= hi);
  return { ev, calls };
}

export type Kpis = ReturnType<typeof kpis>;
export function kpis(p: ClientPayload, s: Sel) {
  const { ev, calls } = pick(p, s);
  const n = new Array(TYPES.length).fill(0), leadSets = TYPES.map(() => new Set<number>());
  // One flag set per lead, so each person counts once whatever the channel.
  const per = new Map<number, { acted?: 1; li?: 1; replied?: 1; int?: 1; not?: 1; unsub?: 1 }>();
  let liActions = 0;
  for (const [, t, lead, , count] of ev) {
    n[t] += count; leadSets[t].add(lead);
    const f = per.get(lead) ?? per.set(lead, {}).get(lead)!;
    if (isAction(t)) f.acted = 1;
    if (LI_ACTION.has(t)) liActions += count;
    if (LI_REACH.has(t)) f.li = 1;
    if (REPLY.has(t)) f.replied = 1;
    if (INT.has(t)) f.int = 1;
    if (NOT.has(t)) f.not = 1;
    if (t === T.emailsUnsubscribed) f.unsub = 1;
  }
  const leads = (t: number) => leadSets[t].size;
  const st = { interested: 0, unsubscribed: 0, notInterested: 0, noDecision: 0 };
  let reached = 0, liReached = 0, replies = 0, interested = 0;
  for (const f of per.values()) {
    if (f.acted) reached++;
    if (f.li) liReached++;
    if (f.int) interested++;
    if (f.replied) { replies++; if (f.int) st.interested++; else if (f.unsub) st.unsubscribed++; else if (f.not) st.notInterested++; else st.noDecision++; }
  }
  const nCalls = calls.length, talkSecs = calls.reduce((a, c) => a + c[1], 0), successful = calls.filter((c) => c[2] === 1).length;
  const emailsSent = n[T.emailsSent], bounced = n[T.emailsBounced], invites = n[T.linkedinInviteDone];
  return {
    outreach: emailsSent + liActions + nCalls, linkedinActions: liActions, reached, replies, interested, standing: st,
    emailsSent, delivered: emailsSent - bounced, bounced, emailReplied: leads(T.emailsReplied),
    openRate: rate(leads(T.emailsOpened), leads(T.emailsSent)), emailReplyRate: rate(leads(T.emailsReplied), leads(T.emailsSent)),
    invites, accepted: n[T.linkedinInviteAccepted], acceptRate: rate(n[T.linkedinInviteAccepted], invites),
    liMessages: n[T.linkedinSent], voiceNotes: n[T.linkedinVoiceNoteDone], visits: n[T.linkedinVisitDone], likes: n[T.linkedinLike],
    liReplied: leads(T.linkedinReplied), liReplyRate: rate(leads(T.linkedinReplied), liReached),
    calls: nCalls, successful, talkSecs, successRate: rate(successful, nCalls), avgSecs: nCalls ? talkSecs / nCalls : null,
  };
}

export type Bucket = { key: string; email: number; linkedin: number; calls: number; outreach: number; touched: number; replies: number; emailReplies: number; liReplies: number; interested: number };

/** Per day or per Mon-Sun week. Replies count each person once per bucket; interested counts every mark. */
export function series(p: ClientPayload, s: Sel, by: "day" | "week"): Bucket[] {
  const { ev, calls } = pick(p, s);
  const keyOf = (off: number) => { const d = addDays(p.day0, off); return by === "day" ? d : mondayOf(d); };
  const map = new Map<string, Bucket & { _t: Set<number>; _r: Set<number>; _er: Set<number>; _lr: Set<number> }>();
  const at = (k: string) => map.get(k) ?? map.set(k, { key: k, email: 0, linkedin: 0, calls: 0, outreach: 0, touched: 0, replies: 0, emailReplies: 0, liReplies: 0, interested: 0, _t: new Set(), _r: new Set(), _er: new Set(), _lr: new Set() }).get(k)!;
  for (const [off, t, lead, , count] of ev) {
    const b = at(keyOf(off));
    if (t === T.emailsSent) b.email += count;
    if (LI_ACTION.has(t)) b.linkedin += count;
    if (isAction(t)) b._t.add(lead);
    if (t === T.emailsReplied) { b._r.add(lead); b._er.add(lead); }
    if (t === T.linkedinReplied) { b._r.add(lead); b._lr.add(lead); }
    if (INT.has(t)) b.interested += count;
  }
  for (const [off] of calls) at(keyOf(off)).calls++;
  if (!map.size) return [];
  const keys = [...map.keys()].sort(), step = by === "day" ? 1 : 7;
  const first = s.from ? (by === "day" ? s.from : mondayOf(s.from)) : keys[0], last = by === "day" ? s.to : mondayOf(s.to);
  const out: Bucket[] = [];
  for (let k = first; k <= last && out.length < 800; k = addDays(k, step)) {
    const { _t, _r, _er, _lr, ...b } = at(k);
    out.push({ ...b, outreach: b.email + b.linkedin + b.calls, touched: _t.size, replies: _r.size, emailReplies: _er.size, liReplies: _lr.size });
  }
  return out;
}

export type CampaignRow = { name: string; sprint: number | null; status: string | null; sent: number; opened: number; replied: number; invites: number; accepted: number; li_replied: number; interested: number };
/** Team page only: `names` comes from the team file. */
export function campaignRows(p: ClientPayload, s: Sel, names: { name: string; status: string | null }[]): CampaignRow[] {
  const { ev } = pick(p, s);
  const rows = new Map<number, CampaignRow & { _o: Set<number>; _r: Set<number>; _l: Set<number>; _i: Set<number> }>();
  for (const [, t, lead, c, count] of ev) {
    const m = p.campaigns[c];
    const r = rows.get(c) ?? rows.set(c, { name: names[c]?.name ?? `Campaign ${c + 1}`, sprint: m.sprint, status: names[c]?.status ?? null, sent: 0, opened: 0, replied: 0, invites: 0, accepted: 0, li_replied: 0, interested: 0, _o: new Set(), _r: new Set(), _l: new Set(), _i: new Set() }).get(c)!;
    if (t === T.emailsSent) r.sent += count;
    if (t === T.linkedinInviteDone) r.invites += count;
    if (t === T.linkedinInviteAccepted) r.accepted += count;
    if (t === T.emailsOpened) r._o.add(lead);
    if (t === T.emailsReplied) r._r.add(lead);
    if (t === T.linkedinReplied) r._l.add(lead);
    if (INT.has(t)) r._i.add(lead);
  }
  return [...rows.values()].map(({ _o, _r, _l, _i, ...r }) => ({ ...r, opened: _o.size, replied: _r.size, li_replied: _l.size, interested: _i.size }));
}

/** Booked meetings dated on or after the start of the timeframe (future dates count), plus everything in process. */
export function meetingStats(rows: MeetingRow[], from: string | null) {
  const shown = rows.filter((m) => m.status === "in_process" || !m.date || !from || m.date >= from);
  const booked = shown.filter((m) => m.status === "booked"), scored = booked.filter((m) => bantTotal(m) != null);
  return { shown, booked: booked.length, inProcess: shown.length - booked.length, scored: scored.length,
    qualified: scored.filter((m) => bantTotal(m)! >= QUALIFIED_AT).length };
}

export const sprintsOf = (p: ClientPayload) => [...new Set(p.campaigns.map((c) => c.sprint).filter((x): x is number => x != null))].sort((a, b) => b - a);

const nice = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const PRESETS = [["today", "Today"], ["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"], ["all", "All time"]] as const;
export function rangeOf(key: string, today: string, custom?: { from: string; to: string }) {
  if (key === "custom" && custom && custom.from <= custom.to) {
    const days = diffDays(custom.to, custom.from) + 1;
    return { from: custom.from, to: custom.to, prev: { from: addDays(custom.from, -days), to: addDays(custom.from, -1) }, label: `${nice(custom.from)} to ${nice(custom.to)}` };
  }
  if (key === "all") return { from: null, to: today, prev: null, label: "All time" };
  const n = key === "today" ? 1 : key === "30d" ? 30 : key === "90d" ? 90 : 7, from = addDays(today, -(n - 1));
  return { from, to: today, prev: { from: addDays(from, -n), to: addDays(from, -1) }, label: PRESETS.find((x) => x[0] === key)?.[1] ?? "7 days" };
}
