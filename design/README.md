# Design copy

Plain HTML and CSS snapshots of the demo environment, with every script removed. This is a design copy, not the app: nothing
works (no sign-in, no forms, no charts that need JavaScript), and links only go between the pages listed in `index.html`.

How to edit: open any `.html` file, or a stylesheet in `assets/`, in an editor, save, and refresh the page in a browser. No
install, no server, no build. Page files are in one folder per product (`campustwin/`, `console/`, ...); shared styles, fonts and
images are in `assets/`. Edit the stylesheets in `assets/` to change the look of every page at once.

Live copy: https://design.campustwin.org (assets-only Cloudflare Worker `eternity-design`, deployed with
`npx wrangler@4 deploy` from this folder). Pages are marked noindex.
