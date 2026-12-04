// each part scores 1 to 3, qualified at 6 of 12 or more.
export const BANT = [
  { key: "budget", label: "Budget", levels: ["Unknown", "Possible", "Confirmed"] },
  { key: "authority", label: "Authority", levels: ["User", "Influencer", "Decision maker"] },
  { key: "need", label: "Need", levels: ["Unknown", "Vague pain", "Explicit pain"] },
  { key: "timeline", label: "Timeline", levels: ["Unknown", "Vague", "Explicit"] },
] as const;
export const QUALIFIED_AT = 6;
export type BantScores = { budget: number | null; authority: number | null; need: number | null; timeline: number | null };

/** Total out of 12, or null until all four parts are scored. */
export function bantTotal(m: { [K in keyof BantScores]?: number | null }): number | null {
  const v = BANT.map((b) => m[b.key]);
  return v.every((x) => x != null && x >= 1 && x <= 3) ? (v as number[]).reduce((a, b) => a + b, 0) : null;
}
