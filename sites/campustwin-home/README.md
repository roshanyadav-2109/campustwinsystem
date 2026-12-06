# campustwin.org home pages

The public home and marketing pages of campustwin.org. Until 2026-12-06 their source was in no repository: this copy was
taken from the live site that day (every page and file checked byte for byte against live, Cloudflare's own analytics tag
aside, which Cloudflare adds by itself). From here, change them here and deploy:

    cd sites/campustwin-home && npx wrangler deploy

Served by the Worker `campustwin-site` (Cloudflare account Eternitysaas) as static files: no server code. The CampusTwin app
(`tsnms-erp`) keeps `campustwin.org/auth/*` and every `*.campustwin.org` address.
