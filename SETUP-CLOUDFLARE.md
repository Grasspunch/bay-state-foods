# Putting the site live on Cloudflare (free)

On Cloudflare, the owner portal saves to a small database, so every change is live for every visitor. Without Cloudflare (`npm run dev`, or any plain static host) the site still runs as the demo, saving only in your own browser.

Everything here fits Cloudflare's free plan: Workers (100,000 requests a day) and a D1 database (5 GB). No card is needed.

## What you need
- Node.js 20 or newer (`node -v` to check).
- A free Cloudflare account: https://dash.cloudflare.com/sign-up

## Test everything on your Mac first (nothing goes to Cloudflare)
You do not need a Cloudflare account or `wrangler login` for this. It runs the real worker and a local test database on your Mac.

1. In the project folder, create a file named `.dev.vars` (git ignores it and it is never served) containing a test password:
   ```
   OWNER_PASSWORD=pick-a-test-password
   ```
2. Start it:
   ```
   npm run cf:dev
   ```
3. Open http://localhost:8787 to browse, and http://localhost:8787/#admin to sign in with the test password. Changes you make in the portal are saved in the local database, so they are still there after a reload or a restart.
4. Press Ctrl+C to stop. To start over with an empty catalog, delete the `.wrangler` folder.

The local database lives in `.wrangler/` and has nothing to do with the live one (or with Linden's). `npm run dev` (http://localhost:3000) is the plain demo instead: no worker, and the portal saves only in your browser.

## Put it on Cloudflare: one-time setup (about 10 minutes)
Run these in Terminal, in the project folder (`cd ~/Projects/bay-state-foods`). You can use the same Cloudflare account as Linden: this site has its own worker name (`bay-state-foods`) and its own database (`bay-state`), so nothing here changes Linden's site.

1. **Sign in to Cloudflare.** A browser window opens; approve it.
   ```
   npx --yes wrangler@4 login
   ```
2. **Create the database.**
   ```
   npx --yes wrangler@4 d1 create bay-state
   ```
   It prints a `database_id`. Its id is already in `wrangler.jsonc` (done December 2026). If you ever create it again, answer "n" when Wrangler offers to add it, and put the new id in `wrangler.jsonc` by hand.
3. **Set the owner password.** Pick a new one, not Linden's. It asks you to type it; it is stored by Cloudflare as a secret, never in these files. Use a long one (12+ characters).
   ```
   npx --yes wrangler@4 secret put OWNER_PASSWORD
   ```
   If it asks to create the Worker first, say yes.
4. **Put the site online.**
   ```
   npm run deploy
   ```
   It prints the address, like `https://bay-state-foods.<your-name>.workers.dev`.

## Using it
- Open `<address>/#admin` and sign in with the owner password. You stay signed in on that device for 30 days.
- Until the first save, visitors see the sample catalog. The first change in the portal saves the whole catalog to the database.
- Photos uploaded in the portal are stored in the database too (shrunk to 640 px).
- If the catalog is edited on two devices at once, the second save is refused with a "Reload" message instead of overwriting the first.
- To change the password, run step 3 again. That signs out every device.

## After changing the site's files
```
npm run deploy
```
The catalog and photos in the database are not touched by a deploy.

## Your own domain (optional)
In the Cloudflare dashboard: Workers & Pages → bay-state-foods → Settings → Domains & Routes → Add → Custom domain. The domain must be added to your Cloudflare account first (registering a domain costs money; the workers.dev address is free).

## Back up the catalog
In the portal, ··· → Copy data copies the whole catalog as text. Or:
```
npx --yes wrangler@4 d1 export bay-state --remote --output backup.sql
```

## What's where
- `worker/index.js` the small server: catalog, photo uploads, owner sign-in
- `wrangler.jsonc` Cloudflare settings
- `.assetsignore` files that are never served to visitors (the worker code, settings, notes)
