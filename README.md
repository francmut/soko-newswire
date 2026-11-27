# SOKO NEWSWIRE

A Kenya-first RSS aggregator packaged as a standalone Cloudflare Worker. The homepage keeps the original design and places up to six recent Soko Directory stories before the wider news mix. Readers can also open a dedicated Soko Directory desk.

## Deploy

Install Node.js 22 or later and sign in to a Cloudflare account with Workers and Workers KV access. Open a terminal in this folder and run:

```bash
npm install
npx wrangler login
npm run deploy
```

Open the Worker URL printed by Wrangler. Deployment uses the Cloudflare account selected by Wrangler and can provide a public workers.dev URL. Wrangler provisions the `NEWS_STORE` KV namespace on the first deploy and writes its ID to `wrangler.jsonc`. Keep that ID for future deployments to the same account. If the account requires manual provisioning, run `npx wrangler kv namespace create NEWS_STORE` and add the returned `id` to the matching binding.

## Refresh and monitor

- The full refresh runs every two hours at minute 00 on even UTC hours (odd hours in Kenya), independent of visitors.
- Quarter-hour recovery checks can seed an empty deployment and retry failed feeds, with up to three attempts per two-hour window. Healthy feeds are skipped during recovery. Cloudflare says new cron configurations can take up to 15 minutes to propagate.
- A refresh retries upstream failures on the next eligible recovery check. Previously fetched articles stay available for up to seven days if their feed fails. Source and Nairobi publication time appear on every headline. Google News RSS results may open through Google News on the way to the publisher.
- Visit `/api/health` to see the last attempt, last successful feed check, direct Soko Directory feed status and aggregate feed counts. An HTTP 503 indicates that the core snapshot is stale or the primary feed is unavailable. The headlines API can still serve saved stories.
- The homepage Refresh button reloads the current snapshot. The scheduled Worker performs the upstream ingestion.
- Cloudflare outages and publisher feed outages can delay updates. The Worker preserves the last available data and shows a delay status instead of promising a refresh succeeded.

## Preview locally

Run `npm run dev`. In another terminal, trigger local ingestion with:

```bash
curl "http://localhost:8787/__scheduled?cron=0+%2A%2F2+%2A+%2A+%2A"
```

Open `http://localhost:8787`. Running ingestion locally requires internet access to the configured feed endpoints.

## Customize

Edit `src/news.mjs` for feed sources and ordering. Edit `src/page.html` for the site layout and labels. Run `npm run deploy` to ship changes.

Cloudflare documentation: [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/) and [automatic resource provisioning](https://developers.cloudflare.com/changelog/post/2025-10-24-automatic-resource-provisioning/).
