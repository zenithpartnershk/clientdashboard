// The hourly job: load the saved store, pull what is new, save the store, write the data files the pages read.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { loadConfig } from "../src/lib/config.ts";
import { applyClients, dumpStore, openDb } from "../src/lib/db.ts";
import { buildPayloads } from "../src/lib/export.ts";
import { meetingsFromCsv } from "../src/lib/sheet.ts";
import { getState, reparseCampaigns, runSync, setState } from "../src/lib/sync.ts";

const STORE = process.env.STORE_FILE ?? ".store/store.bin";
const OUT = process.env.DATA_DIR ?? "public/data";
const key = process.env.STORE_KEY;
if (process.env.CI && !key) throw new Error("STORE_KEY secret is required: the saved store must be encrypted.");

// AES-256-GCM. File = salt(16) + iv(12) + tag(16) + data.
const seal = (data: Uint8Array) => {
  if (!key) return data;
  const salt = randomBytes(16), iv = randomBytes(12), c = createCipheriv("aes-256-gcm", scryptSync(key, salt, 32), iv);
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([salt, iv, c.getAuthTag(), body]);
};
const open = (buf: Buffer) => {
  if (!key) return buf;
  const d = createDecipheriv("aes-256-gcm", scryptSync(key, buf.subarray(0, 16), 32), buf.subarray(16, 28));
  d.setAuthTag(buf.subarray(28, 44));
  return Buffer.concat([d.update(buf.subarray(44)), d.final()]);
};

const cfg = loadConfig();
let saved: Uint8Array | undefined;
if (existsSync(STORE)) {
  try { saved = open(readFileSync(STORE)); }
  catch { console.log("Saved store could not be opened (key changed?). Starting fresh; history will reload."); }
}
console.log(saved ? "Loaded saved store." : "No saved store. First run loads full history.");
await openDb(saved);
await applyClients(cfg);
await reparseCampaigns();

const result = await runSync({
  lemlistKey: process.env.LEMLIST_API_KEY, elevenKey: process.env.ELEVENLABS_API_KEY,
  budgetMs: Number(process.env.SYNC_BUDGET_MS ?? 20 * 60_000),
});
console.log(JSON.stringify(result));

// Meetings sheet (optional). If it cannot be read, the last good copy is used and the team page says so.
const sheetUrl = process.env.MEETINGS_SHEET_URL;
if (sheetUrl) {
  let csv = await getState("meetings_csv");
  try {
    if (!/^https:\/\//.test(sheetUrl)) throw new Error("link must start with https://");
    const res = await fetch(sheetUrl, { redirect: "follow" });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (/^\s*<(!doctype|html)/i.test(text)) throw new Error("got a web page, not CSV. Use File > Share > Publish to web > CSV.");
    csv = text; await setState("meetings_csv", text);
  } catch (e) { result.errors.push(`Meetings sheet could not be read (${e instanceof Error ? e.message : e}). ${csv ? "Showing the last good copy." : "No meetings from the sheet yet."}`); }
  if (csv) {
    const { meetings, problems } = meetingsFromCsv(csv, cfg);
    cfg.meetings = [...(cfg.meetings ?? []), ...meetings];
    result.errors.push(...problems.slice(0, 20));
    console.log(`Meetings sheet: ${meetings.length} rows used, ${problems.length} problems.`);
  }
}

mkdirSync(dirname(STORE), { recursive: true });
writeFileSync(STORE, seal(await dumpStore()));

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const files = await buildPayloads(cfg, result);
for (const [token, payload] of Object.entries(files)) writeFileSync(`${OUT}/${token}.json`, JSON.stringify(payload));
console.log(`Wrote ${Object.keys(files).length} data files.`);
if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, `sync_ok=${result.ok}\n`, { flag: "a" });
process.exit(0);
