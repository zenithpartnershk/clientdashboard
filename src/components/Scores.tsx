"use client";
// Team page only: edit a meeting's BANT score. The page is static, so a save starts the GitHub refresh workflow,
// which writes the score to the lemlist contact and rebuilds every page. That takes about three minutes.
import { useEffect, useState } from "react";
import { Bant, day } from "./Dashboard";
import { BANT } from "@/lib/bant";
import type { MeetingRow } from "@/lib/payload";

type Scores = { budget: number; authority: number; need: number; timeline: number };
type Pending = Record<string, Scores & { at: number }>;
const KEY = "bantEdits", TOKEN = "ghToken", WAIT = 20 * 60_000;
const read = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? "") as T; } catch { return d; } };
const same = (m: MeetingRow, s: Scores) => BANT.every((b) => m[b.key] === s[b.key]);

export default function MeetingsTable({ meetings }: { meetings: MeetingRow[] }) {
  const [pending, setPending] = useState<Pending>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Scores>({ budget: 1, authority: 1, need: 1, timeline: 1 });
  const [token, setToken] = useState(""), [askToken, setAskToken] = useState(false), [msg, setMsg] = useState("");

  // Keep edits that the pages do not show yet. Drop the ones that have arrived.
  useEffect(() => {
    const p = read<Pending>(KEY, {});
    for (const m of meetings) if (m.contactId && p[m.contactId] && same(m, p[m.contactId])) delete p[m.contactId];
    localStorage.setItem(KEY, JSON.stringify(p)); setPending(p); setToken(localStorage.getItem(TOKEN) ?? "");
  }, [meetings]);

  async function send(next: Pending, tok: string) {
    const [owner] = location.hostname.split("."), repo = location.pathname.split("/").filter(Boolean)[0];
    // Every edit not yet shown goes along, so a save that GitHub drops from its queue is not lost.
    const scores = JSON.stringify(Object.entries(next).map(([c, s]) => ({ c, b: s.budget, a: s.authority, n: s.need, t: s.timeline })));
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/workflows/sync.yml/dispatches`, {
      method: "POST", headers: { Authorization: `Bearer ${tok}`, Accept: "application/vnd.github+json" }, body: JSON.stringify({ ref: "main", inputs: { scores } }) });
    if (res.status === 401 || res.status === 403 || res.status === 404) { localStorage.removeItem(TOKEN); setToken(""); setAskToken(true); throw new Error("GitHub did not accept the token. Paste a new one."); }
    if (!res.ok) throw new Error(`GitHub answered ${res.status}. Try again.`);
  }
  async function save(tok = token) {
    if (!editing) return;
    if (!tok) { setAskToken(true); return; }
    const next = { ...pending, [editing]: { ...draft, at: Date.now() } };
    try {
      setMsg("Saving…"); await send(next, tok);
      localStorage.setItem(KEY, JSON.stringify(next)); setPending(next); setEditing(null); setAskToken(false);
      setMsg("Saved. Every page shows the new score in about three minutes.");
    } catch (e) { setMsg(e instanceof Error ? e.message : "Could not save."); }
  }
  const start = (m: MeetingRow) => { const p = pending[m.contactId!]; setEditing(m.contactId!); setMsg("");
    setDraft({ budget: p?.budget ?? m.budget ?? 1, authority: p?.authority ?? m.authority ?? 1, need: p?.need ?? m.need ?? 1, timeline: p?.timeline ?? m.timeline ?? 1 }); };

  return (<>
    <div className="scroll" tabIndex={0} role="region" aria-label="Meetings table"><table>
      <thead><tr><th>Lead</th><th className="l">Client</th><th className="l">Status</th><th className="l">When</th><th className="l">BANT scorecard</th><th className="l">Note</th></tr></thead>
      <tbody>{meetings.map((m, i) => {
        const p = m.contactId ? pending[m.contactId] : undefined, late = p && Date.now() - p.at > WAIT;
        return (<tr key={i}><td><b>{m.lead}</b>{m.company ? <span className="muted"> {m.company}</span> : null}</td><td className="l">{m.client}</td>
          <td className="l">{m.status === "booked" ? "Booked" : "In process"}</td><td className="l">{m.date ? day(m.date) : "–"}</td>
          <td className="l">{editing && editing === m.contactId
            ? <form className="scoreform" onSubmit={(e) => { e.preventDefault(); save(); }}>
                {BANT.map((b) => (<label key={b.key}>{b.label}
                  <select value={draft[b.key]} onChange={(e) => setDraft({ ...draft, [b.key]: Number(e.target.value) })}>
                    {b.levels.map((l, n) => <option key={n} value={n + 1}>{n + 1} · {l}</option>)}</select></label>))}
                {askToken && <label className="wide">GitHub token, asked once on this device
                  <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value.trim())} placeholder="github_pat_…" /></label>}
                <span className="row"><button type="submit" aria-pressed="true" onClick={() => { if (askToken && token) localStorage.setItem(TOKEN, token); }}>Save score</button>
                  <button type="button" onClick={() => { setEditing(null); setMsg(""); }}>Cancel</button></span>
                {msg && <span className="small muted" role="status">{msg}</span>}</form>
            : <><Bant m={p ? { ...m, ...p } : m} />
                {p && <span className="small muted"> {late ? "Not on the pages yet. Save again if it stays like this." : "Saved. Updating all pages…"}</span>}
                {m.contactId && <button type="button" className="linkish" onClick={() => start(m)}>Edit score</button>}</>}</td>
          <td className="wrap">{m.note ?? ""}</td></tr>);
      })}</tbody></table></div>
    {msg && !editing && <p className="note" role="status">{msg}</p>}
  </>);
}
