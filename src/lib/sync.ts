import { q } from "./db";
import { lemlist, elevenlabs, type LemlistActivity } from "./apis";
import { parseCampaignName, type ClientPrefix } from "./parse";

type Opts = { lemlistKey?: string; elevenKey?: string; fetchFn?: typeof fetch; budgetMs?: number; now?: Date };
export type SyncResult = { ok: boolean; activities: number; calls: number; backfillDone: boolean; errors: string[] };

export const getState = async (k: string) => (await q<{ value: string }>(`select value from sync_state where key=$1`, [k]))[0]?.value;
export const setState = (k: string, v: string) =>
  q(`insert into sync_state (key,value) values ($1,$2) on conflict (key) do update set value=excluded.value`, [k, v]);

export async function upsertCampaigns(rows: { id: string; name: string; status?: string | null; createdAt?: string | null }[]) {
  if (!rows.length) return;
  const clients = await q<ClientPrefix>(`select id, prefixes from clients`);
  const data = rows.map((r) => ({ ...r, ...parseCampaignName(r.name, clients) }));
  // Status and created_at only come from the campaign list; rows seen via activities must not wipe them.
  await q(
    `insert into campaigns (id, name, status, created_at, client_id, channel, sprint, variant)
     select id, name, status, "createdAt", "clientId", channel, sprint, variant
     from json_to_recordset($1::json) as x(id text, name text, status text, "createdAt" timestamptz, "clientId" int, channel text, sprint int, variant text)
     on conflict (id) do update set name=excluded.name, status=coalesce(excluded.status, campaigns.status),
       created_at=coalesce(excluded.created_at, campaigns.created_at),
       client_id=excluded.client_id, channel=excluded.channel, sprint=excluded.sprint, variant=excluded.variant`,
    [JSON.stringify(data)],
  );
}

/** Re-run the name parser over stored campaigns (after a client's prefixes change). */
export async function reparseCampaigns() {
  await upsertCampaigns(await q(`select id, name from campaigns`));
}

async function upsertActivities(acts: LemlistActivity[]) {
  const rows = acts.filter((a) => a._id && a.campaignId && a.createdAt);
  if (!rows.length) return 0;
  const names = new Map<string, string>();
  for (const a of rows) { const n = a.campaignName ?? a.name; if (n) names.set(a.campaignId!, n); }
  const known = new Set((await q<{ id: string }>(`select id from campaigns where id in (select json_array_elements_text($1::json))`, [JSON.stringify([...names.keys()])])).map((r) => r.id));
  await upsertCampaigns([...names].filter(([id]) => !known.has(id)).map(([id, name]) => ({ id, name })));
  await q(
    `insert into activities (id, campaign_id, lead_id, type, created_at, is_first, bot, lead_company)
     select * from json_to_recordset($1::json) as x(id text, campaign_id text, lead_id text, type text, created_at timestamptz,
       is_first boolean, bot boolean, lead_company text)
     on conflict (id) do nothing`,
    [JSON.stringify(rows.map((a) => ({
      id: a._id, campaign_id: a.campaignId, lead_id: a.leadId ?? null, type: a.type, created_at: a.createdAt,
      is_first: a.isFirst ?? null, bot: a.bot ?? null, lead_company: a.leadCompanyName ?? null,
    })))],
  );
  return rows.length;
}

export async function runSync(opts: Opts = {}): Promise<SyncResult> {
  const now = opts.now ?? new Date();
  const deadline = Date.now() + (opts.budgetMs ?? 45_000);
  const left = () => Date.now() < deadline;
  const res: SyncResult = { ok: true, activities: 0, calls: 0, backfillDone: false, errors: [] };

  // ElevenLabs first: it is the small one.
  if (opts.elevenKey) {
    try {
      const el = elevenlabs(opts.elevenKey, opts.fetchFn);
      const agents = await el.agents();
      await q(
        `insert into agents (id, name) select agent_id, name from json_to_recordset($1::json) as x(agent_id text, name text)
         on conflict (id) do update set name=excluded.name`,
        [JSON.stringify(agents)],
      );
      const last = await getState("el_last");
      let cursor = await getState("el_cursor");
      const afterUnix = last ? Number(last) - 86_400 : undefined; // 1 day overlap picks up calls that were still in progress
      let finished = false;
      while (left()) {
        const page = await el.conversations({ afterUnix, cursor: cursor || undefined });
        if (page.conversations.length) {
          await q(
            `insert into agents (id, name) select distinct agent_id, coalesce(agent_name, agent_id)
             from json_to_recordset($1::json) as x(agent_id text, agent_name text) on conflict (id) do nothing`,
            [JSON.stringify(page.conversations)],
          );
          await q(
            `insert into calls (id, agent_id, started_at, duration_secs, message_count, status, successful)
             select conversation_id, agent_id, to_timestamp(start_time_unix_secs), coalesce(call_duration_secs,0), message_count, status, call_successful
             from json_to_recordset($1::json) as x(conversation_id text, agent_id text, start_time_unix_secs bigint,
                    call_duration_secs int, message_count int, status text, call_successful text)
             on conflict (id) do update set duration_secs=excluded.duration_secs, message_count=excluded.message_count, status=excluded.status,
               successful=excluded.successful`,
            [JSON.stringify(page.conversations)],
          );
          res.calls += page.conversations.length;
        }
        if (!page.has_more || !page.next_cursor) { finished = true; break; }
        cursor = page.next_cursor;
        await setState("el_cursor", cursor);
      }
      if (finished) {
        await setState("el_cursor", "");
        await setState("el_last", String(Math.floor(now.getTime() / 1000)));
      }
    } catch (e) { res.errors.push("ElevenLabs: " + (e as Error).message); }
  }

  if (opts.lemlistKey) {
    try {
      const ll = lemlist(opts.lemlistKey, opts.fetchFn);
      try {
        const cs = await ll.campaigns();
        await upsertCampaigns(cs.map((c) => ({ id: c._id, name: c.name, status: c.status, createdAt: c.createdAt })));
      } catch (e) { res.errors.push("Lemlist campaign list: " + (e as Error).message); }

      // New activity since the last run (2h overlap; duplicates are ignored on insert).
      const last = await getState("lemlist_last");
      if (!last) {
        await setState("lemlist_last", now.toISOString());
        await setState("lemlist_backfill", now.toISOString());
      } else {
        const minDate = new Date(new Date(last).getTime() - 2 * 3600_000).toISOString();
        let offset = 0, complete = false;
        while (left()) {
          const page = await ll.activities({ minDate, offset });
          if (!page.length) { complete = true; break; }
          res.activities += await upsertActivities(page);
          offset += page.length;
        }
        if (complete) await setState("lemlist_last", now.toISOString());
      }

      // History: walk backwards from the first run, a slice per run, until the API has no more.
      let cursor = (await getState("lemlist_backfill"))!;
      let offset = 0, prevOldest = "";
      while (cursor !== "done" && left()) {
        const page = await ll.activities({ maxDate: cursor, offset });
        if (!page.length) { cursor = "done"; await setState("lemlist_backfill", cursor); break; }
        res.activities += await upsertActivities(page);
        const oldest = page.reduce((m, a) => (a.createdAt < m ? a.createdAt : m), page[0].createdAt);
        if (oldest === prevOldest) offset += page.length; // a whole page shares one timestamp: page through it
        else {
          offset = 0; prevOldest = oldest;
          cursor = new Date(new Date(oldest).getTime() + 1).toISOString(); // +1ms: safe whether maxDate is inclusive or not
          await setState("lemlist_backfill", cursor);
        }
      }
      res.backfillDone = cursor === "done";
    } catch (e) { res.errors.push("Lemlist: " + (e as Error).message); }
  } else res.errors.push("LEMLIST_API_KEY is not set");

  res.ok = res.errors.length === 0;
  if (res.ok) await setState("last_ok", now.toISOString());
  return res;
}
