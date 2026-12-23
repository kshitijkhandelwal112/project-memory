# Deployment

You need free accounts at [Supabase](https://supabase.com/dashboard), [Cloudflare](https://dash.cloudflare.com/sign-up) and GitHub. No credit card is required for the free plans. When you are done, every push to `main` is tested and deployed.

> Stay on Cloudflare's **Workers Free** plan. There, AI requests beyond the daily allowance simply fail. On the paid plan they would be billed. The app's own limit (9,000 neurons a day) stays below the free allowance either way.

## 1. Supabase

1. **New project.** Choose a region near you (Mumbai for India). Let it generate a database password and **save the password**.
2. **Authentication, Sign In / Providers:** turn on **Allow anonymous sign-ins**.
3. **Authentication, Rate Limits:** raise *anonymous sign-ins* from 30 to, for example, 200 per hour. The limit counts per network address, and a whole campus can share one.
4. Write down:
   - the **project ref**: the part before `.supabase.co` in your project URL
   - the **publishable key** (`sb_publishable_...`): Settings, API Keys. **Not** the secret key.
5. **Access token:** [Account, Access Tokens](https://supabase.com/dashboard/account/tokens), generate one for this repository.

Do not create tables by hand; the migrations do that.

## 2. Cloudflare

1. Open **Workers & Pages** once and choose your `workers.dev` subdomain if you are asked.
2. Copy the **Account ID** shown there.
3. Create an **API token**: Account API tokens, Create Token, the "Edit Cloudflare Workers" template, limited to your account. If the deployment later reports a missing permission for the AI binding, add *Workers AI: Read* to the token.

## 3. GitHub

In the repository: **Settings, Secrets and variables, Actions**.

| Tab | Name | Value |
| --- | --- | --- |
| Secrets | `SUPABASE_ACCESS_TOKEN` | from step 1.5 |
| Secrets | `SUPABASE_DB_PASSWORD` | from step 1.1 |
| Secrets | `CLOUDFLARE_API_TOKEN` | from step 2.3 |
| Secrets | `CLOUDFLARE_ACCOUNT_ID` | from step 2.2 |
| Variables | `SUPABASE_PROJECT_REF` | from step 1.4 |
| Variables | `SUPABASE_PUBLISHABLE_KEY` | from step 1.4 |

Then **Actions, Test and deploy, Run workflow**. The run's summary shows the address of your site, `https://project-memory.<your-subdomain>.workers.dev`.

## 4. Check it

- `/api/status` on your site should say `"ready": true` and name the model.
- Create a project with a description. The first structure should appear within a minute.
- Open the site in a second browser, join with the key, and approve the request.

## Without GitHub Actions

```bash
npm install
npx supabase link --project-ref YOUR_REF && npx supabase db push   # asks for the database password
cp .env.example .env.local                                         # fill in both values
npm run build
npx wrangler login
npx wrangler deploy --var SUPABASE_URL:https://YOUR_REF.supabase.co --var SUPABASE_PUBLISHABLE_KEY:sb_publishable_...
```

## AI during development

`npm run dev` forwards `/api` to a Worker on port 8787. Copy `.dev.vars.example` to `.dev.vars`, fill it in, and run `npx wrangler login` once and then `npm run build && npm run dev:worker`. Workers AI has no offline version, so this uses your real daily allowance.

To use a local model instead, install [Ollama](https://ollama.com), pull a model, and set the `AI_PROVIDER` lines in `.dev.vars`. Then nothing leaves your computer.

## When something goes wrong

| What you see | Cause |
| --- | --- |
| "Anonymous sign-ins are disabled" | Step 1.2 |
| "Too many new browsers signed up from this network" | Step 1.3 |
| "This site is not connected to a database yet" | It was built without the two Supabase values |
| "The configured AI model now needs a paid plan" / "is no longer available" | Cloudflare changed its catalogue. Pick another free model on the [pricing page](https://developers.cloudflare.com/workers-ai/platform/pricing/), set `AI_MODEL` in `wrangler.jsonc`, and add its rates to `worker/ai/workers-ai.ts` |
| The site cannot reach the server after a quiet week | Supabase paused the free project. Resume it in the dashboard |
| The deploy job says "Not deployed. Still missing: ..." | Add the values it lists, step 3 |
