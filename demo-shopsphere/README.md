# ShopSphere demo storefront

Run the API with `npm run dev:backend`, then start the storefront with
`npm run dev:shopsphere` and open <http://localhost:5174>.

Paste a development SDK key from the platform's SDK Keys page into the
Connection Bar. The key is stored in this browser's `localStorage` and sent
directly to `http://localhost:3000/api/v1`; do not use a production server key
in a browser demo. Batch evaluations use the active ShopSphere user context.

The backend should be migrated and seeded before the demo. Its CORS setting
allows both the platform frontend (`5173`) and this storefront (`5174`).
