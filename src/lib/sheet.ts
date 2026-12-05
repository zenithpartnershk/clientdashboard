// Meetings can be kept in a Google Sheet instead of the config. The sheet is published as CSV and its link is a secret.
// Columns (any order, any letter case): client, lead, company, status, date, budget, authority, need, timeline, note.
import { BANT } from "./bant";
import type { Config, MeetingCfg } from "./config";

/** Small CSV reader: quoted fields, doubled quotes, commas and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && s[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** Accepts 2026-12-05 and 5 Dec 2026. Slash dates are refused because 5/12 and 12/5 cannot be told apart. */
function toDate(v: string): string | null | "bad" {
  if (!v) return null;
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = v.match(/^(\d{1,2})[ -]([A-Za-z]{3})[A-Za-z]*[ -,]+(\d{4})$/);
  const mi = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1;
  return m && mi >= 0 ? `${m[3]}-${String(mi + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}` : "bad";
}
/** A score is 1, 2 or 3, or the level's name (for example "Confirmed"). */
function toScore(v: string, levels: readonly string[]): number | undefined | "bad" {
  if (!v) return undefined;
  if (/^[123]$/.test(v)) return Number(v);
  const i = levels.findIndex((l) => l.toLowerCase() === v.toLowerCase());
  return i >= 0 ? i + 1 : "bad";
}

/** Bad rows are skipped and reported, so one typo never empties the dashboard. */
export function meetingsFromCsv(text: string, cfg: Config): { meetings: MeetingCfg[]; problems: string[] } {
  const rows = parseCsv(text), problems: string[] = [], meetings: MeetingCfg[] = [];
  if (!rows.length) return { meetings, problems: ["Meetings sheet is empty."] };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  for (const need of ["client", "lead", "status"]) if (!head.includes(need)) return { meetings, problems: [`Meetings sheet has no "${need}" column.`] };
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  rows.slice(1).forEach((r, i) => {
    const get = (k: string) => (r[head.indexOf(k)] ?? "").trim(), at = `Meetings sheet row ${i + 2}`;
    const client = cfg.clients.find((c) => [c.name, ...c.prefixes].some((n) => norm(n) === norm(get("client"))));
    if (!client) return void problems.push(`${at}: client "${get("client")}" is not in the config.`);
    if (!get("lead")) return void problems.push(`${at}: no lead name.`);
    const st = norm(get("status")), status = st === "booked" ? "booked" : st === "inprocess" ? "in_process" : null;
    if (!status) return void problems.push(`${at}: status must be "booked" or "in process".`);
    const date = toDate(get("date"));
    if (date === "bad") problems.push(`${at}: date "${get("date")}" not understood. Use YYYY-MM-DD. The meeting is kept with no date.`);
    const m: MeetingCfg = { client: client.name, lead: get("lead"), status, ...(get("company") ? { company: get("company") } : {}), ...(date && date !== "bad" ? { date } : {}), ...(get("note") ? { note: get("note") } : {}) };
    for (const b of BANT) {
      const sc = toScore(get(b.key), b.levels);
      if (sc === "bad") problems.push(`${at}: ${b.key} "${get(b.key)}" must be 1, 2 or 3.`); else if (sc) m[b.key] = sc;
    }
    meetings.push(m);
  });
  return { meetings, problems };
}
