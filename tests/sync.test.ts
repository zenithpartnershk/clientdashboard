import { beforeAll, expect, test } from "vitest";
import { parseConfig } from "@/lib/config";
import { applyClients, dumpStore, openDb, q } from "@/lib/db";
import { buildPayloads } from "@/lib/export";
import { runSync } from "@/lib/sync";
import { campaignRows, kpis, meetingStats, rangeOf, series, type Sel } from "@/lib/compute";
import { dayStart, mondayOf } from "@/lib/dates";
import { bantTotal } from "@/lib/bant";
import type { ClientPayload, TeamPayload } from "@/lib/payload";
import { fakeApi, type FakeAct, type FakeConv } from "../scripts/fake-api";

const NOW = new Date("2026-12-04T10:00:00Z"); // Friday evening in Singapore
const TOK = { team: "team-token-0000000000000000", acme: "acme-token-0000000000000000", globex: "globex-token-00000000000000" };
const cfg = parseConfig(JSON.stringify({
  teamToken: TOK.team,
  clients: [
    { name: "Acme", prefixes: ["Acme"], token: TOK.acme, agents: ["Acme caller"] },
    { name: "Globex", prefixes: ["Globex"], token: TOK.globex, showCompanies: false },
  ],
  meetings: [
    { client: "Acme", lead: "Secret Person", company: "Secret Co", status: "booked", date: "2026-12-22", note: "private note", budget: 1, authority: 2, need: 2, timeline: 1 },
    { client: "Acme", lead: "B", status: "in_process" },
    { client: "Acme", lead: "Old", status: "booked", date: "2026-01-05", budget: 3, authority: 3, need: 3, timeline: 3 },
    { client: "Globex", lead: "X", status: "booked", date: "2026-12-01", budget: 1, authority: 1, need: 1, timeline: 1 },
  ],
}));

const acts: FakeAct[] = [];
const add = (camp: [string, string], type: string, lead: string, at: string, extra: Partial<FakeAct> = {}) =>
  acts.push({ _id: `act_${acts.length}`, type, createdAt: at, campaignId: camp[0], campaignName: camp[1], leadId: lead, isFirst: true, ...extra });
const A: [string, string] = ["cam_a", "Acme Email Sprint 49"], G: [string, string] = ["cam_g", "Globex Linkedin Sprint 48"];
const co = (i: number) => ({ leadCompanyName: i < 2 ? "Zeta Law" : i === 2 ? "alpha clinic" : undefined });
for (let i = 0; i < 250; i++) add(A, "emailsSent", `h${i}`, new Date(Date.parse("2026-12-01T02:00:00Z") + i * 60_000).toISOString(), co(i));
for (let i = 0; i < 100; i++) add(A, "emailsOpened", `h${i}`, "2026-12-02T03:00:00.000Z"); // a full page sharing one timestamp
for (let i = 0; i < 100; i++) add(A, "emailsOpened", `h${i}`, "2026-12-02T03:00:00.000Z"); // second open, same leads
for (let i = 0; i < 10; i++) add(A, "emailsReplied", `h${i}`, "2026-12-03T05:00:00.000Z");
add(A, "emailsReplied", "h999", "2026-12-03T05:00:00.000Z", { bot: true }); // bot: must not count
add(A, "emailsInterested", "h1", "2026-12-03T06:00:00.000Z");
add(A, "emailsNotInterested", "h2", "2026-12-03T06:00:00.000Z");
add(A, "emailsUnsubscribed", "h3", "2026-12-03T07:00:00.000Z");
for (let i = 0; i < 5; i++) add(A, "linkedinVisitDone", `v${i}`, "2026-12-01T05:00:00.000Z");
for (let i = 0; i < 3; i++) add(A, "linkedinLikeLastPostDone", `v${i}`, "2026-12-01T06:00:00.000Z");
for (let i = 0; i < 40; i++) add(G, "linkedinInviteDone", `d${i}`, "2026-12-01T04:00:00.000Z", { leadCompanyName: "Globex Target Co" });
for (let i = 0; i < 10; i++) add(G, "linkedinInviteAccepted", `d${i}`, "2026-12-02T04:00:00.000Z");
add(G, "emailsSent", "old", "2026-10-01T00:00:00.000Z");
add(["cam_x", "Scratch test"], "emailsSent", "x", "2026-12-01T00:00:00.000Z");

const convs: FakeConv[] = Array.from({ length: 130 }, (_, i) => ({
  conversation_id: `conv_${i}`, agent_id: i % 2 ? "agent_a" : "agent_b", agent_name: i % 2 ? "Acme caller" : "Other",
  start_time_unix_secs: Date.parse("2026-12-03T01:00:00Z") / 1000 + i, call_duration_secs: 60,
  message_count: i < 30 ? 3 : 8, // first 30 are too short: the rule is MORE than 3 messages
  status: "done", call_successful: i % 4 === 1 ? "success" : "failure",
}));
const api = fakeApi(acts, convs, [{ _id: "cam_a", name: A[1], status: "running" }]);
const sync = (now = NOW) => runSync({ lemlistKey: "k", elevenKey: "k", fetchFn: api, now });
const count = async (t: string) => Number((await q<{ n: number }>(`select count(*)::int n from ${t}`))[0].n);
const all = (over: Partial<Sel> = {}): Sel => ({ from: null, to: "2026-12-04", channel: "all", sprint: null, ...over });

let acme: ClientPayload, globex: ClientPayload, team: TeamPayload, files: Record<string, unknown>;
beforeAll(async () => {
  await openDb();
  await applyClients(cfg);
  expect(await sync()).toMatchObject({ ok: true, backfillDone: true });
  const res = await sync(new Date(NOW.getTime() - 1)); // second run: nothing new
  files = await buildPayloads(cfg, res, NOW);
  acme = files[TOK.acme] as ClientPayload; globex = files[TOK.globex] as ClientPayload; team = files[TOK.team] as TeamPayload;
});

test("full history loads once, a repeat sync adds no duplicates", async () => {
  expect(await count("activities")).toBe(acts.length);
  expect(await count("calls")).toBe(130);
  expect((await q<{ status: string }>(`select status from campaigns where id='cam_a'`))[0].status).toBe("running");
});

test("the store survives a save and reload", async () => {
  const saved = await dumpStore();
  await openDb(saved);
  expect(await count("activities")).toBe(acts.length);
  expect((await sync(new Date(NOW.getTime() + 3600_000))).ok).toBe(true);
  expect(await count("activities")).toBe(acts.length);
});

test("client file: no people, no notes, no other client; meeting company only when allowed", () => {
  const text = JSON.stringify(acme);
  expect(acme.meetings.map((m) => m.company)).toEqual(["Secret Co", null, null]);
  expect(JSON.stringify(globex.meetings)).not.toContain("company");
  for (const secret of ["Secret Person", "private note", "Globex", "h1", "act_", "lea_", TOK.globex, TOK.team]) expect(text, secret).not.toContain(secret);
  expect(Object.keys(files).sort()).toEqual(Object.values(TOK).sort());
  expect(text).not.toContain(A[1]);
  expect(team.campaignNames[TOK.acme].map((c) => c.name)).toEqual([A[1]]);
  expect(team.meetings.find((m) => m.lead === "Secret Person")).toMatchObject({ client: "Acme", note: "private note" });
});

test("KPIs: each lead once, bots out, calls need more than 3 messages", () => {
  const k = kpis(acme, all({ from: "2026-11-28" }));
  expect(k).toMatchObject({ emailsSent: 250, emailReplied: 10, interested: 1, invites: 0, reached: 255, replies: 10 });
  expect(k).toMatchObject({ visits: 5, likes: 3, linkedinActions: 8 });
  expect(k.standing).toEqual({ interested: 1, notInterested: 1, unsubscribed: 1, noDecision: 7 });
  expect(k.openRate).toBeCloseTo(0.4);
  // The Acme agent has the odd-numbered calls (65). 15 of them have only 3 messages.
  expect(k).toMatchObject({ calls: 50, successful: 25, talkSecs: 3000, outreach: 250 + 8 + 50 });
  expect(campaignRows(acme, all(), team.campaignNames[TOK.acme]).map((r) => [r.name, r.sent, r.opened, r.replied])).toEqual([[A[1], 250, 100, 10]]);
});

test("timeframe, channel and sprint filters change the numbers", () => {
  expect(kpis(globex, all())).toMatchObject({ emailsSent: 1, invites: 40, accepted: 10, calls: 0 });
  expect(kpis(globex, all()).acceptRate).toBeCloseTo(0.25);
  expect(kpis(globex, all({ from: "2026-11-28" }))).toMatchObject({ emailsSent: 0, invites: 40 });
  expect(kpis(acme, all({ channel: "linkedin" }))).toMatchObject({ emailsSent: 0, linkedinActions: 8, calls: 0, interested: 0 });
  expect(kpis(acme, all({ channel: "calls" }))).toMatchObject({ emailsSent: 0, calls: 50, outreach: 50 });
  expect(kpis(acme, all({ from: "2026-12-01", to: "2026-12-01" }))).toMatchObject({ emailsSent: 250, replies: 0, calls: 0 });
  expect(kpis(acme, all({ sprint: 48 }))).toMatchObject({ emailsSent: 0, calls: 0 });
});

test("days and weeks follow the report timezone, gaps are filled", () => {
  expect(dayStart("2026-12-01", "Asia/Singapore").toISOString()).toBe("2026-11-30T16:00:00.000Z");
  expect(mondayOf("2026-12-04")).toBe("2026-11-30");
  const r = rangeOf("7d", "2026-12-04");
  expect(r).toMatchObject({ from: "2026-11-28", to: "2026-12-04", prev: { from: "2026-11-21", to: "2026-11-27" } });
  const d = series(acme, all({ from: r.from }), "day");
  expect(d.map((x) => x.key)).toEqual(["2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
  expect(d[3]).toMatchObject({ email: 250, linkedin: 8, touched: 255 });
  expect(d[5]).toMatchObject({ emailReplies: 10, calls: 50, interested: 1 });
  const w = series(globex, all(), "week");
  expect(w[0]).toMatchObject({ key: "2026-09-28", email: 1 });
  expect(w.at(-1)).toMatchObject({ key: "2026-11-30", linkedin: 40, outreach: 40 });
});

test("meetings: BANT total, qualified line, client separation", () => {
  expect(bantTotal({ budget: 2, authority: 3, need: 2, timeline: 1 })).toBe(8);
  expect(bantTotal({ budget: 2, authority: null, need: 2, timeline: 1 })).toBeNull();
  expect(acme.meetings).toHaveLength(3);
  // Future booking (6 of 12, qualified) and the open item are in; the January one is before the timeframe.
  expect(meetingStats(acme.meetings, "2026-11-28")).toMatchObject({ booked: 1, qualified: 1, inProcess: 1, scored: 1 });
  expect(meetingStats(acme.meetings, null)).toMatchObject({ booked: 2, qualified: 2 });
  expect(meetingStats(globex.meetings, null)).toMatchObject({ booked: 1, qualified: 0 });
});

test("companies this week: once each, A to Z, and off when switched off", () => {
  expect(acme.weekStart).toBe("2026-11-30");
  expect(acme.companies).toEqual([{ company: "alpha clinic", people: 1 }, { company: "Zeta Law", people: 2 }]);
  expect(globex.companies).toBeNull();
});

test("team file lists what needs attention", () => {
  expect(team.unassignedCampaigns).toEqual(["Scratch test"]);
  expect(team.unmappedAgents).toEqual([{ id: "agent_b", name: "Other", calls: 65 }]);
  expect(team.clients.map((c) => c.name)).toEqual(["Acme", "Globex"]);
});

test("a failing API marks the run as failed and the files say so", async () => {
  const bad = (async () => new Response("no", { status: 401 })) as typeof fetch;
  const r = await runSync({ lemlistKey: "k", fetchFn: bad, now: NOW });
  expect(r.ok).toBe(false);
  expect(r.errors.join()).toContain("401");
  expect(((await buildPayloads(cfg, r, NOW))[TOK.acme] as ClientPayload).syncOk).toBe(false);
});

test("config is checked before use", () => {
  expect(() => parseConfig(JSON.stringify({ teamToken: "short", clients: [{ name: "A", prefixes: ["A"], token: TOK.acme }] }))).toThrow(/24\+/);
  expect(() => parseConfig(JSON.stringify({ teamToken: TOK.acme, clients: [{ name: "A", prefixes: ["A"], token: TOK.acme }] }))).toThrow(/differ/);
});

test("booked meetings come from the inbox tag", async () => {
  const { meetingsFromInbox } = await import("@/lib/inbox");
  const { lemlist } = await import("@/lib/apis");
  const camp = (await q<{ id: string; client: string | null }>(`select ca.id, c.name client from campaigns ca left join clients c on c.id=ca.client_id`));
  const acme = camp.find((c) => c.client === "Acme")!.id, globex = camp.find((c) => c.client === "Globex")!.id, none = camp.find((c) => !c.client)?.id;
  const lead = (await q<{ lead_id: string; lead_company: string }>(`select lead_id, lead_company from activities where campaign_id=$1 and lead_company is not null limit 1`, [acme]))[0];
  const conv = (id: string, labels: string[], at = "2026-12-01T18:30:00Z") => ({ contactId: id, labels, lastRepliedAt: at, contact: { fullName: "Person " + id } });
  let lookups = 0;
  const inbox = {
    labels: [{ _id: "lbl_other", name: "Interested" }, { _id: "lbl_b", name: " Meeting  Booked" }],
    users: {
      u1: [conv("c1", ["lbl_b"]), conv("c2", ["lbl_other"]), conv("c3", ["lbl_b", "lbl_other"]), conv("c4", [])],
      u2: [conv("c1", ["lbl_b"], "2026-12-02T01:00:00Z"), conv("c5", ["lbl_b"]), conv("c6", ["lbl_b"]), conv("c7", ["lbl_b"])],
    },
    msgs: {
      // Replied to Acme last, though the newest message is a Globex send.
      c1: [{ type: "emailsSent", createdAt: "2026-12-03T00:00:00Z", campaignId: globex }, { type: "emailsReplied", createdAt: "2026-12-02T00:00:00Z", campaignId: acme, leadId: lead.lead_id },
        { type: "linkedinReplied", createdAt: "2026-11-01T00:00:00Z", campaignId: globex }],
      c3: [{ type: "emailsSent", createdAt: "2026-12-01T00:00:00Z", campaignId: globex }],
      c5: none ? [{ type: "emailsReplied", createdAt: "2026-12-01T00:00:00Z", campaignId: none }] : [],
      c6: [],
      c7: [{ type: "linkedinReplied", createdAt: "2026-12-01T00:00:00Z" }],
    },
    contacts: {
      c1: { fields: { bantBudget: 1, bantAuthority: "3", bantNeed: 3, bantTimeline: 1 } } as object, // scored already: Claude is not asked
      c3: { fields: { bantBudget: 2, bantAuthority: 9, jobTitle: "Founder" } } as object, // half scored, one out of range
      c7: { campaigns: [{ campaignId: "cam_unknown" }, { campaignId: globex }] } as object, // chat has no text: nothing to score
    } as Record<string, object>,
  };
  (inbox.msgs.c3[0] as Record<string, string>).message = "<p>Hi, how does&nbsp;Friday sound?</p>";
  (inbox.msgs.c3 as object[]).push({ type: "emailsReplied", createdAt: "2026-12-01T10:00:00Z", campaignId: globex, subject: "Re: hello", message: "<div>Yes. We have budget<br>approved.</div>" });
  const asked: string[] = [];
  const scorer = async (chat: string, title: string) => { asked.push(`${title}|${chat}`); return { budget: 3, authority: 3, need: 2, timeline: 2 }; };
  const base = fakeApi([], [], [], inbox);
  const api = lemlist("k", (async (u: string | URL, init?: RequestInit) => { if (/\/api\/inbox\/c/.test(String(u))) lookups++; return base(u, init); }) as typeof fetch);
  const r = await meetingsFromInbox(api, { ...cfg, timezone: "Asia/Singapore" }, {}, scorer);
  expect(r.meetings).toEqual([
    { client: "Acme", lead: "Person c1", status: "booked", company: lead.lead_company, contactId: "c1", date: "2026-12-02", budget: 1, authority: 3, need: 3, timeline: 1 },
    { client: "Globex", lead: "Person c3", status: "booked", contactId: "c3", date: "2026-12-02", budget: 2, authority: 3, need: 2, timeline: 2 }, // Claude filled the three empty parts, the typed 2 stays; 18:30 UTC is the next day in Singapore
    { client: "Globex", lead: "Person c7", status: "booked", contactId: "c7", date: "2026-12-02" }, // no campaign on the messages: taken from the contact
  ]);
  expect(r.scored).toEqual({ had: 1, ai: 1, none: 1, failed: 0, noText: 1 });
  expect(asked).toEqual(["Founder|US: Hi, how does Friday sound?\nPROSPECT: Re: hello: Yes. We have budget approved."]);
  expect((inbox.contacts.c3 as { fields: object }).fields).toMatchObject({ bantBudget: 2, bantAuthority: 3, bantNeed: 2, bantTimeline: 2 }); // written back to lemlist
  expect(r.problems).toHaveLength(1);
  expect(r.problems[0]).toMatch(/^2 tagged chats are not counted/);
  expect(lookups).toBe(7); // five chats looked up, two read again for scoring
  await meetingsFromInbox(api, cfg, r.cache, scorer);
  expect(lookups).toBe(9); expect(asked).toHaveLength(1); // nothing is scored twice; the chat with no text is read again // only the one still without a campaign is looked up again
  expect((await meetingsFromInbox(api, { ...cfg, meetingTag: "won" })).problems[0]).toContain('"won"');
});

test("score edits from the team page are checked before they reach lemlist", async () => {
  const { parseEdits } = await import("@/lib/inbox");
  expect(parseEdits('[{"c":"ctc_abc123","b":1,"a":3,"n":2,"t":2},{"c":"ctc_abc124","b":0,"a":3,"n":2,"t":2},{"c":"x; rm -rf","b":1,"a":1,"n":1,"t":1},{"c":"ctc_abc125","b":"2","a":1,"n":1,"t":1}]'))
    .toEqual([{ contactId: "ctc_abc123", fields: { bantBudget: 1, bantAuthority: 3, bantNeed: 2, bantTimeline: 2 } }]);
  expect(parseEdits("not json")).toEqual([]); expect(parseEdits('{"c":1}')).toEqual([]);
});

test("the Claude scorer skips the thinking block and reads the JSON answer", async () => {
  const { claudeScorer } = await import("@/lib/apis");
  let body: { model?: string; max_tokens?: number } = {};
  const reply = (content: object[], stop_reason = "end_turn") => (async (_u: unknown, init?: RequestInit) => { body = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5", content, stop_reason, usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200, headers: { "content-type": "application/json" } }); }) as unknown as typeof fetch;
  const good = [{ type: "thinking", thinking: "", signature: "x" }, { type: "text", text: 'Here: {"budget":1,"authority":3,"need":2,"timeline":3}' }];
  expect(await claudeScorer("k", reply(good))("PROSPECT: yes", "CEO")).toEqual({ budget: 1, authority: 3, need: 2, timeline: 3 });
  expect(body.model).toBe("claude-haiku-5-5"); expect(body.max_tokens).toBeGreaterThan(1000);
  expect(await claudeScorer("k", reply([{ type: "text", text: '{"budget":4,"authority":3,"need":2,"timeline":3}' }]))("x", "")).toBeNull();
  expect(await claudeScorer("k", reply([], "refusal"))("x", "")).toBeNull();
});
