"use client";
import { useEffect, useState } from "react";
import Dashboard, { Bant, Footer, StaleBanner, day, when } from "./Dashboard";
import { kpis, meetingStats, rangeOf, PRESETS } from "@/lib/compute";
import { ymd } from "@/lib/dates";
import type { ClientPayload, TeamPayload } from "@/lib/payload";

const num = (n: number) => n.toLocaleString("en-US");

function LinkBox({ url, copied, onCopy }: { url: string; copied: boolean; onCopy: () => void }) {
  return (<span className="linkbox">
    <input readOnly value={url} aria-label="Client link" onFocus={(e) => e.currentTarget.select()} />
    <button type="button" onClick={onCopy} aria-live="polite">{copied ? "Copied" : "Copy link"}</button>
    <a href={url} target="_blank" rel="noreferrer">Open</a></span>);
}

export default function Team({ t, load }: { t: TeamPayload; load: (token: string) => Promise<ClientPayload> }) {
  const [data, setData] = useState<Record<string, ClientPayload>>({});
  const [view, setView] = useState<string | null>(null);
  const [rangeKey, setRangeKey] = useState("7d");
  const [copied, setCopied] = useState("");
  useEffect(() => { for (const c of t.clients) load(c.token).then((p) => setData((d) => ({ ...d, [c.token]: p }))).catch(() => {}); }, [t, load]);

  const today = ymd(new Date(), t.tz), range = rangeOf(rangeKey, today);
  const link = (token: string) => `${location.origin}${location.pathname}?c=${token}`;
  const copy = async (token: string) => { try { await navigator.clipboard.writeText(link(token)); setCopied(token); setTimeout(() => setCopied(""), 1500); } catch {} };

  return (
    <>
      <div className="filters">
        <div className="seg" role="group" aria-label="Client">
          <button type="button" aria-pressed={!view} onClick={() => setView(null)}>All clients</button>
          {t.clients.map((c) => <button key={c.token} type="button" aria-pressed={view === c.token} onClick={() => setView(c.token)}>{c.name}</button>)}
        </div>
      </div>
      {view && <div className="sharebar"><span className="muted small">Client link, safe to share with this client</span><LinkBox url={link(view)} copied={copied === view} onCopy={() => copy(view)} /></div>}
      {view && (data[view] ? <Dashboard key={view} p={data[view]} names={t.campaignNames[view] ?? []} /> : <div className="empty" role="status">Loading the latest numbers.</div>)}
      {!view && <>
        <header className="nav"><b>Outbound report · team view</b><span className="muted">Updated {when(t.lastOkAt ?? t.generatedAt, t.tz)} · {t.tz} time</span></header>
        <div className="head"><div className="kicker">{range.label}</div><h1>All clients</h1></div>
        <StaleBanner p={t} />
        {t.errors.length > 0 && <div className="banner">Last sync reported: {t.errors.join("; ")}</div>}
        {!t.backfillDone && <div className="banner">Older history is still loading. Totals will keep growing until it is done.</div>}
        <div className="filters"><div className="seg" role="group" aria-label="Timeframe">
          {PRESETS.map(([key, label]) => <button key={key} type="button" aria-pressed={rangeKey === key} onClick={() => setRangeKey(key)}>{label}</button>)}</div></div>
        <section><h2>This timeframe</h2><div className="scroll" tabIndex={0} role="region" aria-label="All clients table"><table>
          <thead><tr><th>Client</th><th>Outreach actions</th><th>Emails sent</th><th>LinkedIn actions</th><th>Calls made</th><th>Replies</th><th>Interested</th><th>Meetings booked</th><th className="l">Client link</th></tr></thead>
          <tbody>{t.clients.map((c) => {
            const p = data[c.token], k = p && kpis(p, { from: range.from, to: range.to, channel: "all", sprint: null });
            return (<tr key={c.token}><td><button type="button" className="linkish" onClick={() => setView(c.token)}>{c.name}</button></td>
              {k ? <><td>{num(k.outreach)}</td><td>{num(k.emailsSent)}</td><td>{num(k.linkedinActions)}</td><td>{num(k.calls)}</td><td>{num(k.replies)}</td><td>{num(k.interested)}</td>
                <td>{num(meetingStats(p.meetings, range.from).booked)}</td></> : <td colSpan={7} className="muted">Loading…</td>}
              <td className="l"><button type="button" onClick={() => copy(c.token)}>{copied === c.token ? "Copied" : "Copy link"}</button></td></tr>);
          })}</tbody></table></div></section>

        <section><h2>Client links</h2>
          <div className="links">{t.clients.map((c) => (
            <div key={c.token}><b>{c.name}</b><LinkBox url={link(c.token)} copied={copied === c.token} onCopy={() => copy(c.token)} /></div>))}</div>
          <p className="note">Each link opens that client's page only, with totals and no names. Anyone who has a link can open it. Never share the link to this team page.</p>
        </section>

        <section><h2>Meetings and BANT scores</h2>
          {t.meetings.length ? <div className="scroll" tabIndex={0} role="region" aria-label="Meetings table"><table>
            <thead><tr><th>Lead</th><th className="l">Client</th><th className="l">Status</th><th className="l">When</th><th className="l">BANT scorecard</th><th className="l">Note</th></tr></thead>
            <tbody>{t.meetings.map((m, i) => (
              <tr key={i}><td><b>{m.lead}</b>{m.company ? <span className="muted"> {m.company}</span> : null}</td><td className="l">{m.client}</td>
                <td className="l">{m.status === "booked" ? "Booked" : "In process"}</td><td className="l">{m.date ? day(m.date) : "–"}</td>
                <td className="l"><Bant m={m} /></td><td className="wrap">{m.note ?? ""}</td></tr>))}</tbody></table></div>
            : <div className="empty">No meetings yet. Add rows to the meetings sheet.</div>}
          <p className="note">Only this team page shows who each meeting is with. Client pages show the company and scores, never the person or the note. To add or change a meeting, edit the meetings sheet. Changes show after the next refresh.</p>
        </section>

        {t.unmappedAgents.length > 0 && <section><h2>ElevenLabs agents with no client</h2>
          <p className="note">Add the agent id or name to a client's "agents" list in the config. Until then no client page counts these calls.</p>
          <table><thead><tr><th>Agent name</th><th className="l">Agent id</th><th>Calls stored</th></tr></thead>
            <tbody>{t.unmappedAgents.map((a) => <tr key={a.id}><td>{a.name}</td><td className="l"><code>{a.id}</code></td><td>{num(a.calls)}</td></tr>)}</tbody></table></section>}
        {t.unassignedCampaigns.length > 0 && <section><h2>Campaigns with no client ({t.unassignedCampaigns.length})</h2>
          <p className="note">These names match no client prefix, so no client page counts them.</p><div>{t.unassignedCampaigns.join(" · ")}</div></section>}
        <section><h2>Lemlist activity types stored</h2>
          <div className="muted small">{t.typeCounts.map((x) => `${x.type} ${num(x.n)}`).join(" · ") || "None yet"}</div></section>
        <Footer />
      </>}
    </>
  );
}
