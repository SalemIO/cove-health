# Cove Health beta

[Log in](https://cove-health-beta.netlify.app/#login) or [create a Cove account](https://cove-health-beta.netlify.app/#signup) on a phone or desktop. Confirm your email using the link in your inbox. Choose **Forgot password?** to request a reset link.

Cove demonstrates a fictional 2026 insurance plan in USD. Use a nickname and a working email for the account. Use fictional details for every claim. Cove has no insurer connection and does not process insurance claims or accept medical documents.

## Explore your account

- Open your demo ID card on Home and save a copy as an image.
- Compare sample spending and switch between in-network and out-of-network coverage.
- Search Find care by specialty, clinic or provider, then bookmark a provider.
- Submit a demo claim with a sample receipt. Open the claim to download the receipt.
- Open your profile to log out or reset your demo activity across devices. Resetting keeps your login.

Everyone starts with the same sample benefits and claim history. Bookmarks, new demo claims and read notifications are separate for each account. Activity from the old browser-only demo stays separate.

## Development

Use Node.js 24 and run these commands from the repository root.

```sh
npm ci
npm test
npm run build
```

The tests use local Cloudflare emulation and simulated identities. They cover account isolation, invalid input, simultaneous saves, receipt storage limits and downloads with R2 disabled. Building creates the public files in `dist` and a Netlify Function in `.generated/functions`. The full account flow needs Netlify Identity and the function endpoint.

## Deployment and storage

Netlify deploys the web app and function on pushes to `main`. The project uses open email registration with confirmation enabled. Netlify Identity manages passwords, email, display names and session cookies.

The `activity.mjs` function forwards the session to the Cove Cloudflare Worker. The Worker validates it with the configured Netlify Identity site and uses the verified user ID as the D1 key. A version check prevents simultaneous edits from silently overwriting each other. Each account can submit up to 100 sample claims before resetting.

Cloudflare deployments are separate from Netlify. The Worker configuration is in `wrangler.jsonc`. For an approved production update, review the target database, Worker URL in `activity.mjs` and Identity URL in `worker.mjs`. Apply schema additions before deploying the Worker.

```sh
npx wrangler d1 execute cove-health-beta --remote --file=schema.sql
npx wrangler deploy
```

The beta uses D1 on Workers Free. It generates text receipts on demand from D1. The optional private R2 binding `RECEIPTS` is intentionally absent because [Cloudflare spending limits](https://developers.cloudflare.com/billing/manage/spend-management/) exclude R2. Keep it disabled while a strict dollar ceiling is required. The code limits this Worker's optional R2 writes to 10,000 objects under 1 KiB each over its lifetime, and reads to 10,000 a month across all accounts. Those counters cannot cap the Cloudflare invoice.

## Credits

[Lucide icons](https://lucide.dev/) and DM Sans are bundled with their licenses in `assets`. The illustration and action icons were made for this demo using OpenAI image generation. The unused [original sample photo](https://unsplash.com/photos/woman-in-white-crew-neck-shirt-smiling-IF9TK5Uy-KI) by Jake Nackos is excluded from the app build.
