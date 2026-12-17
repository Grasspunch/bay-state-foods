# Bay State Liquors & Foods website

1418 Beacon St, Brookline, MA 02446. Built from the Linden Superette site; it has its own Cloudflare worker (`bay-state-foods`) and database (`bay-state`), so deploying it never touches Linden's live site.

Static site with no build step. On Cloudflare a small worker (`worker/index.js`) saves the owner portal's changes for every visitor: see **SETUP-CLOUDFLARE.md**. Anywhere else it runs as a demo.

## Run locally
```
cd ~/Projects/bay-state-foods
npm run dev
```
Then open http://localhost:3000. (Any static server works, e.g. `python3 -m http.server 3000`.) This is the demo: the portal saves in your browser only. To test the real version on your Mac with a local database before anything goes to Cloudflare, see "Test everything on your Mac first" in SETUP-CLOUDFLARE.md (`npm run cf:dev`, http://localhost:8787).

## Pages (hash routes)
- `#home` landing: cover, featured items, departments, shop cat, hours and directions
- `#shop`, `#liquor`, `#everyday` catalog with search, department and category filters, sort, in-stock toggle, item detail
- `#admin` owner portal: add, edit, delete, mark sold out, staff picks, sale prices, upload a photo. On Cloudflare it asks for the owner password; in the demo any 4-digit PIN works.

In the demo, changes are saved in the browser's localStorage only (`baystate.catalog.v2`). On Cloudflare they are saved in a D1 database. ··· → Copy data copies the catalog as JSON.

## Files
- `index.html` markup
- `css/style.css` styles
- `js/data.js` 109 sample items, placeholder prices
- `js/app.js` catalog, routing, age gate and owner portal
- `worker/index.js`, `wrangler.jsonc`, `.assetsignore` the Cloudflare server and settings

## Put it online
Follow SETUP-CLOUDFLARE.md (free plan). Then `npm run deploy` after each change to the files.

## Store photos
There are no photos of the store yet, so the home page slides are solid colours and the Hours & directions page shows the map. To add photos, see `images/store/README.txt`. Use photos the store took or owns; pictures found on Google Images are usually copyrighted.

## Placeholder product photos
**Demo only.** `js/photos.js` points each item at a product photo found through Google and Bing Images, loaded straight from retailer sites (Walmart, Kroger, Total Wine and others). They need an internet connection, a retailer can move or remove one at any time (that item then shows a plain photo placeholder), and they are not licensed for the live site. Before launch, replace them with the store's own photos: save each to `images/products/` (names are in `images/products/FILE-NAMES.txt`) and point the item at that path in `js/photos.js`, or set it per item in the owner portal. `node fetch-photos.mjs` is another option: it downloads Open Food Facts photos (CC BY-SA) and rewrites `js/photos.js`.
