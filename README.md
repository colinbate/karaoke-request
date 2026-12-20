# Karaoke Request

A simple app to manage karaoke song requests. Designed to be deployed to Cloudflare. No auth on the admin side, would need Cloudflare access to protect it.

---

## Song suitability

Protect `/admin` and `/admin/*` on each hostname with Cloudflare Access. The app has no built-in host login, and hosts can trigger billable AI requests.

Set `AI_GATEWAY_ID` in `cloudflare.config.ts` to the gateway you want to use. It defaults to `default`. To spend prepaid gateway credits, select Unified billing for Workers AI on that gateway. See [Cloudflare's binding guide](https://developers.cloudflare.com/ai-gateway/usage/worker-binding-methods/).

In Event settings, enable **Suitability and decline**. Only a host clicking the search icon triggers an assessment. The server reads the queued song and sends its title, artist and explicit flag to Llama 3.3 70B via the Workers AI binding. The host page reuses successful assessments while open and requests a one-day gateway cache. The assessment relies on model knowledge, so check unfamiliar songs and alternate versions yourself. Declining a request is a separate host decision.

### Local AI testing

`pnpm dev` uses local D1 and connects to Cloudflare for Workers AI, so sign in first with `pnpm exec cf auth login`. Assessments you trigger locally are real and may incur inference charges.

## Developing

1. Download the entire catelog: https://www.karafun.com/karaoke-song-list.html
2. Run `awk -F';' '$NF ~ /English/' karafuncatalog.csv > karafun-english.csv`
3. Run `node convert-songs.js karafun-english.csv`

Once you've installed dependencies with `pnpm install`, start the development server:

```sh
pnpm run dev
```

## Building

To create a production version of your app:

```sh
pnpm run build
```

You can preview the production build with `pnpm run preview`, which runs the built Worker in Cloudflare's local runtime.

## Cloudflare

The Worker is configured in `cloudflare.config.ts` and managed with the `cf` CLI rather than Wrangler. Sign in once with `pnpm exec cf auth login`.

- `pnpm run db:migrate` applies D1 migrations to the local database in `.cloudflare/state`.
- `pnpm run db:migrate:prod` applies them to the production database.
- `pnpm run deploy` builds and deploys.
- `pnpm run cf-typegen` regenerates binding types after changing `cloudflare.config.ts`.
