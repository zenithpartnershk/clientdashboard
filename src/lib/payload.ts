// The shape of the JSON file each page loads. Shared by the build (Node) and the page (browser).
export const TYPES = [
  "emailsSent", "emailsOpened", "emailsReplied", "emailsBounced", "emailsUnsubscribed",
  "linkedinInviteDone", "linkedinInviteAccepted", "linkedinSent", "linkedinVoiceNoteDone", "linkedinVisitDone", "linkedinLike", "linkedinReplied",
  "int:e", "int:l", "int:o", "not:e", "not:l", "not:o",
] as const;
export type TypeName = (typeof TYPES)[number];

/** Lemlist activity type -> our short list. null = not used by the dashboard. */
export function normType(t: string): TypeName | null {
  const ch = t.startsWith("emails") ? "e" : t.startsWith("linkedin") ? "l" : "o";
  if (/NotInterested$/.test(t)) return `not:${ch}` as TypeName;
  if (/Interested$/.test(t)) return `int:${ch}` as TypeName;
  if (/^linkedinLike.*Done$/.test(t)) return "linkedinLike";
  return (TYPES as readonly string[]).includes(t) ? (t as TypeName) : null;
}

export type MeetingRow = { status: "booked" | "in_process"; date: string | null; budget: number | null; authority: number | null; need: number | null; timeline: number | null;
  /** In client files only when that client has showCompanies on. */ company?: string | null;
  /** Team file only. */ lead?: string; note?: string | null; client?: string; contactId?: string | null };

export type ClientPayload = {
  kind: "client"; name: string; tz: string; generatedAt: string; syncOk: boolean; lastOkAt: string | null; minCallMessages: number;
  /** No names: clients see totals only. Names are in the team file, in the same order. */
  campaigns: { channel: string; sprint: number | null }[];
  /** First day in `ev` and `calls`, YYYY-MM-DD in the report timezone. */
  day0: string;
  /** [day offset, type index, lead number, campaign index, count]. No names, no emails. */
  ev: [number, number, number, number, number][];
  /** [day offset, duration secs, 1 = success / 0 = not]. Only calls over the message minimum. */
  calls: [number, number, number][];
  meetings: MeetingRow[];
  /** Companies with outreach since Monday, or null when switched off for this client. */
  companies: { company: string; people: number }[] | null;
  weekStart: string;
};

export type TeamPayload = {
  kind: "team"; tz: string; generatedAt: string; syncOk: boolean; lastOkAt: string | null; errors: string[]; backfillDone: boolean;
  clients: { name: string; token: string }[];
  meetings: MeetingRow[];
  /** Campaign names per client token, in the same order as that client file's `campaigns`. */
  campaignNames: Record<string, { name: string; status: string | null }[]>;
  unassignedCampaigns: string[];
  unmappedAgents: { id: string; name: string; calls: number }[];
  typeCounts: { type: string; n: number }[];
};
