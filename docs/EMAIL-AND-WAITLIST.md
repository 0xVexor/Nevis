# E-mail, password reset and the waitlist

This guide explains the e-mail features of the Nevis server and the web app. It tells you why each part exists, how it works, and how to operate it. Read it from the top the first time. Later, use the section headings.

## 1. What changed, in short

- The server can send e-mail through SMTP. You set SMTP in environment variables. No value is in the code.
- An account can have an e-mail address. The owner confirms the address with a link.
- A confirmed address can sign in in place of the user name.
- A confirmed address can get a password reset link.
- A new registration mode, `waitlist`, puts sign-up behind a waitlist. In this mode, an invite code from `INVITE_CODES` also works: a person with a code signs up at once, a person without a code joins the waitlist.
- An admin accepts people with a command: `nevis-server waitlist accept EMAIL`.
- The recovery key still works. E-mail is an extra path, not a replacement.

## 2. Why the design is like this

### 2.1 E-mail is optional

Nevis is self-hosted. Some servers have no SMTP account. Thus the server must work without e-mail.

- Without `SMTP_HOST`, the server uses a "log sender". It writes "mail not sent" to the log.
- In development mode (`DEV_MODE=1`), the log sender writes the full text. You can copy the link from the log.
- In production, the log sender does not write the text. The text holds one-time links, and logs are not a safe place for them.

### 2.2 Only the hash of a token is in the database

Each link holds a random token of 256 bits. The database keeps only the SHA-256 of the token.

Why: a copy of the database (for example, a backup) must not let a person sign up or reset a password.

### 2.3 Tokens travel in the URL fragment

A link looks like `https://nevis.example.com/#reset=TOKEN`. The part after `#` is the "fragment".

Why: a browser never sends the fragment to the server. Thus the token is not in the Caddy access log or in a proxy log. The web app reads the fragment, then removes it from the address bar at once.

### 2.4 `PUBLIC_URL` builds the links, not the `Host` header

An attacker can send a request with a false `Host` header. If the server built the reset link from that header, the e-mail could point to the attacker's site. The token would go to the attacker. This attack is "password reset poisoning".

Thus the server uses `PUBLIC_URL` only. The server does not start without `PUBLIC_URL` when `SMTP_HOST` is set or when `REGISTRATION=waitlist`.

### 2.5 Answers do not tell which addresses exist

- `POST /v1/waitlist` gives the same answer for a new address and a known address.
- `POST /v1/auth/password/forgot` gives the same answer for a known address and an unknown address.
- The e-mail is sent in the background. Thus the response time is also the same.

Why: an attacker must not use these forms to find out who has an account.

### 2.6 Only a confirmed address counts

- Two accounts can type the same address. Only one account can confirm it.
- Sign-in by e-mail and password reset use confirmed addresses only.

Why: if an unconfirmed address counted, a person could type your address first and block you.

### 2.7 Joining the waitlist sends no e-mail

Why: if the form sent e-mail, a robot could use it to send e-mail to strangers. The first e-mail goes out only when an admin accepts the address. The invitation link also proves that the person owns the address. Thus a waitlist account starts with a confirmed address.

### 2.8 HTML and plain text in each e-mail

Each e-mail has two parts (`multipart/alternative`): plain text and HTML. A mail app shows the HTML part, and an old or text-only app shows the text part. The HTML has the Persian part first, right to left (`dir="rtl"`), and then the English part, left to right. It uses tables and inline styles only, because Gmail and Outlook remove `<style>` blocks. The texts are in `server/internal/api/emails.go`.

### 2.9 Robots

The waitlist form and the "forgot password" form use the same proof of work as sign-up. Each form also has a limit per IP address. The "forgot password" form also has a silent limit of 3 links per address per hour.

## 3. How the parts fit together

```mermaid
sequenceDiagram
  participant U as Person
  participant W as Web app
  participant S as nevis-server
  participant A as Admin
  participant M as SMTP server
  U->>W: types e-mail on "Join the waitlist"
  W->>S: POST /v1/waitlist {email, proof of work}
  S-->>W: 202 (same answer always)
  A->>S: nevis-server waitlist accept EMAIL
  S->>M: invitation with /#invite=TOKEN (7 days)
  M-->>U: e-mail
  U->>W: opens the link
  W->>S: POST /v1/auth/signup {username, password, invite: TOKEN}
  S-->>W: session + recovery key; address is confirmed
```

### 3.1 Server files

| File | What it does |
|---|---|
| `server/internal/mail/mail.go` | Reads the `SMTP_*` settings. Builds the message (UTF-8, quoted-printable). Sends it through SMTP. Has the log sender. |
| `server/internal/store/email.go` | Waitlist rows and one-time e-mail tokens in SQLite. |
| `server/internal/store/store.go` | New tables `waitlist` and `email_token`. New columns `account.email` and `account.email_verified_at`. |
| `server/internal/api/email.go` | The HTTP routes for the waitlist, the address check and the password reset. `AcceptWaitlist` for the CLI. |
| `server/internal/api/auth.go` | Sign-up reads the waitlist invitation. Sign-in accepts a confirmed address. |
| `server/cmd/nevis-server/main.go` | Reads the settings. Has the `waitlist` command. |

### 3.2 New HTTP routes

| Route | Who | What it does |
|---|---|---|
| `POST /v1/waitlist` | anyone | `{email, challenge, counter}`. Adds a pending address. Works only when `REGISTRATION=waitlist`. |
| `POST /v1/auth/email/verify` | anyone with the link | `{token}`. Confirms the address. |
| `POST /v1/auth/password/forgot` | anyone | `{email, challenge, counter}`. Sends a reset link (30 minutes) to a confirmed address. |
| `POST /v1/auth/password/reset` | anyone with the link | `{token, newPassword}`. Sets the password. Signs out all devices. Gives no session. |
| `PUT /v1/me/email` | signed in | `{email}`. Sets a new address and sends a confirmation link (48 hours). `""` removes the address. |

`GET /v1/health` now also has `"email": true|false`. The web app uses it to show "Forgot your password?" by e-mail.

New error codes (also in `packages/protocol/vectors/errors.json`): `bad_email`, `bad_token`, `email_taken`, `waitlist_only`.

### 3.3 Database changes

The server changes the database by itself at start. You do not run a migration.

- `account.email` and `account.email_verified_at` are new columns. Old accounts have no address.
- The index `account_email` makes a confirmed address unique.
- `waitlist` has one row per address: `pending`, `accepted`, `rejected` or `joined`.
- `email_token` has the hashes of confirmation and reset links.

Before you upgrade production, take a backup (`nevis-server backup`). This is the normal rule for every upgrade.

### 3.4 Web app files

| File | What it does |
|---|---|
| `apps/web/src/auth.ts` | New calls: `serverInfo`, `joinWaitlist`, `forgotPassword`, `resetPassword`, `verifyEmail`, `setEmail`, `takeEmailLink`. |
| `apps/web/src/main.tsx` | The sign-in form has the waitlist, invitation and "forgot password" modes. `EmailLinkScreen` handles `/#verify=` and `/#reset=`. |
| `apps/web/src/settings/AccountEmail.tsx` | Settings > Data & backup: set or change the account address. |
| `apps/web/src/i18n/faNew.ts` | Persian text for the new strings. |

The desktop app signs up through Rust. It sends the invitation in the `invite` field, so a waitlist invitation also works there. The desktop app does not send an optional address at sign-up yet. A desktop user can add the address later in Settings.

## 4. Settings (environment variables)

Put these in `/etc/nevis/env` (systemd) or `.env` (Docker). See `deploy/env.example`.

| Variable | Example | Meaning |
|---|---|---|
| `ADMIN_USERS` | `mostafa,ali` | User names that see Settings > Invites (invite codes and the waitlist). Empty = no admin page. |
| `REGISTRATION` | `waitlist` | `open`, `invite`, `waitlist` or `closed`. Any other value stops the server at start. With `waitlist`, `INVITE_CODES` is optional: each code lets one person skip the waitlist. |
| `PUBLIC_URL` | `https://nevis.example.com` | The address of the web app. Links in e-mails use it. |
| `SMTP_HOST` | `smtp.example.com` | The SMTP server. Empty = no e-mail. |
| `SMTP_SECURITY` | `starttls` | `starttls` (port 587, default), `tls` (port 465) or `none`. |
| `SMTP_PORT` | `587` | Only if the port is not the default for `SMTP_SECURITY`. |
| `SMTP_USERNAME` | `no-reply@nevis.example.com` | Empty = no login. |
| `SMTP_PASSWORD` | (secret) | Keep the env file at `chmod 600`. |
| `SMTP_FROM` | `Nevis <no-reply@nevis.example.com>` | Required with `SMTP_HOST`. |

Safety rules in the code:

- With `starttls`, the server stops the send if the SMTP server does not offer STARTTLS. It never sends the password in clear text.
- `none` with a password is allowed only for `localhost`.
- TLS 1.2 or newer only.

## 5. How to operate the waitlist

### 5.1 Turn the waitlist on

1. Make a backup: `nevis-server backup`.
2. In the env file, set `REGISTRATION=waitlist` and `PUBLIC_URL=https://...`.
3. Optional: set the `SMTP_*` values.
4. Restart the server.
5. Do a check: `curl -s https://YOUR-HOST/v1/health`. The answer must have `"registration":"waitlist"`.

Note: `deploy/upgrade-production.sh` with an `INVITE_FILE` argument expects `REGISTRATION=invite`. Do not give it an `INVITE_FILE` on a waitlist server.

### 5.2 The admin page (Settings > Invites)

1. In the env file, set `ADMIN_USERS` to the admin user names, comma separated. Example: `ADMIN_USERS=mostafa,ali`.
2. Restart the server.
3. Sign in with an admin account. Open Settings. The "Invites" tab is visible only for admins. The waitlist is in the lower part of the tab.
4. Use the filter: Waiting, Invited, Joined, Rejected or All.
5. Click **Accept** to send the invitation. Click **Reject** to reject an address. For an invited address, **Send a new link** makes a new link and stops the old one.
6. Without SMTP (or when the e-mail fails), the page shows the link. Click **Copy** and send the link yourself.

Why the admin list is in the env file and not in the database: a person cannot make themselves an admin through a bug in sign-up or with a changed database copy. Only a person with access to the server can change the list.

The routes behind the page are `GET /v1/admin/waitlist?status=...`, `POST /v1/admin/waitlist/accept {email}` and `POST /v1/admin/waitlist/reject {email}`. A non-admin gets `403 forbidden`. `GET /v1/me` has `"admin": true|false`.

### 5.2a Invite codes (Settings > Invites)

An admin can make invite codes in Settings. A code works in `REGISTRATION=invite` and in `REGISTRATION=waitlist`. A person with a code signs up at once, without the waitlist. The codes in `INVITE_CODES` continue to work.

1. Open Settings > Invites.
2. Optional: type a note, for example the name of the person who gets the code. Only admins see the note.
3. Select how many accounts the code can make: 1, 5, 25 or no limit.
4. Select how long the code works: 7 days, 30 days or no end date.
5. Click **Make a code**.
6. Copy the code or the sign-up link and send it. The link opens the sign-up form with the code in it.
7. The full code shows only once. The list shows only the first 4 characters, the note, the uses and the user names that signed up with the code.
8. Click **Stop the code** to stop a code. The accounts that were made with it stay.

How it works:

- The database keeps only a hash of each code (table `invite_code`). A copy of the database cannot be used to sign up.
- A code is 12 characters (`XXXX-XXXX-XXXX`) without 0, O, 1 or I. Letter case, spaces and dashes do not matter when a person types it.
- Each sign-up takes one use in the same transaction that makes the account. A code with 5 uses never makes 6 accounts.
- Table `invite_use` records which account used which code.
- With `REGISTRATION=invite`, the server now starts without `INVITE_CODES` when `ADMIN_USERS` is set.
- Routes (admins only): `GET /v1/admin/invites`, `POST /v1/admin/invites` (`note`, `maxUses` 0 to 1000, 0 = no limit, `expiresInDays` 0 to 365, 0 = no end date), `POST /v1/admin/invites/revoke` (`id`).

### 5.3 See who waits (command line)

```bash
# Docker: the binary is /nevis-server in the image; use your container name in place of "nevis" (docker ps)
docker exec nevis /nevis-server waitlist            # pending addresses
docker exec nevis /nevis-server waitlist all        # every address and its status
```

The command opens the database like `backup`. It starts no server and no background job. Thus it is safe next to the running server.

### 5.4 Accept or reject (command line)

```bash
docker exec nevis /nevis-server waitlist accept ali@example.com sara@example.com
docker exec nevis /nevis-server waitlist reject spam@example.com
```

- With SMTP: the person gets the invitation e-mail. The command prints `accepted, invitation e-mailed`.
- Without SMTP: the command prints the link. Send the link to the person yourself (for example, in a chat).
- If the e-mail fails, the command prints the link and the error. The exit code is 1.
- `accept` again on an accepted address makes a new link. The old link stops working.
- The link works once and for 7 days.

The command needs `PUBLIC_URL` and the `SMTP_*` values in its environment. `docker exec` gives it the container environment, so this is automatic in Docker.

## 6. How to test on your computer

### 6.1 Without SMTP

```bash
cd server
DEV_MODE=1 REGISTRATION=waitlist POW_BITS=8 PORT=8787 DATA_DIR=./data go run ./cmd/nevis-server
# second terminal
cd apps/web && corepack pnpm dev
```

1. Open the app. Click "I have no account". Type an address. Click "Join the waitlist".
2. Run `cd server && DATA_DIR=./data PUBLIC_URL=http://localhost:5173 go run ./cmd/nevis-server waitlist accept you@example.com`.
3. Open the printed link. Choose a user name and a password.

### 6.2 With a local SMTP test server

Use a local mail catcher, for example Mailpit (`docker run -p 1025:1025 -p 8025:8025 axllent/mailpit`). Then:

```bash
SMTP_HOST=127.0.0.1 SMTP_PORT=1025 SMTP_SECURITY=none SMTP_FROM=no-reply@nevis.test PUBLIC_URL=http://localhost:5173 ...
```

Open `http://localhost:8025` to read the e-mails.

### 6.3 Automated tests

```bash
cd server && go test ./internal/mail ./internal/api -run 'Waitlist|Email|Reset|Normalize|Catalog' -race
```

`server/internal/api/email_test.go` uses a fake sender. It reads the token from the e-mail text, like a person.

## 7. What is not done yet

- No e-mail on "you joined the waitlist" (see 2.7).
- The iOS app signs in with a user name or a confirmed address. It has no waitlist screen. A person joins from the web.

## 8. Dependency updates in the same change

| Part | From | To | Note |
|---|---|---|---|
| Go | 1.26.0 | 1.26.12 | Patch releases with security fixes. Go 1.27 is out; a move to 1.27 is a separate step. |
| Go modules | | latest | `modernc.org/sqlite` 1.64.0, `golang.org/x/crypto` 0.61.0 and others. |
| JS packages | | latest patch and minor | TipTap 3.35.2, Vite 8.4.2, Vitest 5.1.2, Playwright 1.66.0, Mermaid 12.4.1 and others. |

Not updated on purpose:

| Package | Latest | Why not now |
|---|---|---|
| `typescript` | 7.0 | A major version (the new native compiler). It needs its own test pass. |
| `motion` | 15.0 | A major version. The animation API can change. |
| `@types/node` | 26 | The runtime is Node 24. The types stay on 24 (updated to 24.19.5). |
| `@tauri-apps/api`, `@tauri-apps/cli` | 2.13.0 | They must move with the Rust `tauri` crate. Build and test the desktop app on a Mac in the same step. |
| `pnpm` | 12.29.0 | The `packageManager` field changes the tool for CI and every developer. Do it in a separate small PR. |
