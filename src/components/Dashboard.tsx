"use client";
import { useMemo, useState } from "react";
import CampaignTable from "./CampaignTable";
import { OutreachChart, RepliesChart } from "./Charts";
import { BANT, QUALIFIED_AT, bantTotal } from "@/lib/bant";
import { PRESETS, campaignRows, kpis, meetingStats, rangeOf, series, sprintsOf, type Channel } from "@/lib/compute";
import { addDays, ymd } from "@/lib/dates";
import type { ClientPayload, MeetingRow } from "@/lib/payload";

export type CampaignNames = { name: string; status: string | null }[];

const num = (n: number) => n.toLocaleString("en-US");
const pct = (r: number | null) => (r == null ? "–" : (r * 100).toFixed(1).replace(/\.0$/, "") + "%");
const dur = (s: number | null) => (s == null ? "–" : s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`);
export const day = (d: string, o: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
const dm = { day: "numeric", month: "short" } as const;
const weekLabel = (monday: string) => `${day(monday, dm)} – ${day(addDays(monday, 6), dm)}`;
export const when = (iso: string, tz: string) => new Date(iso).toLocaleString("en-GB", { timeZone: tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function Tile({ label, value, now, prev, mark, sub }: { label: string; value: string; now?: number; prev?: number | null; mark?: boolean; sub?: string }) {
  const d = now != null && prev != null ? now - prev : null;
  return (<div className={mark ? "tile mark" : "tile"}><div className="l">{label}</div><div className="v">{value}</div>
    <div className="sub">{d == null ? sub : prev === 0 && now! > 0 ? "New this period" : d === 0 ? "Same as prior period" : <span className={d > 0 ? "up" : "down"}>{d > 0 ? "▲ +" : "▼ −"}{num(Math.abs(d))} vs prior period</span>}</div></div>);
}
function StatList({ title, rows }: { title: string; rows: [string, string][] }) {
  return (<div className="statlist"><h3>{title}</h3>{rows.map(([l, v]) => <div key={l}><span>{l}</span><b>{v}</b></div>)}</div>);
}
// Plain wording for the top score of each part, and for the middle score ("N more ...").
const FACTS: ["authority" | "budget" | "need" | "timeline", string, string][] = [
  ["authority", "With a decision maker", "with someone who shapes the decision"],
  ["budget", "Budget confirmed", "say budget is possible"],
  ["need", "Named a clear need", "described a looser problem"],
  ["timeline", "Gave a timeline", "gave a rough one"],
];
export function Bant({ m }: { m: MeetingRow }) {
  const total = bantTotal(m);
  if (total == null) return <span className="muted small">Not scored yet</span>;
  return (<div className="bant">
    {BANT.map((b) => (<span key={b.key} className={`lv${m[b.key]}`} title={b.label}><i>{b.label[0]}</i>{m[b.key]} · {b.levels[m[b.key]! - 1]}</span>))}
    <b>{total} of 12 · {total >= QUALIFIED_AT ? "✓ Qualified" : "Not yet qualified"}</b></div>);
}
export function StaleBanner({ p }: { p: { generatedAt: string; syncOk: boolean; lastOkAt: string | null; tz: string } }) {
  const old = Date.now() - Date.parse(p.generatedAt) > 3 * 3600_000;
  if (p.syncOk && !old) return null;
  return <div className="banner" role="status"><b>These numbers are behind.</b> The last refresh did not finish. {p.lastOkAt ? `They are correct as of ${when(p.lastOkAt, p.tz)}.` : "No refresh has finished yet."}</div>;
}
export function Footer() {
  return <footer><span><b>Zenith Partners</b></span><span>Who owns your follow up?</span></footer>;
}

/** `names` is passed on the team page only. Clients never get campaign names. */
export default function Dashboard({ p, names }: { p: ClientPayload; names?: CampaignNames }) {
  const today = ymd(new Date(), p.tz);
  const [rangeKey, setRangeKey] = useState("7d");
  const [custom, setCustom] = useState({ from: addDays(today, -6), to: today });
  const [channel, setChannel] = useState<Channel>("all");
  const [sprint, setSprint] = useState<number | null>(null);
  const [pickDates, setPickDates] = useState(false);
  const [allCos, setAllCos] = useState(false);
  const range = rangeOf(rangeKey, today, custom);
  const sel = { from: range.from, to: range.to, channel, sprint };
  const selKey = JSON.stringify(sel);

  const v = useMemo(() => ({
    k: kpis(p, sel), prev: range.prev ? kpis(p, { ...sel, ...range.prev }) : null,
    daily: series(p, sel, "day"), weekly: series(p, sel, "week").reverse(), campaigns: names ? campaignRows(p, sel, names) : [], meet: meetingStats(p.meetings, range.from),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [p, selKey, names]);
  const { k, prev, daily, weekly, campaigns, meet } = v;

  const callsOnly = channel === "calls", showAct = !callsOnly, showEmail = channel === "all" || channel === "email";
  const showLi = channel === "all" || channel === "linkedin", showCalls = (channel === "all" && sprint == null) || callsOnly;
  const funnel: [string, number][] = [["Prospects reached", k.reached], ["Replied", k.replies], ["Interested", k.interested], ["Meetings booked", meet.booked]];
  const top = Math.max(1, ...funnel.map((x) => x[1]));
  const st = k.standing, hasCo = meet.shown.some((m) => m.company);
  const scoredRows = meet.shown.filter((m) => m.status === "booked" && bantTotal(m) != null);
  const anyScore = meet.shown.some((m) => bantTotal(m) != null);
  const quiet = k.outreach === 0 && k.replies === 0;

  return (
    <>
      <header className="nav"><b>Outbound report</b><span className="muted">Updated {when(p.lastOkAt ?? p.generatedAt, p.tz)} · {p.tz} time</span></header>
      <div className="head">
        <div className="kicker">{range.label}</div>
        <h1>{p.name}</h1>
        <p className="lead" aria-live="polite">{quiet ? "No outreach went out in this timeframe. Pick a longer one to see earlier work."
          : callsOnly ? `${num(k.calls)} ${k.calls === 1 ? "call" : "calls"} made, ${num(k.successful)} successful.`
          : `${num(k.outreach)} outreach actions reached ${num(k.reached)} ${k.reached === 1 ? "person" : "people"}. ${num(k.replies)} replied and ${num(k.interested)} ${k.interested === 1 ? "is" : "are"} interested.`}</p>
      </div>
      <StaleBanner p={p} />

      <div className="filters sticky">
        <div className="seg" role="group" aria-label="Timeframe">
          {PRESETS.map(([key, label]) => <button key={key} type="button" aria-pressed={rangeKey === key && !pickDates} onClick={() => { setRangeKey(key); setPickDates(false); }}>{label}</button>)}
          <button type="button" aria-pressed={pickDates || rangeKey === "custom"} aria-expanded={pickDates || rangeKey === "custom"} onClick={() => setPickDates(true)}>Custom</button>
        </div>
        {(pickDates || rangeKey === "custom") && <form className="inline" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const from = String(f.get("from")), to = String(f.get("to")); if (from && to && from <= to) { setCustom({ from, to }); setRangeKey("custom"); setPickDates(false); } }}>
          <input type="date" name="from" defaultValue={custom.from} max={today} required aria-label="From date" /><span className="muted">to</span>
          <input type="date" name="to" defaultValue={custom.to} max={today} required aria-label="To date" /><button type="submit">Apply dates</button>
        </form>}
        <select aria-label="Channel" value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>
          <option value="all">All channels</option><option value="email">Email</option><option value="linkedin">LinkedIn</option><option value="calls">Calls</option>
        </select>
        {!callsOnly && <select aria-label="Sprint" value={sprint ?? ""} onChange={(e) => setSprint(e.target.value ? Number(e.target.value) : null)}>
          <option value="">All sprints</option>{sprintsOf(p).map((s) => <option key={s} value={s}>Sprint {s}</option>)}
        </select>}
      </div>

      {callsOnly ? <div className="tiles">
        <Tile mark label="Calls made" value={num(k.calls)} now={k.calls} prev={prev?.calls} />
        <Tile label="Successful" value={num(k.successful)} now={k.successful} prev={prev?.successful} />
        <Tile label="Talk time" value={dur(k.talkSecs)} />
        <Tile label="Average call" value={dur(k.avgSecs)} />
      </div> : <div className="tiles">
        <Tile mark label="Outreach actions" value={num(k.outreach)} now={k.outreach} prev={prev?.outreach} />
        <Tile label="Prospects reached" value={num(k.reached)} now={k.reached} prev={prev?.reached} />
        <Tile label="Replies" value={num(k.replies)} now={k.replies} prev={prev?.replies} />
        <Tile label="Interested" value={num(k.interested)} now={k.interested} prev={prev?.interested} />
      </div>}
      {channel === "all" && <div className="tiles">
        <Tile label="Emails sent" value={num(k.emailsSent)} now={k.emailsSent} prev={prev?.emailsSent} />
        <Tile label="LinkedIn actions" value={num(k.linkedinActions)} now={k.linkedinActions} prev={prev?.linkedinActions} />
        {sprint == null ? <Tile label="Calls made" value={num(k.calls)} now={k.calls} prev={prev?.calls} /> : <Tile label="Calls made" value="–" sub="Calls are not split by sprint" />}
        <Tile label="Meetings booked" value={num(meet.booked)} sub={meet.inProcess > 0 ? `${num(meet.inProcess)} more in process` : undefined} />
      </div>}

      <section style={{ borderTop: 0, paddingTop: 24 }} aria-label="Channel detail"><div className="stats">
        {showEmail && <StatList title="Email" rows={[["Sent", num(k.emailsSent)], ["Delivered", num(k.delivered)], ["Bounced", num(k.bounced)], ["Open rate", pct(k.openRate)], ["Replies", num(k.emailReplied)], ["Reply rate", pct(k.emailReplyRate)]]} />}
        {showLi && <StatList title="LinkedIn outreach" rows={[["Invites sent", num(k.invites)], ["Invites accepted", num(k.accepted)], ["Accept rate", pct(k.acceptRate)], ["Messages sent", num(k.liMessages)], ["Voice notes sent", num(k.voiceNotes)]]} />}
        {showLi && <StatList title="LinkedIn activity" rows={[["Profile visits", num(k.visits)], ["Posts liked", num(k.likes)], ["Replies", num(k.liReplied)], ["Reply rate", pct(k.liReplyRate)]]} />}
        {showCalls && <StatList title="Calls" rows={[["Calls made", num(k.calls)], ["Successful", num(k.successful)], ["Success rate", pct(k.successRate)], ["Talk time", dur(k.talkSecs)], ["Average call", dur(k.avgSecs)]]} />}
      </div></section>

      <section><h2>Day by day</h2><div className="two">
        <div><h3 style={{ marginTop: 0 }}>Outreach</h3>{daily.length ? <OutreachChart data={daily} /> : <div className="empty">No activity in this timeframe.</div>}</div>
        <div><h3 style={{ marginTop: 0 }}>Replies</h3>{daily.length ? <RepliesChart data={daily} /> : <div className="empty">No replies in this timeframe.</div>}</div>
      </div></section>

      <section><h2>Week by week</h2>
        {weekly.length ? <div className="scroll" tabIndex={0} role="region" aria-label="Week by week table"><table>
          <thead><tr><th scope="col">Week</th><th scope="col">Outreach actions</th><th scope="col">Prospects reached</th><th scope="col">Emails sent</th><th scope="col">LinkedIn actions</th><th scope="col">Calls made</th><th scope="col">Replies</th><th scope="col">Interested</th></tr></thead>
          <tbody>{weekly.slice(0, 26).map((w) => (
            <tr key={w.key}><td>{weekLabel(w.key)}</td><td>{num(w.outreach)}</td><td>{num(w.touched)}</td><td>{num(w.email)}</td><td>{num(w.linkedin)}</td><td>{num(w.calls)}</td><td>{num(w.replies)}</td><td>{num(w.interested)}</td></tr>
          ))}</tbody></table></div> : <div className="empty">No activity in this timeframe.</div>}
        <p className="note">Weeks run Monday to Sunday, {p.tz} time. Replies count each person once a week. Interested counts every mark.</p>
      </section>

      {showAct && <section className="funnel"><h2>Funnel</h2>
        {funnel.map(([label, val]) => (
          <div className="row" key={label}><span>{label}</span><div><div className="bar" style={{ width: `${(val / top) * 100}%` }} /></div>
            <span className="num">{num(val)} <span className="muted small">{k.reached ? pct(val / k.reached) : ""}</span></span></div>
        ))}
        <h3>Where the {num(k.replies)} {k.replies === 1 ? "reply stands" : "replies stand"}</h3>
        <div className="standing">
          {([["Interested", st.interested], ["No decision yet", st.noDecision], ["Not interested", st.notInterested], ["Unsubscribed", st.unsubscribed]] as [string, number][]).map(([l, val]) => (
            <div key={l}><b>{num(val)}</b> <span className="muted small">{k.replies ? pct(val / k.replies) : ""}</span><div className="muted small">{l}</div></div>
          ))}
        </div>
        <p className="note">Each person counts once, on any channel. Interested wins if someone also unsubscribed.</p>
      </section>}

      <section><h2>Meetings</h2>
        <p className="big">{meet.booked === 0 ? "No meetings booked in this timeframe yet." : meet.scored === 0 ? <><b>{num(meet.booked)}</b> {meet.booked === 1 ? "meeting" : "meetings"} booked in this timeframe.</>
            : <><b>{num(meet.qualified)} of {num(meet.booked)}</b> booked {meet.booked === 1 ? "meeting is" : "meetings are"} qualified.</>}
          {meet.scored > 0 && meet.booked > meet.scored ? ` ${num(meet.booked - meet.scored)} not scored yet.` : ""}{meet.inProcess > 0 ? ` ${num(meet.inProcess)} more ${meet.inProcess === 1 ? "is" : "are"} being arranged.` : ""}</p>
        {meet.scored >= 4 && <><h3 style={{ marginTop: 0 }}>Meeting quality · {num(meet.scored)} scored meetings</h3>
          <div className="facts">{FACTS.map(([key, title, more], i) => {
            const vals = scoredRows.map((m) => m[key]!), top = vals.filter((x) => x === 3).length, mid = vals.filter((x) => x === 2).length;
            return (<div className={i === 0 ? "fact mark" : "fact"} key={key}><div className="n">{num(top)} <small>of {num(vals.length)}</small></div>
              <div className="t">{title}</div><div className="d">{mid > 0 ? `${num(mid)} more ${more}` : "\u00a0"}</div>
              <div className="meter" role="img" aria-label={`${top} of ${vals.length}`}><i style={{ width: `${(top / vals.length) * 100}%` }} /></div></div>);
          })}</div></>}
        {meet.shown.length > 0 && <><h3>Each meeting</h3>
          <div className="scroll" tabIndex={0} role="region" aria-label="Meetings table"><table className="meetings">
            <thead><tr><th scope="col">Date</th>{hasCo && <th scope="col" className="l">Company</th>}<th scope="col" className="l">Status</th>
              {anyScore && <>{BANT.map((b) => <th scope="col" className="l" key={b.key}>{b.label}</th>)}<th scope="col">Score</th><th scope="col" className="l">Rating</th></>}</tr></thead>
            <tbody>{[...meet.shown].sort((a, b) => (b.date ?? "9").localeCompare(a.date ?? "9")).map((m, i) => {
              const total = bantTotal(m), tier = total == null ? null : total >= 10 ? "Hot" : total >= QUALIFIED_AT ? "Warm" : "Early";
              return (<tr key={i}><td data-label="Date">{m.date ? day(m.date, { day: "numeric", month: "short", year: "numeric" }) : "Date to be set"}</td>
                {hasCo && <td className="l" data-label="Company">{m.company || "–"}</td>}
                <td className="l" data-label="Status">{m.status === "booked" ? "Booked" : "In process"}</td>
                {anyScore && <>{BANT.map((b) => <td className="l" key={b.key} data-label={b.label}>{m[b.key] ? <span className={m[b.key] === 3 ? "top" : m[b.key] === 1 ? "muted" : ""}>{b.levels[m[b.key]! - 1]}</span> : <span className="muted">–</span>}</td>)}
                <td data-label="Score">{total == null ? "–" : `${total} of 12`}</td>
                <td className="l" data-label="Rating">{tier ? <span className={`tier ${tier.toLowerCase()}`}>{tier}</span> : <span className="muted">Not scored yet</span>}</td></>}</tr>);
            })}</tbody></table></div></>}
        <p className="note">Booked means the prospect agreed to meet.{meet.inProcess > 0 ? " In process means a time is still being arranged." : ""} The date is the day of their last reply.
          {anyScore ? ` Each meeting is scored on budget, authority, need and timeline, 1 to 3 each. Hot is 10 to 12. Warm is ${QUALIFIED_AT} to 9 and counts as qualified. Early is under ${QUALIFIED_AT}.` : ""}</p>
      </section>

      {p.companies && <section><h2>Companies we are reaching this week</h2>
        <p className="muted">{weekLabel(p.weekStart)} · {num(p.companies.length)} {p.companies.length === 1 ? "company" : "companies"}</p>
        {p.companies.length ? <div className="people">{[...p.companies].sort((x, y) => x.company.localeCompare(y.company, "en", { numeric: true, sensitivity: "base" })).slice(0, allCos ? undefined : 24).map((c) => <span key={c.company}><b>{c.company}</b>{c.people > 1 ? ` · ${c.people} people` : ""}</span>)}</div>
          : <div className="empty">No outreach has gone out yet this week.</div>}
        {p.companies.length > 24 && <p style={{ marginTop: 16 }}><button type="button" aria-expanded={allCos} onClick={() => setAllCos(!allCos)}>{allCos ? "Show fewer" : `Show all ${num(p.companies.length)} companies`}</button></p>}
        <p className="note">Each company is listed once, A to Z, even when we contact more than one person there. This list always shows the current week, whatever timeframe is picked above.</p>
      </section>}

      {names && showAct && <section><h2>Campaigns</h2><p className="muted small">Team only. Clients do not see this section.</p><CampaignTable rows={campaigns} /></section>}

      <section><h3 style={{ marginTop: 0 }}>How we count</h3>
        <p className="note" style={{ marginTop: 0 }}>Outreach actions are emails, LinkedIn invites, messages, voice notes, profile visits, post likes and calls.
          A call counts when it has more than {p.minCallMessages} messages. Rates count each lead once within the chosen timeframe. Days follow {p.tz} time. Numbers refresh about every hour.</p>
      </section>
      <Footer />
    </>
  );
}
