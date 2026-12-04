"use client";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Bucket } from "@/lib/compute";

const short = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function Tip({ active, payload, label, names }: { active?: boolean; payload?: { dataKey: string; value: number }[]; label?: string; names: Record<string, string> }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="tip">
      <strong>{short(label!)}</strong>
      {payload.map((p) => <div key={p.dataKey}><span>{names[p.dataKey]}</span><b>{p.value.toLocaleString()}</b></div>)}
    </div>
  );
}

const axis = { tickLine: false, axisLine: false } as const;

export function OutreachChart({ data }: { data: Bucket[] }) {
  const names = { email: "Emails sent", linkedin: "LinkedIn actions", calls: "Calls" };
  return (
    <>
      <div className="legend"><span><i className="s1" />{names.email}</span><span><i className="s2" />{names.linkedin}</span><span><i className="s3" />{names.calls}</span></div>
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="key" tickFormatter={short} minTickGap={28} {...axis} />
          <YAxis allowDecimals={false} {...axis} />
          <Tooltip content={<Tip names={names} />} />
          <Line className="l1" dataKey="email" strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line className="l2" dataKey="linkedin" strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line className="l3" dataKey="calls" strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </>
  );
}

export function RepliesChart({ data }: { data: Bucket[] }) {
  const names = { emailReplies: "Email replies", liReplies: "LinkedIn replies" };
  return (
    <>
      <div className="legend"><span><i className="s1" />{names.emailReplies}</span><span><i className="s2" />{names.liReplies}</span></div>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} />
          <XAxis dataKey="key" tickFormatter={short} minTickGap={28} {...axis} />
          <YAxis allowDecimals={false} {...axis} />
          <Tooltip content={<Tip names={names} />} cursor={{ fill: "var(--hairline)" }} />
          <Bar className="b1" dataKey="emailReplies" stackId="r" maxBarSize={28} isAnimationActive={false} stroke="var(--bg)" strokeWidth={2} />
          <Bar className="b2" dataKey="liReplies" stackId="r" maxBarSize={28} isAnimationActive={false} stroke="var(--bg)" strokeWidth={2} />
        </BarChart>
      </ResponsiveContainer>
    </>
  );
}
