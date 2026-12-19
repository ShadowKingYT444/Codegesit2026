# Run Ride-Along without a payment method

Forge LLMs (Atlassian-hosted Claude) have no free quota. All model use is billed to the app owner, and a Developer Space
whose usage is above the free threshold with no payment method on file goes into a 14-day pre-dunning period, after
which "customers can't access your apps" ([billing for developer spaces](https://developer.atlassian.com/platform/forge/developer-space/billing-for-developer-spaces/),
[Forge LLMs pricing](https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-pricing/), read
2026-12-19). December usage is invoiced on 1 January, so that lock would fall inside the judging period.

So Ride-Along can send its model calls to an OpenAI-compatible API with **your own key** instead. Two providers are
built in, and both have a free tier with no card (as their pages said when checked in December 2026; check again):

| Provider | `LLM_PROVIDER` | Default model | Good | Watch |
|---|---|---|---|---|
| Google Gemini API (AI Studio key) | `gemini` | `gemini-3-flash-preview` | Strong models, generous free limits | Free-tier prompts may be used by Google to improve its products; use fictional demo data or the paid tier for real tickets |
| Groq | `groq` | `openai/gpt-oss-120b` | Fast answers | Free tier is about 8,000 tokens per minute; one practice turn uses about 3,000 to 4,500 input tokens, so busy use hits the limit |

The rest of Forge (functions, SQL, KVS, queues) stays inside its free monthly allowance at hackathon scale, and that
part needs no payment method: within the free threshold "No enforcement actions are taken against your apps".

## Steps (on your computer)

1. Make a free key: Google AI Studio (aistudio.google.com, "Get API key") or Groq (console.groq.com, "API Keys").
2. Check the provider on the demo ticket before you deploy. The key stays in your shell:
   ```
   LLM_PROVIDER=gemini LLM_API_KEY=<your key> npm run check:provider
   ```
   You want `CHECK PASS`. To see the model ids your key can use, add `-- --models`. To try another model, add
   `LLM_MODEL=<id>`.
3. Store the key in Forge, encrypted, in the environment you deploy (leave the value off and the CLI asks for it, so the
   key stays out of your shell history):
   ```
   forge variables set -e production LLM_PROVIDER gemini
   forge variables set -e production --encrypt LLM_API_KEY
   forge deploy -e production
   ```
   Do the same without `-e production` for the development environment if you test there first.
4. In Ride-Along, **Settings**: "Model runs on: Google Gemini API". Press **Test the model connection**. You want
   "Works".
5. Optional, slower and uses more of the free quota: `LLM_PROVIDER=gemini LLM_API_KEY=<key> LLM_PARALLEL=2 npm run eval:redcaller`.

Without `LLM_PROVIDER`, the app uses Forge LLMs exactly as before.

## What changes

- Model calls leave Atlassian for the provider you chose, so the app is no longer "Runs on Atlassian" eligible. The
  Codegeist 2026 rules require a Forge app and do not require Runs on Atlassian or Forge LLMs (rules section 4, read
  2026-12-19). The manifest lists the two hosts under `permissions.external.fetch.backend`, so admins see them at
  install.
- Every eval number in [CLAIMS.md](CLAIMS.md) was measured on Claude Sonnet. A free model has not been evaluated by us.
  `npm run check:provider` and `npm run eval:redcaller` are how you check it.
- When a free tier is over its limit, the trainee sees "The free model API is over its rate limit just now. Wait a
  minute and send the reply again." The daily cap in Settings (default 400 calls) still applies.
- The key is an encrypted Forge variable. It is never sent to the browser, stored in the database or logged.
