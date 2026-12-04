"use client";
import { useCallback, useEffect, useState } from "react";
import Dashboard from "@/components/Dashboard";
import Team from "@/components/Team";
import type { ClientPayload, TeamPayload } from "@/lib/payload";

// The link's ?c=... value is the name of the data file. No value, or a wrong one, shows nothing.
export default function Home() {
  const [state, setState] = useState<ClientPayload | TeamPayload | "loading" | "none">("loading");
  const load = useCallback(async (token: string) => {
    if (!/^[A-Za-z0-9_-]{24,}$/.test(token)) throw new Error("bad token");
    const res = await fetch(`data/${token}.json`, { cache: "no-store" });
    if (!res.ok) throw new Error("not found");
    return res.json();
  }, []);
  useEffect(() => { load(new URLSearchParams(location.search).get("c") ?? "").then(setState, () => setState("none")); }, [load]);

  if (state === "loading") return <div className="gate muted" role="status">Loading the latest numbers.</div>;
  if (state === "none") return <div className="gate"><h1>Outbound dashboard</h1><p className="muted">Open the link you were sent to see your numbers. If the link has stopped working, ask your account lead for a new one.</p></div>;
  return state.kind === "team" ? <Team t={state} load={load} /> : <Dashboard p={state} />;
}
