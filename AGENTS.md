# Deploying this project with an AI agent

Use this file when a user asks you to deploy the gateway to their Cloudflare account. It is written for coding agents such as Claude Code, Codex and Cursor.

## Rules

- Never ask the user to paste API tokens, passwords or account IDs into chat. Ask them to run the command themselves, or to put the value in the shell environment.
- Never invent a database ID. Use the one the command prints.
- Do not change the admin account. The first person to register becomes platform admin, so the user registers themselves in the browser.
- Stop and report the exact error text if a step fails. Do not guess fixes for authentication errors.

## Steps

1. Check Node 22 or newer with `node -v`.
2. Install dependencies with `npm install`.
3. Ask the user to run `npx wrangler login` themselves. It opens a browser. If it is already logged in, `npx wrangler whoami` shows the account.
4. Create the database with `npx wrangler d1 create cloudflare-ai-gateway`. Copy the `database_id` it prints into the `d1_databases` entry in `wrangler.jsonc`, replacing the existing `database_id` value. If the entry has none, add one.
5. Run `npm run deploy`. It applies the database migrations and deploys the Worker. Copy the URL it prints.
6. Tell the user to open the URL and register the first account. That account becomes platform admin.
7. Optional, for credit and spend figures: the user creates a Cloudflare API token with "AI Gateway Read" and "Account Analytics Read", then runs `npx wrangler secret put CF_API_TOKEN` and `npx wrangler secret put CF_ACCOUNT_ID` themselves.

## Checks

- `npm run typecheck` and `npm test` should pass before deploying a change.
- `curl -s <worker-url>/health` should return `{"ok":true}`.

## Local development

`cp .dev.vars.example .dev.vars`, set a local value for any secret, then `npm run dev`. Model calls still use the user's Cloudflare account and bill it.
