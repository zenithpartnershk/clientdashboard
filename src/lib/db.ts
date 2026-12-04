// In-process Postgres (PGlite). The whole store is saved as one file between hourly runs.
import { PGlite } from "@electric-sql/pglite";
import type { Config } from "./config";

let pg: PGlite | undefined;

/** Open the store. Pass the bytes saved by dumpStore() to carry on from the last run. */
export async function openDb(saved?: Uint8Array) {
  pg = new PGlite(saved ? { loadDataDir: new Blob([saved as BlobPart]) } : {});
  for (const stmt of SCHEMA) await pg.query(stmt);
}
export async function dumpStore(): Promise<Uint8Array> {
  const file = await pg!.dumpDataDir("gzip");
  return new Uint8Array(await file.arrayBuffer());
}
export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  if (!pg) throw new Error("openDb() first");
  return (await pg.query(text, params.map((v) => (v instanceof Date ? v.toISOString() : v)))).rows as T[];
}

const SCHEMA = [
  `create table if not exists clients (id serial primary key, name text not null unique, prefixes text[] not null)`,
  `create table if not exists campaigns (
     id text primary key, name text not null, status text, created_at timestamptz,
     client_id int references clients(id), channel text not null, sprint int, variant text)`,
  `create table if not exists activities (
     id text primary key, campaign_id text not null, lead_id text, type text not null,
     created_at timestamptz not null, is_first boolean, bot boolean, lead_company text)`,
  `create index if not exists activities_campaign_time on activities (campaign_id, created_at)`,
  `create table if not exists agents (id text primary key, name text not null)`,
  `create table if not exists calls (
     id text primary key, agent_id text not null, started_at timestamptz not null,
     duration_secs int not null default 0, message_count int, status text, successful text)`,
  `create table if not exists sync_state (key text primary key, value text not null)`,
];

/** Make the clients table match the config. Campaigns of a removed client become unassigned. */
export async function applyClients(cfg: Config) {
  for (const c of cfg.clients)
    await q(`insert into clients (name, prefixes) values ($1, array(select json_array_elements_text($2::json)))
             on conflict (name) do update set prefixes=excluded.prefixes`, [c.name, JSON.stringify(c.prefixes)]);
  const names = JSON.stringify(cfg.clients.map((c) => c.name));
  await q(`update campaigns set client_id=null where client_id in (select id from clients where name not in (select json_array_elements_text($1::json)))`, [names]);
  await q(`delete from clients where name not in (select json_array_elements_text($1::json))`, [names]);
}
