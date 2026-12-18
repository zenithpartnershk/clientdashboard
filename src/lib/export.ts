// Turns the store into the static JSON files the pages load: one per client, one for the team.
import type { Config } from "./config";
import { q } from "./db";
import { dayStart, mondayOf, ymd } from "./dates";
import { TYPES, normType, type ClientPayload, type MeetingRow, type TeamPayload } from "./payload";
import type { SyncResult } from "./sync";

export async function buildPayloads(cfg: Config, sync: Pick<SyncResult, "ok" | "errors" | "backfillDone">, now = new Date()) {
  const tz = cfg.timezone || "Asia/Singapore";
  const minMsgs = cfg.minCallMessages ?? 3;
  const today = ymd(now, tz), weekStart = mondayOf(today);
  const lastOkAt = (await q<{ value: string }>(`select value from sync_state where key='last_ok'`))[0]?.value ?? null;
  const base = { tz, generatedAt: now.toISOString(), syncOk: sync.ok, lastOkAt };
  const agents = await q<{ id: string; name: string }>(`select id, name from agents`);
  const files: Record<string, ClientPayload | TeamPayload> = {};
  const campaignNames: TeamPayload["campaignNames"] = {};
  const mapped = new Set<string>();

  for (const c of cfg.clients) {
    const [row] = await q<{ id: number }>(`select id from clients where name=$1`, [c.name]);
    const campaigns = await q<{ id: string; name: string; channel: string; sprint: number | null; status: string | null }>(
      `select id, name, channel, sprint, status from campaigns where client_id=$1 order by sprint desc nulls last, name`, [row.id]);
    const campIdx = new Map(campaigns.map((x, i) => [x.id, i]));

    const raw = await q<{ day: string; type: string; lead_id: string | null; campaign_id: string; n: number }>(
      `select to_char(a.created_at at time zone $2, 'YYYY-MM-DD') as day, a.type, a.lead_id, a.campaign_id, count(*)::int n
       from activities a join campaigns c on c.id=a.campaign_id
       where c.client_id=$1 and not coalesce(a.bot,false) and a.created_at < $3
       group by 1,2,3,4 order by 1`, [row.id, tz, now]);
    const mine = (c.agents ?? []).map((s) => s.toLowerCase());
    const agentIds = agents.filter((a) => mine.includes(a.id.toLowerCase()) || mine.includes(a.name.toLowerCase())).map((a) => a.id);
    agentIds.forEach((id) => mapped.add(id));
    const calls = agentIds.length ? await q<{ day: string; duration_secs: number; successful: string | null }>(
      `select to_char(started_at at time zone $2, 'YYYY-MM-DD') as day, duration_secs, successful from calls
       where agent_id in (select json_array_elements_text($1::json)) and coalesce(message_count,0) > $3 and started_at < $4 order by 1`,
      [JSON.stringify(agentIds), tz, minMsgs, now]) : [];

    const day0 = [raw[0]?.day, calls[0]?.day, today].filter(Boolean).sort()[0]!;
    const off = (d: string) => Math.round((Date.parse(d) - Date.parse(day0)) / 86_400_000);
    const leadNo = new Map<string, number>();
    const merged = new Map<string, [number, number, number, number, number]>();
    for (const r of raw) {
      const t = normType(r.type);
      if (!t) continue;
      const lead = r.lead_id ?? `?${r.campaign_id}`;
      if (!leadNo.has(lead)) leadNo.set(lead, leadNo.size);
      const e: [number, number, number, number, number] = [off(r.day), TYPES.indexOf(t), leadNo.get(lead)!, campIdx.get(r.campaign_id)!, r.n];
      const key = e.slice(0, 4).join(",");
      const had = merged.get(key);
      if (had) had[4] += r.n; else merged.set(key, e);
    }

    const companies = c.showCompanies === false ? null : await q<{ company: string; people: number }>(
      `select min(a.lead_company) company, count(distinct a.lead_id)::int people
       from activities a join campaigns c on c.id=a.campaign_id
       where c.client_id=$1 and a.created_at >= $2 and a.created_at < $3 and nullif(trim(a.lead_company),'') is not null
         and (a.type in ('emailsSent','linkedinInviteDone','linkedinSent','linkedinVoiceNoteDone','linkedinVisitDone') or a.type like 'linkedinLike%Done')
       group by lower(trim(a.lead_company)) order by lower(trim(a.lead_company))`, [row.id, dayStart(weekStart, tz), now]);

    campaignNames[c.token] = campaigns.map(({ name, status }) => ({ name, status }));
    files[c.token] = {
      kind: "client", name: c.name, ...base, minCallMessages: minMsgs,
      campaigns: campaigns.map(({ channel, sprint }) => ({ channel, sprint })),
      day0, ev: [...merged.values()], calls: calls.map((k) => [off(k.day), k.duration_secs, k.successful === "success" ? 1 : 0]),
      // Clients get scores, dates and the company (unless switched off). Never the person or the note.
      meetings: meetingRows(cfg, c.name, false, c.showCompanies !== false), companies, weekStart,
    };
  }

  const callCounts = await q<{ agent_id: string; n: number }>(`select agent_id, count(*)::int n from calls group by 1`);
  files[cfg.teamToken] = {
    kind: "team", ...base, errors: sync.errors, backfillDone: sync.backfillDone,
    clients: cfg.clients.map((c) => ({ name: c.name, token: c.token })),
    meetings: meetingRows(cfg, null, true), campaignNames,
    unassignedCampaigns: (await q<{ name: string }>(`select name from campaigns where client_id is null order by name limit 200`)).map((r) => r.name),
    unmappedAgents: agents.filter((a) => !mapped.has(a.id)).map((a) => ({ ...a, calls: callCounts.find((x) => x.agent_id === a.id)?.n ?? 0 })),
    typeCounts: await q(`select type, count(*)::int n from activities group by type order by n desc`),
  };
  return files;
}

function meetingRows(cfg: Config, client: string | null, withNames: boolean, withCompany = withNames): MeetingRow[] {
  const s = (v?: number) => (v != null && v >= 1 && v <= 3 ? Math.round(v) : null);
  return (cfg.meetings ?? []).filter((m) => client == null || m.client === client).map((m) => ({
    status: m.status === "booked" ? "booked" : "in_process", date: m.date && /^\d{4}-\d{2}-\d{2}$/.test(m.date) ? m.date : null,
    budget: s(m.budget), authority: s(m.authority), need: s(m.need), timeline: s(m.timeline),
    ...(withCompany ? { company: m.company ?? null } : {}),
    ...(withNames ? { lead: m.lead, note: m.note ?? null, client: m.client, contactId: m.contactId ?? null } : {}),
  }));
}
