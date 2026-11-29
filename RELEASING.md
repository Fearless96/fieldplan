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


## Database changes must stay compatible with older versions (roll-back)

Administrators can go back to an earlier version (Updates → Version history & going back). The older program then
opens a database that a newer version already used. That only works because of these rules — keep them:

1. **Only add** tables and columns (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE … ADD COLUMN` with a default). Never drop,
   rename or change the meaning of an existing column or table, and never make an existing column stricter.
2. One-time data migrations are guarded by a flag in `settings` and must be harmless to run on data that an older
   version changed in the meantime.
3. New rows must not break old code: e.g. a new status value is only used in new tables, not in existing status columns.
4. If a table really has to be rebuilt (as `mail_accounts` in 1.7.0 to drop a UNIQUE rule), keep every column and only
   relax rules, so older versions can still read and write it.

The compatibility test runs older releases (from git) on a database made by the new version, then the new version
again, and checks that nothing broke and nothing was lost.
