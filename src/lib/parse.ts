// Campaign names carry the client, channel and sprint:
//   "<Client> [Sender] <Email|Linkedin> Sprint <N> [suffix] [| Segment] [| Region]"
// Older ones have no channel word: "Acme Sprint 34".
export type ClientPrefix = { id: number; prefixes: string[] };
export type Parsed = { clientId: number | null; channel: "email" | "linkedin" | "mixed"; sprint: number | null; variant: string | null };

export function parseCampaignName(name: string, clients: ClientPrefix[]): Parsed {
  const [head, ...rest] = name.split("|").map((s) => s.trim());
  const lower = head.toLowerCase();

  let clientId: number | null = null;
  let tail = head;
  let best = 0;
  for (const c of clients)
    for (const p of c.prefixes) {
      const pl = p.toLowerCase();
      const hit = lower === pl || lower.startsWith(pl + " ");
      if (hit && p.length > best) { best = p.length; clientId = c.id; tail = head.slice(p.length).trim(); }
    }

  const channel = /\bemail\b/i.test(tail) ? "email" : /\blinked ?in\b/i.test(tail) ? "linkedin" : "mixed";
  const m = tail.match(/\bsprint\s*(\d+)/i);
  const sprint = m ? Number(m[1]) : null;

  // Whatever is left (sender, "link-free", segment, region) becomes the variant label.
  const extra = tail.replace(/\bsprint\s*\d+/i, " ").replace(/\b(email|linked ?in)\b/gi, " ").replace(/\s+/g, " ").trim();
  const variant = [extra, ...rest].filter(Boolean).join(" · ") || null;
  return { clientId, channel, sprint, variant };
}
