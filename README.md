# Karaoke Request

A simple app to manage karaoke song requests. Designed to be deployed to Cloudflare. No auth on the admin side, would need Cloudflare access to protect it.

---

## Song suitability

Protect `/admin` and `/admin/*` on each hostname with Cloudflare Access. The app has no built-in host login, and hosts can trigger billable AI requests.

Set `AI_GATEWAY_ID` in `wrangler.toml` to the gateway you want to use. It defaults to `default`. To spend prepaid gateway credits, select Unified billing for Workers AI on that gateway. See [Cloudflare's binding guide](https://developers.cloudflare.com/ai-gateway/usage/worker-binding-methods/).

In Event settings, enable **Suitability and decline**. Only a host clicking the search icon triggers an assessment. The server reads the queued song and sends its title, artist and explicit flag to Llama 3.3 70B via the Workers AI binding. The host page reuses successful assessments while open and requests a one-day gateway cache. The assessment relies on model knowledge, so check unfamiliar songs and alternate versions yourself. Declining a request is a separate host decision.

### Local AI testing

`pnpm dev` uses local D1 without starting a Cloudflare preview session. The suitability dialog explains when live AI is off. To test real assessments, use `KARAOKE_REMOTE_AI=1 pnpm dev` in a shell authenticated with Wrangler. This requires a working Cloudflare remote preview session and may incur inference charges. This setting only affects local emulation.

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

You can preview the production build with `pnpm run preview`.
