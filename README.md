# Outbound dashboard

Live outbound reporting from Lemlist (email, LinkedIn) and ElevenLabs (calls), hosted on GitHub Pages.

Every hour a GitHub Actions job pulls new activity, works out the numbers and publishes a static site.
Each client has a page behind a long secret link. The team has one page that shows every client.

## What is and is not in this repo

This repo holds code only. It is safe for it to be public.

- Client names, campaign prefixes, secret links and meetings live in the `DASHBOARD_CONFIG` secret.
- API keys live in secrets.
- Synced history is kept encrypted in the Actions cache. It is never committed.

The published site is public like any GitHub Pages site. A client page is reachable only by its link,
because the link is the name of its data file. Client data files hold totals and
(if switched on) company names. They hold no campaign names, lead names, emails, message text or call summaries.
Campaign names and meeting names are in the team file only.
Anyone who has a link can open it, so treat links like passwords. To cut one off, change that token in the config.

## Set up

1. **Settings → Pages → Source:** choose "GitHub Actions".
2. **Settings → Secrets and variables → Actions → New repository secret**, four times:
   - `LEMLIST_API_KEY`
   - `ELEVENLABS_API_KEY`
   - `STORE_KEY`: any long random text. It encrypts the saved history. If you change it, history reloads from scratch.
   - `DASHBOARD_CONFIG`: the JSON described below.
3. **Actions → Refresh dashboard → Run workflow.** The first run loads all history and can take a while.
4. Open `https://<owner>.github.io/<repo>/?c=<teamToken>`.

## Config

See `config/dashboard.example.json`. Paste the whole JSON into the `DASHBOARD_CONFIG` secret.

- `clients[].prefixes`: how that client's Lemlist campaign names start. Channel and sprint number are read from the name too
  (`<Client> [Sender] <Email|Linkedin> Sprint <N> [| Segment] [| Region]`).
- `clients[].token` and `teamToken`: 24 or more letters, digits, `-` or `_`. All different. These are the secret links.
- `clients[].agents`: ElevenLabs agent names or ids. The team page lists agents not yet given to a client.
- `clients[].showCompanies`: set `false` to hide the "companies this week" list from that client.
- `meetings[]`: booked and in-process meetings with BANT scores (budget, authority, need, timeline, 1 to 3 each).
  Qualified at 6 of 12 or more. Clients see one line per meeting: date, company, status, scores and a Hot, Warm or Early rating.
  The company is left out when `showCompanies` is `false`. Only the team page shows the person and the note.
- `minCallMessages`: a call counts only with more than this many messages. Default 3.

### Meetings in a Google Sheet (optional)

Easier than editing the secret for every meeting.

1. Make a sheet with these headers in row 1: `client, lead, company, status, date, budget, authority, need, timeline, note`
   (see `config/meetings-template.csv`). `status` is `booked` or `in process`. `date` is `YYYY-MM-DD`. Scores are 1, 2 or 3.
   `client` is the client's name or campaign prefix from the config.
2. File → Share → Publish to web → pick that tab → "Comma-separated values (.csv)" → Publish. Copy the link.
3. Save the link as the `MEETINGS_SHEET_URL` secret.

Rows show up on the next run. A row with a mistake is skipped and listed on the team page. If the sheet cannot be reached,
the last good copy is used. Anyone who has the published link can read the sheet, so treat it like the other secrets.

A config change shows up on the next run. Run the workflow by hand to see it sooner.

## Good to know

- If a sync fails, the pages still publish with an "out of date" banner and the run goes red, so GitHub emails you.
- GitHub pauses scheduled workflows after 60 days with no repo activity. It emails first. One click turns it back on.
- Scheduled runs can start several minutes late when GitHub is busy.

## Run locally

```bash
npm install
```

```bash
npm run demo
```

```bash
npm run dev
```

`npm run demo` writes made-up data and prints the links to open. `npm test` runs the tests.
