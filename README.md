# hollowgate-site

Builds the read-only website of Hollowgate's Obsidian vault, https://hollowgate-vault.pages.dev, with [Quartz](https://quartz.jzhao.xyz) 5.

The vault lives in a separate private repository. The Cloudflare Pages project `hollowgate-vault` is connected to that repository and builds on every push to its production branch, `ai-staging`, that changes `vault/`. Its build command clones this repo and runs `build.sh`, so the game repository holds no site files.

| File | What it is |
| --- | --- |
| `build.sh` | Fetches Quartz at a pinned commit, copies `vault/` in, builds into `_site/` |
| `quartz.config.yaml` | Site settings over Quartz's defaults |
| `index.md` | The home page |
| `custom.scss` | Canvases and the notes' Properties block in Obsidian's look, light and dark; every value is Obsidian's own, from its `app.css` |
| `plugins/hollowgate-ui/` | A local Quartz plugin: a Properties block on every note (and so on canvas cards), filename labels on image cards, Obsidian's preset colours per theme, Obsidian's zoom scaling and dot grid, and a canvas sidebar that stays open across pages |
| `_headers` | `X-Robots-Tag: noindex` on every page |

## Cloudflare Pages settings

- Production branch `ai-staging`; preview deployments off.
- Build watch paths: include `vault/*`.
- Build command: `git clone --depth 1 --branch site https://github.com/kevinshibuya/hollowgate-site.git /tmp/hollowgate-site && bash /tmp/hollowgate-site/build.sh`
- Build output directory: `_site`
- Environment variable `NODE_VERSION=22.22.0` (Quartz needs Node 22.22 or newer).

A change here does not trigger a build by itself: retry the latest deployment in the Cloudflare dashboard, or push a vault change.

## Building locally

From a checkout of the game repository, with Node 22.22 or newer:

```sh
bash ~/path/to/hollowgate-site/build.sh   # writes ./_site
```
