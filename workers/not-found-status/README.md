# Real 404s at the Cloudflare edge

outreign.io answers an address that has no page with the homepage's HTML and a
`200`. The app draws its "Page not found" screen in the browser, but crawlers
and AI agents read the status, so a made-up URL looks like a real page. The host
does not read `netlify.toml` or `public/_headers`, so the status can only be
changed where the response is made: the Cloudflare edge in front of the site.

`worker.js` changes one thing. When the host answered with the homepage's HTML
for a path that is not the homepage and not a route in `src/App.tsx`, the
response becomes a `404` with `X-Robots-Tag: noindex` and a short "Page not
found" body. Prerendered pages, files, the app's own routes (dashboard,
settings, auth and the rest) and every non-HTML response pass through as they
are. The body keeps the app's scripts, so a browser still shows the same
NotFound page it shows today.

## Deploy (once)

1. Cloudflare dashboard → **Workers & Pages → Create → Create Worker**, name it
   `outreign-not-found`, and replace its code with `worker.js`. Deploy.
2. On the `outreign.io` zone → **Workers Routes → Add route**: route
   `outreign.io/*`, worker `outreign-not-found`.
3. The `outreign.io` DNS record must be **Proxied** (orange cloud), or the route
   never runs.

If a worker is already bound to `outreign.io/*`, merge this logic into it rather
than adding a second route: Cloudflare runs only one worker per route.

## Check

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://outreign.io/this-page-does-not-exist   # 404
curl -s -o /dev/null -w "%{http_code}\n" https://outreign.io/pricing                     # 200
curl -s -o /dev/null -w "%{http_code}\n" https://outreign.io/dashboard                   # 200
```

## Keeping it in step

`APP_ROUTES` in `worker.js` is a copy of the `<Route path>` values in
`src/App.tsx`. `src/lib/not-found-worker.test.ts` fails when the two differ, so
a new route is caught in CI. Paste the updated `worker.js` into Cloudflare after
merging such a change. Until then the new route still works for visitors; only
its status reads 404.
