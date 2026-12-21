# Cove Health

A mobile-first health insurance member portal built with HTML, CSS and JavaScript. All plan terms, claims, provider locations and member details are fictional. This demo uses USD and a 2026 sample plan.

## Try it

- Open the digital ID card on Home, copy its ID, or save the sample card as an image.
- Compare individual spending by year. Select a spending label for details.
- Open Coverage to compare in-network and out-of-network benefits.
- Search Find care by specialty, clinic or provider. Bookmark a provider, then use the Saved filter to find it again.
- Submit a sample claim and review the new entry under Claims. In-review claims do not change the spending totals.
- Open the member profile and choose Reset demo to clear saved providers, demo claims and notification changes in this browser.

Do not enter actual personal or medical information. There is no insurer connection or claim processing service. Browser storage is for demo state only.

## Local preview

Serve this folder with any static HTTP server. For example, run `python3 -m http.server 8000` from this directory and visit http://localhost:8000. No build or environment variables are required. Clipboard access works on localhost or HTTPS.

## Deployment

Netlify publishes this repository directly from the main branch. The settings are in `netlify.toml`. All routes are URL fragments, so a separate router configuration is unnecessary.

## Project files

- `data.js` contains the sample member, plan terms, claims and organizations.
- `app.js` handles views, interactions and browser storage.
- `style.css` defines layout and visual design. `manifest.webmanifest` sets the home screen name and icons.
- `icons.js` contains selected [Lucide icons](https://lucide.dev/). See `assets/lucide-license.txt`.
- The DM Sans typeface is bundled under the SIL Open Font License. See `assets/OFL.txt`.
- The sample profile uses a [photo by Jake Nackos](https://unsplash.com/photos/woman-in-white-crew-neck-shirt-smiling-IF9TK5Uy-KI) from Unsplash. The illustration and action icons were made for this demo using OpenAI image generation.
