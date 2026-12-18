# Git flow

There are two permanent branches.

| Branch | Role |
|---|---|
| `dev` | Default branch. All work is merged here first. |
| `main` | Released code. It only takes changes from `dev`. |

## Everyday work

1. Start a branch from `dev`:
   ```sh
   git fetch origin
   git switch -c fix/short-name origin/dev
   ```
2. Push it and open a pull request into `dev`.
3. The CI job `check` must pass. Squash merge is fine.

## Release

1. Open a pull request from `dev` into `main`.
2. The jobs `check` and `release-policy` must pass. `release-policy` fails for any source branch except `dev`.
3. Merge it with a **merge commit**, not squash. A merge commit keeps `dev` and `main` in one history, so the next release has no conflicts.
4. Tag the release on `main`:
   ```sh
   git fetch origin
   git tag -a nx/v0.1.55 -m "Nevis 0.1.55" origin/main
   git push origin nx/v0.1.55
   ```
   The tag builds the desktop apps and a versioned server image.

The installer workflow creates a draft. After both installers finish, publish the stable release as GitHub’s latest release. Keep the tag and asset names in sync with `apps/desktop/src-tauri/src/updates.rs`. For example, `nx/v0.2.8` uses `Nevis_0.2.8_x64-setup.exe` and `Nevis_0.2.8_universal.dmg`.

Desktop builds with update notifications check GitHub’s public latest release on startup and every six hours while visible. Users can also check in Settings → About. Download opens the platform installer in the default browser. Installation is manual.

Each push to `main` builds the server image `latest`. Production does not update by itself; see [deploy.md](deploy.md) for the manual upgrade.

## Urgent fixes

`main` only takes `dev`, so there is no hotfix branch into `main`. Fix on `dev`, then release `dev` into `main`.

## Old app

The first desktop app is kept on `legacy/main` and `legacy/dev`. It is frozen.
