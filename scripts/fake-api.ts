// A stand-in for the Lemlist and ElevenLabs APIs, for tests and the local demo. Newest first, like the real ones.
export type FakeAct = { _id: string; type: string; createdAt: string; campaignId: string; campaignName: string; leadId: string; leadCompanyName?: string; isFirst: boolean; bot?: boolean };
export type FakeConv = { conversation_id: string; agent_id: string; agent_name: string; start_time_unix_secs: number; call_duration_secs: number; message_count: number; status: string; call_successful: string };

export type FakeInbox = { labels: { _id: string; name: string }[]; users: Record<string, object[]>; msgs: Record<string, object[]>; contacts?: Record<string, object> };

export function fakeApi(acts: FakeAct[], convs: FakeConv[], campaigns: { _id: string; name: string; status: string }[] = [], inbox?: FakeInbox) {
  const sorted = [...acts].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return (async (input: string | URL, init?: RequestInit) => {
    const u = new URL(String(input)), sp = u.searchParams;
    if (inbox && init?.method === "POST" && u.pathname === "/api/contacts") {
      // Mimics lemlist: under fillEmptyOnly a stored value is kept.
      const { contactId, ...f } = JSON.parse(String(init.body)), c = ((inbox.contacts ??= {})[contactId] ??= {}) as { fields?: Record<string, unknown> };
      c.fields ??= {};
      for (const [k, v] of Object.entries(f)) if (sp.get("updateStrategy") !== "fillEmptyOnly" || c.fields[k] == null || c.fields[k] === "") c.fields[k] = v;
      return new Response("{}", { status: 200 });
    }
    const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200 });
    if (inbox && u.pathname === "/api/inbox/labels") return json(inbox.labels);
    if (inbox && u.pathname === "/api/team") return json({ userIds: Object.keys(inbox.users) });
    if (inbox && u.pathname === "/api/inbox") {
      const all = inbox.users[sp.get("userId")!] ?? [], page = Number(sp.get("page") ?? 1), per = 2; // tiny pages, to exercise paging
      return json({ data: all.slice((page - 1) * per, page * per), pagination: { totalPages: Math.ceil(all.length / per) } });
    }
    if (inbox && u.pathname.startsWith("/api/inbox/")) return json({ data: inbox.msgs[decodeURIComponent(u.pathname.slice(11))] ?? [] });
    if (inbox && u.pathname.startsWith("/api/contacts/")) return json(inbox.contacts?.[u.pathname.slice(14)] ?? {});
    if (u.pathname === "/api/campaigns") return json(sp.get("page") === "1" ? campaigns : []);
    if (u.pathname === "/api/activities") {
      let rows = sorted;
      if (sp.get("maxDate")) rows = rows.filter((a) => a.createdAt <= sp.get("maxDate")!);
      if (sp.get("minDate")) rows = rows.filter((a) => a.createdAt >= sp.get("minDate")!);
      const off = Number(sp.get("offset") ?? 0);
      return json(rows.slice(off, off + 100));
    }
    if (u.pathname.endsWith("/agents")) return json({ agents: [...new Map(convs.map((c) => [c.agent_id, { agent_id: c.agent_id, name: c.agent_name }])).values()], has_more: false });
    if (u.pathname.endsWith("/conversations")) {
      const start = Number(sp.get("cursor") ?? 0);
      return json({ conversations: convs.slice(start, start + 100), has_more: start + 100 < convs.length, next_cursor: String(start + 100) });
    }
    return new Response("nope", { status: 404 });
  }) as typeof fetch;
}
