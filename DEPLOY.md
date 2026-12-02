# Deploying ScamShield

One Docker image serves the website and the API. Pick **one** of the two ways below.

| | Your own server (VPS) | Render (managed) |
|---|---|---|
| Good for | Full control, lowest cost | No server to look after |
| Cost (approx.) | ₹400–800/month (1 vCPU, 1–2 GB RAM) | Starter web + basic database, paid monthly |
| HTTPS | Automatic (Caddy + Let's Encrypt) | Automatic |
| Backups | Daily, built in (see below) | Render's database backups (check your plan) |

## What you need first

1. **A domain name** (e.g. `scamshield.in`), and access to its DNS settings.
2. **An email provider with SMTP**, for password reset emails. Any of these work:
   - [Brevo](https://www.brevo.com): free tier of 300 emails a day. Host `smtp-relay.brevo.com`, port `587`.
   - [Resend](https://resend.com): host `smtp.resend.com`, port `465`, `SMTP_SECURITY=ssl`, username `resend`.
   - Zoho Mail, Amazon SES, or Gmail with an app password (fine for testing only).

   Add your domain in the provider and create the DNS records it shows (SPF and DKIM). Without them, reset emails land in spam.
3. **A contact email for data questions**, e.g. `privacy@yourdomain`. It appears on the Privacy page, as India's DPDP Act asks.
4. **Read the Privacy and Terms pages** (`frontend/src/pages/PrivacyPage.tsx`, `TermsPage.tsx`). They describe what the code does,
   but they are not legal advice: have them reviewed before launch.

## Option A: your own server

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

Create the first admin account (once):

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production exec \
  -e ADMIN_EMAIL=you@yourdomain -e ADMIN_PASSWORD='<12+ characters>' app python -m scripts.seed
```

Open the firewall for ports 80 and 443 only. The database is never exposed.

## Option B: Render

In Render choose **New → Blueprint** and pick this repository. `render.yaml` creates the database and the web service.
Then, in the service's **Environment** tab, fill in `PUBLIC_URL`, `CONTACT_EMAIL`, and the `SMTP_*` / `MAIL_FROM` values.
Add your domain under **Settings → Custom Domains**, and create the first admin from the **Shell** tab with the seed command above.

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
