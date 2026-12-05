# Deploying Gutter Crown

Gutter Crown is a static site. `npm run build` type-checks the project and writes `dist/`: `index.html`, one
JavaScript file, one CSS file and a favicon. It has no server code, environment variables or URL rewrites. Vite
builds with a relative base (`./`), so the same `dist/` works at a domain root, under a sub-path such as
`/crimegame/`, or on a custom domain without rebuilding. The page loads only its own files; `npm run smoke` fails
if it requests anything from another origin.

This repository deploys to GitHub Pages at <https://zenontherocks.github.io/crimegame/> once Pages is turned on in
its settings (step 2 below). If that link returns 404, step 2 has not been done yet.

## GitHub Pages (the primary host)

### What the workflow does

`.github/workflows/deploy.yml` ("Test and deploy") runs on every push to any branch, on pull requests, and on
demand (Actions → Test and deploy → Run workflow).

1. **`check`** (Ubuntu, the Node version in `.nvmrc`): `npm ci`, `npm run typecheck`, `npm test`, `npm run build`,
   then installs Playwright's Chromium and runs `npm run smoke` against the `dist/` it just built. The smoke
   screenshots are kept as the `smoke-output` artifact for 14 days, also when a step fails.
2. On a push or manual run on the **default branch** only, `check` uploads `dist/` as the Pages artifact, and
   **`deploy`** publishes it with `actions/deploy-pages`. Then it fetches the live page and every file it
   references (JavaScript, CSS, favicon), and fails if any of them is missing.

If the tests, the build or the smoke test fail, nothing is deployed and the previous version stays live. Deploys
queue behind each other (concurrency group `pages`) instead of cancelling each other.

The deploy condition uses the repository's default-branch setting (`github.event.repository.default_branch`), not
a hard-coded branch name. In this repository the default branch is `claude/great-cori-vuu4sl`.

### Setting it up on a fork or a new copy

1. Push the repository to GitHub. Pages works on public repositories with a free account. Private repositories
   need a paid plan.
2. Turn on Pages with GitHub Actions as the source: **Settings → Pages → Build and deployment → Source: GitHub
   Actions**. Or use the GitHub CLI (replace `OWNER/REPO`):

   ```bash
   gh api -X POST repos/OWNER/REPO/pages -f build_type=workflow
   ```

   If Pages is already on with "Deploy from a branch", switch it instead:

   ```bash
   gh api -X PUT repos/OWNER/REPO/pages -f build_type=workflow
   ```

3. Push to the default branch, or run the workflow by hand. When the `deploy` job finishes, the game is at
   `https://OWNER.github.io/REPO/`. The job's summary links to it. If a run's `deploy` job already failed because
   Pages was off, open that run in the Actions tab and choose **Re-run failed jobs**. This works within a day,
   while the uploaded site is kept (`retention-days: 1`); after that, run the workflow again.

### Custom domain

Set it in **Settings → Pages → Custom domain** and follow GitHub's DNS instructions there (a `CNAME` record to
`OWNER.github.io` for a subdomain). A workflow deployment needs no `CNAME` file in the repository, and the relative
base means no rebuild.

Saves are stored per origin (`localStorage`). Players who move from the `github.io` address to a custom domain
start with no saves there. They can carry a career across with Export and Import on the Load screen.

### Updates and rollbacks

- Every push to the default branch that passes the checks replaces the live version.
- To roll back, revert the bad commit and push. Re-running an older workflow run also works, because it rebuilds
  and redeploys that commit.
- Vite names the JavaScript and CSS files by content hash, so a deploy never mixes old and new assets. Only
  `index.html` keeps its name. A browser or CDN that cached it shows the previous version until it revalidates.
- Saves survive updates: the keys stay the same, and old save versions are migrated on load (GDD A.5).

## Other static hosts

These settings come from each host's documentation. **They have not been tried with this project.** GitHub Pages is
the only host it has been deployed to.

| Host | Build command | Output directory | Node version |
|---|---|---|---|
| Netlify | `npm run build` | `dist` | read from `.nvmrc`, or set `NODE_VERSION=22` |
| Cloudflare Pages | `npm run build` | `dist` | read from `.nvmrc`, or set `NODE_VERSION=22` |
| Vercel (framework preset: Vite) | `npm run build` | `dist` | 22.x or later in the project settings; Vercel also reads `engines` in `package.json` |

Any other web server works too: copy the **contents** of `dist/` into a folder it publishes. Serve `.js` files as
`text/javascript`, because browsers refuse module scripts with a wrong MIME type. Nothing else is required; HTTPS
is recommended.

To check a build before uploading it, run `npm run preview` (serves `dist/` at <http://localhost:4173>) or
`npm run smoke` (plays it in headless Chromium under `/crimegame/`).

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| The `deploy` job fails with `Failed to create deployment (status: 404)` … `Ensure GitHub Pages has been enabled` | Pages is off, or its source is not GitHub Actions. See step 2 above, then re-run the failed job. |
| The `deploy` job says the branch is not allowed to deploy to `github-pages` because of environment protection rules | Only listed branches may deploy. Add the branch under **Settings → Environments → github-pages → Deployment branches and tags**. This happens after changing the default branch. |
| The site 404s right after Pages is turned on | The first deploy has not finished yet. Check the Actions tab. |
| The page is blank and its `.js` or `.css` requests fail | The upload is incomplete, or the host rewrites asset requests to `index.html`. The asset paths are relative to `index.html`, so upload the whole `dist/` folder as it is. |
| `npm ci` warns about the engine, or Vitest refuses to start | The Node version is too old or an odd-numbered release. Use 22.12 or newer: 22, 24 or 26 (`nvm use` reads `.nvmrc`). |
| `npm run smoke` says Playwright is not installed, or Chromium's executable does not exist | Run `npm ci`, then `npx playwright install chromium`. On a bare Linux machine add `--with-deps`, as CI does, to install the system libraries. |
| The smoke step fails in CI | Download the `smoke-output` artifact from the run. It has a screenshot of the failing step, and the log lists each step's result. |
