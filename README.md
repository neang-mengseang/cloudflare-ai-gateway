# Cloudflare AI Gateway

An open-source, self-hosted, OpenAI-compatible AI gateway you can deploy to your own Cloudflare account. It runs on Cloudflare Workers and sends requests through [Cloudflare AI Gateway](https://developers.cloudflare.com/ai-gateway/) to Workers AI, OpenAI, Anthropic and Google models.

> Community project. Not affiliated with, endorsed by, or sponsored by Cloudflare, Inc. "Cloudflare" is a trademark of Cloudflare, Inc.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/neang-mengseang/cloudflare-ai-gateway)

## Features

- `/v1/chat/completions` (with streaming), `/v1/embeddings`, `/v1/models`
- Model list read live from Cloudflare's catalog, grouped by provider
- Your own API keys, stored only as SHA-256 hashes, with per-key rate limits and model restrictions
- Workers AI free allowance meter, plus AI Gateway credit balance and spend (optional)
- Dashboard: generate and revoke keys, and monitor each one over 24h, 7d or 30d
- User accounts: the first one is the platform admin, who adds admins and members
- Tracking: requests, success rate, rate-limit hits, status codes, prompt and completion tokens, average and p95 latency, time to first token, error messages, traffic chart, CSV export
- Rejected, failed and disconnected requests are logged too (not ones with an invalid key)
- Model aliases (`fast`, `smart`, `gemma`, `embed`)
- Workers AI works without any provider API key

## Screenshots

All data shown is made-up demo data.

### Overview: live traffic routes, charts and per-model usage
![Overview](docs/screenshots/overview.png)

### Light mode
![Overview in light mode](docs/screenshots/overview-light.png)

### API keys
![First visit with no keys yet](docs/screenshots/empty-keys.png)

![API keys with usage for each](docs/screenshots/api-keys.png)

![Create a key and pick its allowed models](docs/screenshots/create-key.png)

### Request log
![Searchable request log with details](docs/screenshots/requests.png)

### Users and first-run setup
![User management](docs/screenshots/users.png)

![Creating the platform admin](docs/screenshots/setup.png)

### Models
![Model catalogue with a ready-to-copy request](docs/screenshots/models.png)

## Deploy

**From the command line** (Node 22+). Recommended: it needs no GitHub connection.

```sh
npm install
npx wrangler login
npx wrangler d1 create cloudflare-ai-gateway   # add the printed database_id to wrangler.jsonc
npm run deploy
```

**With an AI agent:** point Claude Code, Codex or Cursor at [AGENTS.md](AGENTS.md) and ask it to deploy; it walks through the steps and leaves login and registration to you.

**One click (alternative):** use the Deploy to Cloudflare button above. It connects your GitHub account, so it can fail if that authorization has expired; reinstall the Cloudflare GitHub App and try again.

**Then open your Worker URL straight away and register.** The first account created becomes the platform admin, so until you do, anyone who finds the URL can claim it.

### Users

| Role | Can do |
|---|---|
| Platform admin | Everything an admin can; cannot be disabled or demoted |
| Admin | All keys and usage, and manage users |
| Member | Own keys and usage only, rate limit capped at `DEFAULT_RPM` |

Members can still create keys that use paid models.

Forgot the platform admin password? This removes all accounts so you can register again (keys keep working):

```sh
npx wrangler d1 execute DB --remote --command "DELETE FROM users; DELETE FROM sessions;"
```

## Use

```sh
curl https://YOUR-WORKER.workers.dev/v1/chat/completions \
  -H "Authorization: Bearer cag_..." \
  -H "Content-Type: application/json" \
  -d '{"model":"fast","messages":[{"role":"user","content":"Hello"}]}'
```

With an OpenAI SDK:

```ts
const client = new OpenAI({ baseURL: "https://YOUR-WORKER.workers.dev/v1", apiKey: "cag_..." });
```

## Models

| You send | Runs on |
|---|---|
| `fast`, `smart`, `gemma`, `embed` | Workers AI (aliases in `src/config.ts`) |
| `@cf/...` | Workers AI |
| `provider/model`, such as `openai/...` or `anthropic/...` | That provider, through AI Gateway |

External models need either [Unified Billing](https://developers.cloudflare.com/ai-gateway/features/unified-billing/) credits or your provider key stored in the gateway (BYOK, alias `default`). Provider keys never go into this Worker.

**Cost warning:** a key with no model restriction can call paid models. Set "Allowed models" on keys you hand to others.

## Configuration

| Setting | Where | Default |
|---|---|---|
| `AI_GATEWAY_ID` | `wrangler.jsonc` | `default` |
| `DEFAULT_RPM` | `wrangler.jsonc` | `60` |
| `LOG_RETENTION_DAYS` | `wrangler.jsonc` | `90` |

## Usage and billing tracking

**Free allowance:** Workers AI includes 10,000 Neurons a day, resetting at 00:00 UTC. The gateway *estimates* Neurons from token counts and the [published rates](https://developers.cloudflare.com/workers-ai/platform/pricing/). Every Workers AI request gets an estimate, shown per request, key, model and over time; when a model reports no token count, it is approximated from text length. It cannot see other apps on your account.

**Credits and spend (optional):** create a Cloudflare API token with *AI Gateway Read* and *Account Analytics Read*, then:

```sh
npx wrangler secret put CF_API_TOKEN
npx wrangler secret put CF_ACCOUNT_ID
```

Only admins see these figures. Spend is Cloudflare's estimate for the whole account.

## Project layout

| Path | Contents |
|---|---|
| `src/` | Worker: public `/v1` API, admin API, provider translation |
| `web/` | Dashboard: React, Tailwind CSS, Motion, Recharts, Lucide icons |
| `migrations/` | D1 schema |

Provider logos come from [LobeHub Icons](https://github.com/lobehub/lobe-icons). All logos are trademarks of their owners and are used only to identify models.

## Local development

```sh
npm run dev        # build the dashboard and start the Worker
npm run dev:web    # optional, second terminal: dashboard with hot reload
```

AI calls run on your Cloudflare account even in local development, so `npx wrangler login` is required and usage is billed. `npm test` uses a stub and needs no account.

## Limitations

- The model list comes from the [public catalog page](https://developers.cloudflare.com/ai/models/), which is documentation and not an API. If its format changes, the dashboard shows a short built-in list.
- Listed does not mean tested: some providers or models may need a request format the gateway does not translate.
- Anthropic models: text only; tool calling is not translated yet.
- Token counts are recorded only when the provider reports them.
- No per-key dollar cost; per-key tracking covers tokens and estimated Neurons.
- Usage logs never store prompts or responses, but provider error messages are kept. AI Gateway's own logging is on by default and does store prompts; change it in the Cloudflare dashboard.

## License

[MIT](LICENSE)
