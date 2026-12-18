// Thin fetchers for the two outside APIs. Shapes checked against live Lemlist responses
// and the official ElevenLabs SDK types (Dec 2026).
import Anthropic from "@anthropic-ai/sdk";
type FetchFn = typeof fetch;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(fetchFn: FetchFn, url: string, headers: Record<string, string>) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetchFn(url, { headers, cache: "no-store" });
    if (res.status === 429 && attempt < 5) {
      await sleep(Math.min(Number(res.headers.get("retry-after")) || 2, 10) * 1000);
      continue;
    }
    if (!res.ok) throw new Error(`${new URL(url).host} ${new URL(url).pathname} -> HTTP ${res.status}`);
    return res.json();
  }
}

export type LemlistActivity = {
  _id: string; type: string; createdAt: string; campaignId?: string; leadId?: string;
  isFirst?: boolean; bot?: boolean; sequenceStep?: number; sendUserName?: string;
  leadFirstName?: string; leadLastName?: string; leadCompanyName?: string;
  name?: string; campaignName?: string;
};
export type LemlistCampaign = { _id: string; name: string; status?: string; createdAt?: string };
export type InboxConv = { contactId?: string; labels?: string[]; lastRepliedAt?: string; lastActivityAt?: string; contact?: { fullName?: string; email?: string } };
export type InboxMsg = { type?: string; createdAt?: string; campaignId?: string; leadId?: string; subject?: string; message?: string; body?: string; text?: string };

export function lemlist(apiKey: string, fetchFn: FetchFn = fetch) {
  const headers = { Authorization: "Basic " + Buffer.from(":" + apiKey).toString("base64") };
  const base = "https://api.lemlist.com/api";
  return {
    /** Newest first. minDate / maxDate bound createdAt. */
    activities(p: { minDate?: string; maxDate?: string; offset?: number; limit?: number }): Promise<LemlistActivity[]> {
      const qs = new URLSearchParams({ version: "v2", limit: String(p.limit ?? 100), offset: String(p.offset ?? 0) });
      if (p.minDate) qs.set("minDate", p.minDate);
      if (p.maxDate) qs.set("maxDate", p.maxDate);
      return getJson(fetchFn, `${base}/activities?${qs}`, headers);
    },
    async campaigns(): Promise<LemlistCampaign[]> {
      const all = new Map<string, LemlistCampaign>();
      for (let page = 1; page <= 50; page++) {
        const data = await getJson(fetchFn, `${base}/campaigns?version=v2&limit=100&page=${page}`, headers);
        const rows: LemlistCampaign[] = Array.isArray(data) ? data : (data.campaigns ?? []);
        const before = all.size;
        for (const r of rows) all.set(r._id, r);
        if (rows.length === 0 || all.size === before) break; // empty page, or the API ignored "page"
      }
      return [...all.values()];
    },
    /** Inbox tags (lemlist calls them labels). */
    inboxLabels: (): Promise<{ _id: string; name: string }[]> => getJson(fetchFn, `${base}/inbox/labels`, headers),
    teamUserIds: async (): Promise<string[]> => (await getJson(fetchFn, `${base}/team`, headers)).userIds ?? [],
    /** Every conversation in one user's inbox. Each carries the ids of its tags in "labels". */
    async inbox(userId: string): Promise<InboxConv[]> {
      const out: InboxConv[] = [];
      for (let page = 1; page <= 200; page++) {
        const r = await getJson(fetchFn, `${base}/inbox?userId=${encodeURIComponent(userId)}&limit=100&page=${page}`, headers);
        out.push(...(r.data ?? []));
        if (!r.data?.length || page >= (r.pagination?.totalPages ?? 1)) break;
      }
      return out;
    },
    /** A contact's campaign ids and its field values (standard and custom, by field name). */
    async contact(contactId: string): Promise<{ campaigns: string[]; fields: Record<string, unknown> }> {
      const c = await getJson(fetchFn, `${base}/contacts/${encodeURIComponent(contactId)}`, headers);
      const campaigns = (Array.isArray(c?.campaigns) ? c.campaigns : []).map((x: unknown) =>
        typeof x === "string" ? x : (x as { campaignId?: string; _id?: string; id?: string })?.campaignId ?? (x as { _id?: string })?._id ?? (x as { id?: string })?.id)
        .filter((x: unknown): x is string => typeof x === "string" && x.startsWith("cam_"));
      return { campaigns, fields: c?.fields && typeof c.fields === "object" ? c.fields : {} };
    },
    /** Write field values onto a contact. "fillEmptyOnly" never replaces a value that is already there. */
    async setContactFields(contactId: string, fields: Record<string, number | string>, strategy: "fillEmptyOnly" | "overwriteIgnoreEmpty" = "overwriteIgnoreEmpty") {
      const res = await fetchFn(`${base}/contacts?updateStrategy=${strategy}`, {
        method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ contactId, ...fields }) });
      if (!res.ok) throw new Error(`api.lemlist.com /api/contacts -> HTTP ${res.status}`);
    },
    inboxMessages: async (contactId: string): Promise<InboxMsg[]> =>
      (await getJson(fetchFn, `${base}/inbox/${encodeURIComponent(contactId)}?limit=50`, headers)).data ?? [],
  };
}

export type ElConversation = {
  conversation_id: string; agent_id: string; agent_name?: string; start_time_unix_secs: number;
  call_duration_secs: number; message_count?: number; status: string; call_successful?: string; direction?: string;
  transcript_summary?: string; call_summary_title?: string;
};

export function elevenlabs(apiKey: string, fetchFn: FetchFn = fetch) {
  const headers = { "xi-api-key": apiKey };
  const base = "https://api.elevenlabs.io/v1/convai";
  return {
    conversations(p: { afterUnix?: number; cursor?: string }): Promise<{ conversations: ElConversation[]; has_more: boolean; next_cursor?: string }> {
      const qs = new URLSearchParams({ page_size: "100", summary_mode: "exclude" });
      if (p.afterUnix) qs.set("call_start_after_unix", String(p.afterUnix));
      if (p.cursor) qs.set("cursor", p.cursor);
      return getJson(fetchFn, `${base}/conversations?${qs}`, headers);
    },
    async agents(): Promise<{ agent_id: string; name: string }[]> {
      const out: { agent_id: string; name: string }[] = [];
      let cursor: string | undefined;
      do {
        const qs = new URLSearchParams({ page_size: "100" });
        if (cursor) qs.set("cursor", cursor);
        const d = await getJson(fetchFn, `${base}/agents?${qs}`, headers);
        out.push(...d.agents);
        cursor = d.has_more ? d.next_cursor : undefined;
      } while (cursor);
      return out;
    },
  };
}

/** Asks Claude to score one conversation. Returns a function, so tests can pass their own. */
export type BantScorer = (chat: string, jobTitle: string) => Promise<{ budget: number; authority: number; need: number; timeline: number } | null>;
export const BANT_PROMPT = `You score BANT for a sales conversation where the prospect agreed to a meeting.
Use only what the PROSPECT wrote, plus their job title for Authority. Lines from US are our own outreach: do not score from them.

Score each part 1, 2 or 3.
Budget: 1 = unknown, nothing said about money. 2 = possible, they ask about price or hint at spend. 3 = confirmed, they state a budget or approved spend.
Authority: 1 = user, no say in buying. 2 = influencer, manager or advisor to the buyer. 3 = decision maker: founder, owner, C-level, director or head of the buying team.
Need: 1 = unknown, no pain stated. 2 = vague pain or general interest. 3 = explicit pain: they name a clear problem or goal.
Timeline: 1 = unknown, no timing given. 2 = vague: "sometime", "next year". 3 = explicit: a date, a set meeting time or a set start.

Reply with JSON only, like {"budget":1,"authority":3,"need":2,"timeline":3}`;
export function claudeScorer(apiKey: string, fetchFn: FetchFn = fetch, model = "claude-haiku-5-5"): BantScorer {
  const client = new Anthropic({ apiKey, fetch: fetchFn });
  return async (chat, jobTitle) => {
    // Thinking is on by default on this model and shares max_tokens with the answer, so leave it room.
    const res = await client.messages.create({
      model, max_tokens: 4000, system: BANT_PROMPT, output_config: { effort: "low" },
      messages: [{ role: "user", content: `Job title: ${jobTitle || "unknown"}\n\nConversation, oldest first:\n${chat}` }] });
    if (res.stop_reason === "refusal") return null;
    const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join(""), j = JSON.parse(text.match(/\{[^}]*\}/)?.[0] ?? "null");
    const ok = (v: unknown) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 3;
    return j && ok(j.budget) && ok(j.authority) && ok(j.need) && ok(j.timeline) ? { budget: j.budget, authority: j.authority, need: j.need, timeline: j.timeline } : null;
  };
}
