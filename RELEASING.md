# Publishing an update of FieldPlan

Updates are built and published **automatically by GitHub** (repository `Fearless96/fieldplan`).
You don't need a token or a build computer. All installed FieldPlan apps (main computer and workstations) then show
**"FieldPlan x.y.z is available — Install now / Later / Skip"** within 12 hours (or right away when FieldPlan is started), and each user chooses when to install.
On the main computer, a backup is made automatically before installing. Phones and browsers get the new version from the main computer automatically.

## Publishing a new version

1. Make your changes and write a short note at the top of `CHANGELOG.md` (users see it in the update message).
2. Raise the version number in `package.json` (for example `npm version patch --no-git-tag-version`) and push to `main`:
   ```
   git commit -am "Release 1.3.1"
   ```
   ```
   git push
   ```
3. That's all. On every push to `main`, GitHub checks whether that version has been released yet. If not, it builds the Windows installer (about 10 minutes) and publishes it under **Releases**. Every FieldPlan app then offers the update.
   Pushes that don't change the version number don't publish anything.

The newest installer for new computers is always at https://github.com/Fearless96/fieldplan/releases/latest

## Good to know

- **Re-run a failed build:** go to **Actions → Build & publish FieldPlan → Run workflow**.
- **Build an installer locally without publishing:** `npm install`, then `npm run build:win`. The result is in `release/`.
- **Code signing (optional, recommended):** without a code-signing certificate, Windows SmartScreen shows "Windows protected your PC" on the first install (click *More info → Run anyway*). With a certificate, add it as repository secrets `CSC_LINK` / `CSC_KEY_PASSWORD` and pass them to the build step in `.github/workflows/release.yml`.
- **Database changes** in new versions are applied automatically when the main computer starts. A backup is always made before an update.
- **Older installations (1.1.0 test version):** that version doesn't know this repository yet. Install 1.2.0 over it once, from the Releases page. From then on, updates arrive by themselves.
