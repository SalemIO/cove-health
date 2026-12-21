# Cove Health beta

[Log in](https://covehealth.netlify.app/#login) or [create a Cove account](https://covehealth.netlify.app/#signup) on a phone or desktop. Choose **Send code** and enter the six digits from your email within 10 minutes. To correct your address, use **Change email**. A new code replaces the previous one. Choose **Forgot password?** to request a reset link.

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

The tests use local Cloudflare emulation and simulated identities. They cover account isolation, invalid input, simultaneous saves, receipt storage limits and downloads with R2 disabled. Building creates the public files in `dist` and Netlify Functions in `.generated/functions`. The full account flow needs Netlify Identity and the function endpoint.

## Deployment and storage

Netlify deploys the web app and functions on pushes to `main`. Netlify Identity manages passwords, email, display names and session cookies.

For signup, `signup-code.mjs` requests a six-digit email code from the Cloudflare Worker. The Worker uses WorkOS Magic Auth. The beta uses the free WorkOS staging environment, so the subject starts with **[STAGING]**. Only the email address and code go to WorkOS. After verification the Netlify Function creates a confirmed Identity user, or finishes a previously pending signup. The application retains the original password reset flow.

The Worker has three secrets, `WORKOS_CLIENT_ID`, `WORKOS_API_KEY` and `SIGNUP_SERVICE_KEY`. The last value is also configured in the production deployment context on Netlify. Keep all three outside source control. Enable Magic Auth and its email delivery for the matching WorkOS environment. The app never writes passwords or codes to browser storage.

D1 holds keyed tags for signup limits. The beta reserves at most 100 sends per UTC day, 12 per IP address per hour and 10,000 total. Resend is available after 60 seconds. Each code allows five attempts and one successful use. A failed delivery consumes a send reservation.

The deployed page allows only the three Cove script paths on its own origin. The build reads the site's main and preview addresses from Netlify. Add new scripts to the list in `build.mjs` if needed. This policy also keeps the Netlify overlay off the account pages without changing team settings.

The `activity.mjs` function forwards the session to the Cove Cloudflare Worker. The Worker validates it with the configured Netlify Identity site and uses the verified user ID as the D1 key. A version check prevents simultaneous edits from silently overwriting each other. Each account can submit up to 100 sample claims before resetting.

Cloudflare deployments are separate from Netlify. The Worker configuration is in `wrangler.jsonc`. For an approved production update, review the target database, Worker URL in `activity.mjs` and Identity URL in `worker.mjs`. Apply schema additions before deploying the Worker.

```sh
npx wrangler d1 execute cove-health-beta --remote --file=schema.sql
npx wrangler deploy
```

The beta uses D1 on Workers Free. It generates text receipts on demand from D1. The optional private R2 binding `RECEIPTS` is intentionally absent because [Cloudflare spending limits](https://developers.cloudflare.com/billing/manage/spend-management/) exclude R2. Keep it disabled while a strict dollar ceiling is required. The code limits this Worker's optional R2 writes to 10,000 objects under 1 KiB each over its lifetime, and reads to 10,000 a month across all accounts. Those counters cannot cap the Cloudflare invoice.

## Credits

[Lucide icons](https://lucide.dev/) and DM Sans are bundled with their licenses in `assets`. The illustration and action icons were made for this demo using OpenAI image generation. The unused [original sample photo](https://unsplash.com/photos/woman-in-white-crew-neck-shirt-smiling-IF9TK5Uy-KI) by Jake Nackos is excluded from the app build.
