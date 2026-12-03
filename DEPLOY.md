# Deploying ScamShield

One Docker image serves the website and the API, so there's a single thing to host plus a PostgreSQL database.

| | **Test: Render free** | Production: your own server | Production: Render paid |
|---|---|---|---|
| Good for | Trying it online, sharing with testers | Full control, lowest monthly cost | No server to look after |
| Cost | ₹0 | ₹400–800/month (1 vCPU, 1–2 GB RAM) | Render web + database plans, monthly |
| Needs a domain? | No (you get `https://<name>.onrender.com`) | Yes | Optional |
| Limits | Sleeps after 15 min idle (~1 min to wake); **database deleted after 30 days** | None | None |
| Backups | None | Daily, built in | Render's database backups (check your plan) |

## Test hosting on Render (free, about 15 minutes)

You'll need a GitHub account with this repository pushed (it is), and a free [Render](https://render.com) account.
Signing up and connecting GitHub happen in your browser; nothing here needs a credit card.

1. In Render, click **New → Blueprint**, connect GitHub, and pick the `scamshield-api` repository.
   Render reads `render.yaml` and shows two things to create: the **scamshield** web service and the **scamshield-db** database, both free.
2. Render asks for the values marked `sync: false`. All of them can be left empty for a first test; these help:
   - `ADMIN_EMAIL` / `ADMIN_PASSWORD` (12+ characters): creates the first admin account on startup, so you can
     confirm reports through the API. There's no shell on the free plan, so this replaces the seed command.
   - `CONTACT_EMAIL`: shown on the Privacy page, and on Forgot password while email isn't set up.
   - `URLHAUS_AUTH_KEY`: optional free key from [auth.abuse.ch](https://auth.abuse.ch/) for the second scam-link feed.
3. Click **Apply**. The first build takes 5–10 minutes (it builds the website and trains the model). When the
   service shows **Live**, open `https://scamshield-XXXX.onrender.com` (the address is at the top of the service page).
4. Check it: `/health` returns `{"status":"ok"}`; create an account; sign in; check a message. Within a few minutes the
   app also loads live phishing links from OpenPhish by itself (`FEEDS_REFRESH_HOURS=6`).
5. **Password-reset email (optional for testing).** Render's free plan blocks the usual email ports (25, 465, 587), so use
   port **2525**. With [Brevo](https://www.brevo.com) (free, 300 emails/day): create an account, add and verify your
   sender email, open **SMTP & API → SMTP**, then in Render's **Environment** tab set `SMTP_HOST=smtp-relay.brevo.com`,
   `SMTP_USERNAME` (your Brevo SMTP login), `SMTP_PASSWORD` (the SMTP key) and `MAIL_FROM` (the verified sender),
   and save. Render redeploys. Until then, Forgot password tells people to write to `CONTACT_EMAIL`.

**Good to know on the free plan**
- The first visit after 15 quiet minutes takes about a minute while the site wakes up. That's normal.
- **The free database is deleted 30 days after it was created** (Render gives a 14-day grace period to upgrade).
  For anything longer, upgrade the database plan in Render, or move to production below.
- Every push to `main` redeploys automatically.
- Sign-in survives restarts and sleeping: people stay signed in until they press Sign out (see "Sessions" below).

**Keeping the free site awake (recommended, 5 minutes).** A sleeping site makes a first-time visitor wait about a
minute, and many will think it's broken. A free uptime monitor stops it sleeping, and tells you if the site goes down:
1. Create a free account at [uptimerobot.com](https://uptimerobot.com) (or any uptime service).
2. **Add New Monitor** → type **HTTP(s)** → URL `https://<your-site>.onrender.com/health` → interval **5 minutes** → save.
3. Optional: add your email for "down" alerts.

Render's free plan includes 750 hours a month, enough for one service to stay up all month (keep other free web
services in the same workspace asleep, or they share those hours). The site also shows "Waking up the server…" if a
request is ever slow, so people know to wait.

**Turning the test into production on Render:** in `render.yaml`, change the web service's `plan: free` to a paid plan
(e.g. `starter`) and the database's to e.g. `basic-256mb`, set up email and your domain (**Settings → Custom Domains**),
and push. With a paid web service you get a Shell for the commands in this guide.

## Production: what you need first

1. **A domain name** (e.g. `scamshield.in`), and access to its DNS settings.
2. **An email provider with SMTP**, for password reset emails. Any of these work:
   - [Brevo](https://www.brevo.com): free tier of 300 emails a day. Host `smtp-relay.brevo.com`, port `587` (or `2525` on Render free).
   - [Resend](https://resend.com): host `smtp.resend.com`, port `465`, `SMTP_SECURITY=ssl`, username `resend`.
   - Zoho Mail, Amazon SES, or Gmail with an app password (fine for testing only).

   Add your domain in the provider and create the DNS records it shows (SPF and DKIM). Without them, reset emails land in spam.
3. **A contact email for data questions**, e.g. `privacy@yourdomain`. It appears on the Privacy page, as India's DPDP Act asks.
4. **Read the Privacy and Terms pages** (`frontend/src/pages/PrivacyPage.tsx`, `TermsPage.tsx`). They describe what the code does,
   but they are not legal advice: have them reviewed before launch.

## Production: your own server

On a fresh Ubuntu server with Docker installed:

```bash
git clone https://github.com/<you>/scamshield-api.git && cd scamshield-api
cp .env.production.example .env.production
nano .env.production          # fill in every value; generate secrets as the comments show
```

Point your domain's DNS **A record** (and `www`) at the server's IP, then start everything:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

The app runs the database migrations on start. Caddy gets the HTTPS certificate within a minute.

The first admin account is created on startup from `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `.env.production` (only if
it doesn't exist yet; an existing password is never changed). Or create it by hand once:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production exec \
  -e ADMIN_EMAIL=you@yourdomain -e ADMIN_PASSWORD='<12+ characters>' app python -m scripts.seed
```

Open the firewall for ports 80 and 443 only. The database is never exposed.

## Link checks

Every link someone checks, typed in or found in a message, is examined for warning signs, so brand-new fake sites
are caught before anyone reports them (`app/services/link_risk.py`, `app/services/link_intel.py`):

- **Always on, offline:** bank/brand names on a site that isn't theirs, look-alike spellings (`paytrn.com`), disguised
  letters, bare IP addresses, "@" tricks, cheap endings (`.top`, `.xyz`), free website builders, login/KYC wording.
- **Online, free, no key:** how old the website is (public RDAP registry via rdap.org) and where a known short link
  (`bit.ly`…) really leads. The server never opens the checked links themselves. Turn off with `LINK_CHECKS_NETWORK=false`.
- **Optional: Google Safe Browsing**, with a key (steps below).

Measured before release: 0 false alarms on 89 everyday Indian and global sites; every typical fake-bank pattern in
`tests/test_link_risk.py` flagged. Most global phishing sits on free hosting with random names, which only the feeds
and Google catch, so keep those on too.

### Turning on Google Safe Browsing (about 10 minutes, free for non-commercial use)

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and sign in with a Google account.
2. Create a project (top bar → project picker → **New project**, e.g. `scamshield`). No billing account is needed.
3. Open **APIs & Services → Library**, search **Safe Browsing API**, and click **Enable**.
4. Open **APIs & Services → Credentials → Create credentials → API key**. Copy the key.
5. Click the new key → **API restrictions → Restrict key → Safe Browsing API** → **Save**, so the key can't be used
   for anything else if it leaks.
6. Add it to the app: on Render, the web service's **Environment** tab → `GOOGLE_SAFE_BROWSING_KEY` → **Save** (Render
   redeploys); on your own server, put it in `.env.production` and run `docker compose … up -d`.
7. Check it: Render's log shows `Google Safe Browsing: working` a few seconds after startup (or `NOT working: …` with
   Google's reason). On the site, look up the link `testsafebrowsing.appspot.com/apiv4/ANY_PLATFORM/MALWARE/URL/`
   (Google's official test page, harmless): it shows "Google Safe Browsing lists this site as dangerous" with
   "Advisory provided by Google".

Terms to respect: free use is **non-commercial only** (no ads, no paid plans); if ScamShield earns money, switch to
Google **Web Risk** (paid) or get a separate agreement. Warnings must credit Google and say protection isn't
perfect; the site already does both. Your daily quota is shown in the Cloud console.

## Sessions: staying signed in

People stay signed in until they press **Sign out**, even after closing the browser. How it works:
- Signing in returns a short-lived access token (`ACCESS_TOKEN_MINUTES`, default 60) and sets an **HttpOnly refresh
  cookie** (`ss_refresh`) that page scripts can't read. The website swaps it for a new access token on page load,
  a minute before the old one expires, when the tab comes back into view, and after any 401.
- Each refresh cookie works once and is replaced (rotation). If an old one is used again later, it was copied, so
  that sign-in is cancelled on every device. A device unused for `REFRESH_TOKEN_DAYS` (default 30) signs out.
- "Keep me signed in on this device" is ticked by default; unticked, the cookie ends when the browser closes.
- Sign out, "Sign out of all other devices", password change, password reset and account deletion revoke the cookies.
- The cookie is `Secure` in production (HTTPS only), `SameSite=Strict`, and only sent to `/v1/auth/*`.

## Check it works (about 10 minutes)

- [ ] `https://yourdomain/health` returns `{"status":"ok", ...}`
- [ ] Create an account, sign out, sign back in with your mobile number
- [ ] **Forgot password**: the email arrives (check spam), the link works once, and you're signed out on other devices
- [ ] Check a scam message: you get a warning; check a normal one: no warning
- [ ] Report a number; as admin, confirm it; check the number again: you get a scam alert
- [ ] Privacy page shows your contact email; `/docs` returns 404 (API docs are off in production)
- [ ] Your account → **Download my data** downloads a file

## Backups (Option A)

The `backup` service saves the database to `deploy/backups/` once a day and keeps `BACKUP_KEEP_DAYS` days (14 by default).
**A backup on the same server doesn't survive that server dying**, so copy the folder somewhere else every day, for example:

```bash
# on another computer, daily (cron): pull the newest backups
rsync -a user@your-server:scamshield-api/deploy/backups/ ~/scamshield-backups/
```

Check the backup log with `docker compose -f docker-compose.prod.yml logs backup`; every day should show `backup ok`.

**Restore** (try it once before you need it, e.g. on a test server):

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production stop app
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T db \
  pg_restore --clean --if-exists -U scamshield -d scamshield < deploy/backups/scamshield-YYYYMMDD-HHMM.dump
docker compose -f docker-compose.prod.yml --env-file .env.production start app
```

## Scam data from outside sources

A new site has no reports yet, so ScamShield also uses data from outside:

| Source | What | How it gets in | Terms |
|---|---|---|---|
| [URLhaus](https://urlhaus.abuse.ch) (abuse.ch) | Malware and phishing links (recent, still online) | `feeds` service, every 6 hours; **needs a free key** in `URLHAUS_AUTH_KEY` from [auth.abuse.ch](https://auth.abuse.ch/), skipped without one | Free under abuse.ch fair-use terms; commercial use may need their paid plan |
| [OpenPhish](https://openphish.com) community feed | Phishing links | `feeds` service, every 6 hours | Free community feed; check their terms for commercial use |
| Lists you trust (police / bank advisories) | Numbers, UPI IDs, links | `python -m scripts.import_list` | Only import lists you're allowed to reuse |

Feed entries stop counting 7 days after a feed drops them (phishing links die fast). Anything listed gives a
**Scam alert** that names the source, so people can see where a warning came from.

Run a feed refresh by hand, or import a trusted list:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production exec app python -m scripts.import_feeds
docker compose -f docker-compose.prod.yml --env-file .env.production exec app \
  python -m scripts.import_list /app/advisory.csv --source "Kerala Police advisory, Nov 2026" --reference https://...
```

(The CSV needs `type,value` columns, type = `phone`, `upi` or `url`; try `--dry-run` first. Copy the file in with
`docker compose cp advisory.csv app:/app/advisory.csv`.)

We deliberately **don't** scrape Truecaller, WhoCalled, Nomorobo and similar sites: their terms forbid it, and their
data is unverified crowd opinion. A public "scam" label on an innocent person's number does real harm.

### Teaching the checker from confirmed reports

When moderators confirm reports that include the message text, retrain:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production exec app python -m scripts.retrain
docker compose -f docker-compose.prod.yml --env-file .env.production restart app
```

It only learns from **confirmed** reports, drops anything that looks like the held-out test messages, and saves the
new model only if it is at least as accurate as the current one; otherwise nothing changes. The model is kept in
the `models` volume, and the "How accurate is it?" page shows its numbers. You can add a labelled dataset you're
allowed to use with `--extra-csv file.csv` (columns `text,label`, 1 = scam); the same accuracy check decides.

## Updating

```bash
git pull
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

Migrations run automatically. If an update changes the model or its training data, CI has already checked that its
accuracy didn't drop (`tests/test_model_quality.py`).

## Limits to know about

- **One app server.** Rate limits, sign-in lockouts and the results cache are kept in memory. To run several copies
  behind a load balancer, move them to Redis first.
- **Monitoring.** Nothing alerts you if the site goes down. A free uptime check on `/health` (e.g. UptimeRobot) is a
  good first step; an error tracker such as Sentry is the next.
- **Email verification at sign-up** isn't done yet: an account's email is trusted as typed. Password reset still
  only goes to that address.
