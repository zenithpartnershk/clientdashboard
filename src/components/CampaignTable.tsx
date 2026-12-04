"use client";
import { useState } from "react";
import type { CampaignRow } from "@/lib/compute";

const COLS: [keyof CampaignRow, string][] = [
  ["name", "Campaign"], ["sprint", "Sprint"], ["status", "Status"], ["sent", "Emails sent"], ["opened", "Opened"],
  ["replied", "Email replies"], ["invites", "LI invites"], ["accepted", "Accepted"], ["li_replied", "LI replies"], ["interested", "Interested"],
];

export default function CampaignTable({ rows }: { rows: CampaignRow[] }) {
  const [sort, setSort] = useState<{ key: keyof CampaignRow; dir: 1 | -1 }>({ key: "sprint", dir: -1 });
  const sorted = [...rows].sort((a, b) => {
    const x = a[sort.key] ?? "", y = b[sort.key] ?? "";
    return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * sort.dir;
  });
  if (!rows.length) return <div className="empty">No campaign activity in this timeframe.</div>;
  return (
    <div className="scroll">
      <table>
        <thead><tr>
          {COLS.map(([k, label]) => (
            <th key={k} aria-sort={sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
              <button onClick={() => setSort({ key: k, dir: sort.key === k ? (-sort.dir as 1 | -1) : k === "name" ? 1 : -1 })}>
                {label}{sort.key === k ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
              </button>
            </th>
          ))}
        </tr></thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.name}>{COLS.map(([k]) => <td key={k}>{typeof r[k] === "number" ? (r[k] as number).toLocaleString() : (r[k] ?? "–")}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
