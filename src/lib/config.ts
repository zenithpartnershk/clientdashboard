// All client-specific settings live in one JSON document, kept OUT of the repo:
// the DASHBOARD_CONFIG secret in GitHub Actions, or config/dashboard.json on your own machine (git-ignored).
import { existsSync, readFileSync } from "node:fs";

export type MeetingCfg = {
  client: string; lead: string; company?: string; status: "booked" | "in_process"; date?: string; note?: string;
  budget?: number; authority?: number; need?: number; timeline?: number;
  /** lemlist contact id, set for meetings that come from the inbox tag. Team page only: it lets the score be edited. */ contactId?: string;
};
export type ClientCfg = {
  name: string; prefixes: string[]; token: string;
  /** ElevenLabs agent ids or exact agent names that belong to this client. */
  agents?: string[];
  /** Show the "companies this week" list on the client's page. Default true. */
  showCompanies?: boolean;
};
export type Config = {
  timezone?: string; minCallMessages?: number; teamToken: string; clients: ClientCfg[]; meetings?: MeetingCfg[];
  /** Name of the lemlist inbox tag that marks a booked meeting. Default "meeting booked". */
  meetingTag?: string;
};

export function parseConfig(raw: string): Config {
  const c = JSON.parse(raw) as Config;
  const tokens = [c.teamToken, ...(c.clients ?? []).map((x) => x.token)];
  if (!c.clients?.length) throw new Error("config: no clients");
  for (const t of tokens) if (typeof t !== "string" || !/^[A-Za-z0-9_-]{24,}$/.test(t)) throw new Error("config: every token must be 24+ letters, digits, - or _");
  if (new Set(tokens).size !== tokens.length) throw new Error("config: tokens must all differ");
  for (const x of c.clients) if (!x.name || !x.prefixes?.length) throw new Error("config: each client needs a name and prefixes");
  for (const m of c.meetings ?? []) if (!c.clients.some((x) => x.name === m.client)) throw new Error(`config: meeting for unknown client "${m.client}"`);
  return c;
}

export function loadConfig(): Config {
  const raw = process.env.DASHBOARD_CONFIG || (existsSync("config/dashboard.json") ? readFileSync("config/dashboard.json", "utf8") : "");
  if (!raw) throw new Error("No config. Set the DASHBOARD_CONFIG secret or create config/dashboard.json (see config/dashboard.example.json).");
  return parseConfig(raw);
}
