import { expect, test } from "vitest";
import { parseCampaignName } from "@/lib/parse";

// Made-up client names with the same shapes as real ones: one word, two words, an ampersand, a short code.
const LIST = [["xy", ["XY"]], ["acme", ["Acme"]], ["north", ["North"]], ["bc", ["B&C"]], ["blue", ["Blue Sky", "BlueSky"]], ["ifs", ["IFS Group", "IFS"]]] as const;
const clients = LIST.map(([, prefixes], i) => ({ id: i + 1, prefixes: [...prefixes] }));
const id = (slug: string) => LIST.findIndex((c) => c[0] === slug) + 1;
const p = (n: string) => parseCampaignName(n, clients);

test.each([
  ["XY Email Sprint 50 | Coaches | EU", "xy", "email", 50, "Coaches · EU"],
  ["North Maria Linkedin Sprint 46 link-free", "north", "linkedin", 46, "Maria link-free"],
  ["IFS Group Brokers Email Sprint 50", "ifs", "email", 50, "Brokers"],
  ["Blue Sky Email Sprint 50 | Energy and Industrial", "blue", "email", 50, "Energy and Industrial"],
  ["B&C Linkedin Sprint 49", "bc", "linkedin", 49, null],
  ["XY Linkedin Sprint 49 Partnername", "xy", "linkedin", 49, "Partnername"],
  ["Acme Sprint 34", "acme", "mixed", 34, null],
])("%s", (name, slug, channel, sprint, variant) => {
  expect(p(name)).toEqual({ clientId: id(slug), channel, sprint, variant });
});

test("prefix must be a whole word, unknown names stay unassigned", () => {
  expect(p("XYZ Email Sprint 1").clientId).toBeNull();
  expect(p("Random test campaign")).toEqual({ clientId: null, channel: "mixed", sprint: null, variant: "Random test campaign" });
});

