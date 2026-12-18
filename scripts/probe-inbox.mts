// One-off check: can the API key see inbox tags? Prints field names and counts only, never names or message text.
const key = process.env.LEMLIST_API_KEY;
if (!key) throw new Error("LEMLIST_API_KEY missing");
const headers = { Authorization: "Basic " + Buffer.from(":" + key).toString("base64") };
const get = async (path: string) => {
  const r = await fetch("https://api.lemlist.com/api" + path, { headers });
  const t = await r.text();
  let j: any; try { j = JSON.parse(t); } catch { j = undefined; }
  return { status: r.status, j, len: t.length };
};
const shape = (v: any): string => Array.isArray(v) ? `array(${v.length})` + (v.length ? " of " + shape(v[0]) : "")
  : v && typeof v === "object" ? "object{" + Object.keys(v).join(",") + "}" : typeof v;

const labels = await get("/inbox/labels");
const list: any[] = Array.isArray(labels.j) ? labels.j : [];
const booked = list.find((l) => /meeting\s*booked/i.test(l.name ?? ""));
console.log("labels:", labels.status, "count", list.length, "booked label found:", !!booked, "label keys:", list[0] ? Object.keys(list[0]).join(",") : "");
if (booked) { const one = await get("/inbox/labels/" + booked._id); console.log("label detail:", one.status, shape(one.j)); }

const senders = await get("/team/senders");
const users: string[] = Array.isArray(senders.j) ? [...new Set(senders.j.map((s: any) => s.userId).filter(Boolean))] as string[] : [];
console.log("senders:", senders.status, "users", users.length);
const team = await get("/team");
console.log("team:", team.status, team.j ? Object.keys(team.j).join(",") : "");

let sampleContact = "";
for (const [i, u] of users.entries()) {
  const base = await get(`/inbox?userId=${u}&limit=50&page=1`);
  const data: any[] = base.j?.data ?? [];
  const keys = new Set<string>(); for (const c of data) for (const k of Object.keys(c)) keys.add(k);
  console.log(`user ${i}: inbox`, base.status, "total", base.j?.pagination?.totalItems, "pages", base.j?.pagination?.totalPages, "perPage", base.j?.pagination?.perPage);
  console.log(`user ${i}: keys`, [...keys].join(","));
  for (const k of keys) if (/label|tag/i.test(k)) {
    const withIt = data.filter((c) => Array.isArray(c[k]) ? c[k].length : c[k]);
    console.log(`user ${i}: field ${k}: set on ${withIt.length}/${data.length}; shape`, shape(withIt[0]?.[k] ?? data[0]?.[k]),
      "; has booked id:", booked ? data.some((c) => JSON.stringify(c[k] ?? "").includes(booked._id)) : "n/a");
  }
  if (data[0]?.contact) console.log(`user ${i}: contact keys`, Object.keys(data[0].contact).join(","));
  if (!sampleContact && data[0]?.contactId) sampleContact = data[0].contactId;
  if (booked) for (const q of [`labelIds=${booked._id}`, `labelId=${booked._id}`, `labels=${booked._id}`, `label=${booked._id}`, `tagIds=${booked._id}`, `tags=${booked._id}`, `listId=teamConversations`]) {
    const r = await get(`/inbox?userId=${u}&limit=1&page=1&${q}`);
    console.log(`user ${i}: try ?${q.replace(booked._id, "<id>")} ->`, r.status, "total", r.j?.pagination?.totalItems);
  }
  const big = await get(`/inbox?userId=${u}&limit=500&page=1`);
  console.log(`user ${i}: limit=500 ->`, big.status, "got", big.j?.data?.length, "perPage", big.j?.pagination?.perPage);
}
if (sampleContact) {
  const m = await get(`/inbox/${sampleContact}?limit=3`);
  const a: any[] = m.j?.data ?? [];
  console.log("messages:", m.status, "keys", a[0] ? Object.keys(a[0]).join(",") : "", "extra top keys", m.j ? Object.keys(m.j).join(",") : "");
  const c = await get(`/contacts/${sampleContact}`);
  console.log("contact:", c.status, shape(c.j).slice(0, 900));
}
