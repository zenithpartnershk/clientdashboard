// Made-up clients and numbers, so the pages can be looked at with no API keys:  npm run demo && npm run dev
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { parseConfig } from "../src/lib/config.ts";
import { applyClients, openDb } from "../src/lib/db.ts";
import { buildPayloads } from "../src/lib/export.ts";
import { runSync } from "../src/lib/sync.ts";
import { fakeApi, type FakeAct, type FakeConv } from "./fake-api.ts";

const cfg = parseConfig(JSON.stringify({
  teamToken: "demo-team-000000000000000000",
  clients: [
    { name: "Acme Demo", prefixes: ["Acme"], token: "demo-acme-000000000000000000", agents: ["Acme caller"] },
    { name: "Globex Demo", prefixes: ["Globex"], token: "demo-globex-0000000000000000" },
  ],
  meetings: [
    { client: "Acme Demo", lead: "Demo Lead 12", company: "Demo Co 12", status: "booked", date: new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), note: "Met on video. Wants a proposal.", budget: 3, authority: 3, need: 2, timeline: 2 },
    { client: "Acme Demo", lead: "Demo Lead 48", contactId: "ctc_demo48", company: "Demo Co 8", status: "booked", date: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), budget: 1, authority: 2, need: 1, timeline: 1 },
    { client: "Acme Demo", lead: "Demo Lead 5", contactId: "ctc_demo05", company: "Demo Co 5", status: "booked", date: new Date(Date.now() - 1 * 864e5).toISOString().slice(0, 10), budget: 3, authority: 3, need: 3, timeline: 2 },
    { client: "Acme Demo", lead: "Demo Lead 20", company: "Demo Co 20", status: "booked", date: new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10), budget: 2, authority: 3, need: 3, timeline: 3 },
    { client: "Acme Demo", lead: "Demo Lead 21", company: "Demo Co 21", status: "booked", date: new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), budget: 2, authority: 2, need: 2, timeline: 1 },
    { client: "Acme Demo", lead: "Demo Lead 22", company: "Demo Co 22", status: "booked", date: new Date(Date.now() - 4 * 864e5).toISOString().slice(0, 10), budget: 3, authority: 3, need: 2, timeline: 2 },
    { client: "Acme Demo", lead: "Demo Lead 23", company: "Demo Co 23", status: "booked", date: new Date(Date.now() - 5 * 864e5).toISOString().slice(0, 10), budget: 1, authority: 3, need: 3, timeline: 2 },
    { client: "Acme Demo", lead: "Demo Lead 77", company: "Demo Co 37", status: "in_process", note: "Agreed to a call, time open" },
  ],
}));
const rnd = (n: number) => Math.floor(Math.random() * n);
const acts: FakeAct[] = [];
for (const [id, name] of [["c1", "Acme Email Sprint 49"], ["c2", "Acme Linkedin Sprint 49"], ["c3", "Acme Email Sprint 48"], ["c4", "Globex Email Sprint 49"], ["c5", "Globex Linkedin Sprint 48"], ["c6", "Scratch test"]]) {
  for (let lead = 0; lead < 180; lead++) {
    const t0 = Date.now() - rnd(20 * 864e5) - 36e5;
    const ev = (type: string, after: number) => acts.push({ _id: `a${acts.length}`, type, campaignId: id, campaignName: name, leadId: `${id}_${lead}`, leadCompanyName: `Demo Co ${lead % 40}`, isFirst: true, createdAt: new Date(Math.min(t0 + after, Date.now() - 1000)).toISOString() });
    if (/Linkedin/.test(name)) {
      ev("linkedinVisitDone", -864e5); if (rnd(100) < 30) ev("linkedinLikeLastPostDone", -8e7); ev("linkedinInviteDone", 0);
      if (rnd(100) < 35) { ev("linkedinInviteAccepted", 864e5); ev("linkedinSent", 2 * 864e5); if (rnd(100) < 25) { ev("linkedinReplied", 3 * 864e5); if (rnd(100) < 40) ev("linkedinInterested", 3 * 864e5 + 6e4); } }
    } else {
      ev("emailsSent", 0); if (rnd(100) < 55) ev("emailsOpened", 36e5); if (rnd(100) < 2) ev("emailsBounced", 6e4);
      if (rnd(100) < 7) { ev("emailsReplied", 864e5); const r = rnd(100); ev(r < 40 ? "emailsInterested" : r < 65 ? "emailsNotInterested" : r < 72 ? "emailsUnsubscribed" : "emailsOpened", 864e5 + 6e4); }
    }
  }
}
const convs: FakeConv[] = Array.from({ length: 120 }, (_, i) => ({
  conversation_id: `v${i}`, agent_id: i % 3 ? "ag1" : "ag2", agent_name: i % 3 ? "Acme caller" : "Unassigned caller",
  start_time_unix_secs: Math.floor((Date.now() - rnd(20 * 864e5)) / 1000), call_duration_secs: rnd(240), message_count: rnd(12), status: "done", call_successful: rnd(100) < 30 ? "success" : "failure",
}));

await openDb();
await applyClients(cfg);
const res = await runSync({ lemlistKey: "demo", elevenKey: "demo", fetchFn: fakeApi(acts, convs) });
rmSync("public/data", { recursive: true, force: true });
mkdirSync("public/data", { recursive: true });
for (const [token, p] of Object.entries(await buildPayloads(cfg, res))) writeFileSync(`public/data/${token}.json`, JSON.stringify(p));
console.log("Demo data written. Team page: /?c=" + cfg.teamToken);
for (const c of cfg.clients) console.log(`${c.name}: /?c=${c.token}`);
process.exit(0);
