// Applies BANT scores edited on the team page. The edits arrive as the workflow's "scores" input:
// [{"c":"ctc_…","b":1,"a":3,"n":2,"t":2}]. Anything that is not exactly that shape is skipped.
// The log is public, so it prints counts only.
import { lemlist } from "../src/lib/apis.ts";
import { parseEdits } from "../src/lib/inbox.ts";

if (process.argv[1]?.endsWith("set-scores.mts")) {
  const edits = parseEdits(process.env.SCORES ?? ""), key = process.env.LEMLIST_API_KEY;
  if (!edits.length) console.log("No score edits.");
  else if (!key) { console.log("Score edits came in, but there is no LEMLIST_API_KEY."); process.exit(1); }
  else {
    const api = lemlist(key); let done = 0, failed = 0;
    for (const e of edits) await api.setContactFields(e.contactId, e.fields).then(() => done++, () => failed++);
    console.log(`Score edits: ${done} written to lemlist, ${failed} failed.`);
    if (failed) process.exit(1);
  }
}
