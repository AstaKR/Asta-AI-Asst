# Deploy to AWS (EC2)

One Linux server running the whole app with Docker: web + HTTPS (Caddy), API, Postgres, Redis, jobs and the translation worker. Call audio goes through LiveKit Cloud and all AI runs by API key, so no GPU is needed.

This guide was written from a real first deployment (Dec 2026). It also works on AWS Lightsail with the same sizes.

## 0. What you need first

| Item | Where | Needed for |
|---|---|---|
| AWS account | aws.amazon.com | the server |
| A domain you control | any registrar | HTTPS (the tablet microphone needs it) |
| LiveKit Cloud project | cloud.livekit.io | call audio: URL, API key, secret |
| Sarvam API key | dashboard.sarvam.ai | translation, speech |
| Anthropic API key (optional) | console.anthropic.com | meeting notes, assistant |
| An SMTP account | any email provider | email codes, password reset |
| GitHub deploy key | created in step 3 | the repository is private |

## 1. Launch the server

EC2 → **Launch instance**:

- Image: **Ubuntu Server 24.04 LTS**, x86.
- Type: **t3.medium** (2 vCPU, 4 GB). Smaller sizes (0.5 to 2 GB) hang or run out of memory.
- **Storage: 30 GiB gp3.** The default 8 GiB runs out of space during the Docker build (`No space left on device`).
- Security group inbound: SSH 22 from your IP, **HTTP 80 and HTTPS 443 from anywhere**.
- Then **Elastic IPs → Allocate → Associate** with the instance, so the address survives restarts. Release it if you ever delete the server (it is billed while unattached).

Connect with EC2 → Instances → Connect → **EC2 Instance Connect**.

If the disk is already too small: EC2 → Volumes → Modify volume → 30 GiB, then on the server `sudo growpart /dev/nvme0n1 1 && sudo resize2fs /dev/nvme0n1p1`.

## 2. DNS

At the registrar, `astatalk.live` (your domain) needs **exactly one** `A` record for `@` pointing at the Elastic IP, and no `AAAA` record.

**Remove any "Parked" record** (GoDaddy adds one by default, which adds two extra addresses). With extra addresses, Let's Encrypt sometimes lands on the parking page and the HTTPS certificate never issues. Check from the server:

```bash
curl -s ifconfig.me; echo
getent ahosts YOUR.DOMAIN | awk '{print $1}' | sort -u     # must print only the server's address
```

## 3. Install Docker, swap and the code

```bash
sudo apt update && sudo apt upgrade -y
sudo timedatectl set-timezone Asia/Kolkata
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER && newgrp docker
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

Deploy key (read-only) so the server can clone the private repository:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/asta_deploy -N ""
cat ~/.ssh/asta_deploy.pub    # GitHub repo → Settings → Deploy keys → Add key (leave "write" off)
GIT_SSH_COMMAND="ssh -i ~/.ssh/asta_deploy -o StrictHostKeyChecking=accept-new" git clone git@github.com:AstaKR/Asta-AI-Asst.git ai-call-translator
cd ai-call-translator
```

## 4. Create `.env`

```bash
bash deploy/make-env.sh YOUR.DOMAIN      # writes .env with fresh random secrets and your domain
nano .env                                # fill every __FILL__
```

Fill `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (all three from the **same** LiveKit project), `SARVAM_API_KEY`, the `EMAIL_*` values; `ANTHROPIC_API_KEY` is optional. Leave `RAZORPAY_*` empty: an administrator adds those keys on the website ([PAYMENTS.md](PAYMENTS.md)).

```bash
grep -c "__FILL__" .env     # must print 0
```

Set the keys with a hidden prompt rather than pasting into nano, which can cut long values:

```bash
read -p "API key: " K; read -s -p "API secret: " S; echo
sed -i "s|^LIVEKIT_API_KEY=.*|LIVEKIT_API_KEY=$K|; s|^LIVEKIT_API_SECRET=.*|LIVEKIT_API_SECRET=$S|" .env; unset K S
```

A LiveKit secret is about 43 to 44 characters. Keep `.env` out of git and out of chat.

## 5. Start it

Docker only finds `.env` next to the compose file, so always pass `--env-file`. A shortcut for this terminal session:

```bash
alias dcomp='docker compose -f deploy/docker-compose.yml --env-file .env'
dcomp up -d --build
dcomp ps
curl -s https://YOUR.DOMAIN/api/health/
dcomp logs --tail 5 worker | cut -c1-200      # look for "registered worker"
```

The first build takes 5 to 15 minutes. The alias is lost when the terminal closes; type it again after reconnecting.

## 6. Create the admin

Django's command is slow to start on a small server, so type nothing while it runs. Ask for the values first:

```bash
read -p "Admin username: " U
read -p "Admin email: " E
read -s -p "Admin password (hidden): " P; echo
dcomp exec -e DJANGO_SUPERUSER_USERNAME="$U" -e DJANGO_SUPERUSER_EMAIL="$E" -e DJANGO_SUPERUSER_PASSWORD="$P" backend python manage.py createsuperuser --noinput
unset P
```

Then sign in, open **Admin → API keys** and confirm Sarvam is ready. To pair the first tablet follow [COUNTER_PILOT_GUIDE.md](COUNTER_PILOT_GUIDE.md).

## 7. Updating later

```bash
cd ~/ai-call-translator
GIT_SSH_COMMAND="ssh -i ~/.ssh/asta_deploy" git pull
dcomp up -d --build
```

Check that `git pull` really brought the new commit (`git log -1 --oneline`) before building. The server follows `main`, so
work on another branch reaches it only after a merge. Read [PHONE_VERIFICATION.md](PHONE_VERIFICATION.md) before the first
update that contains SMS verification: old numbers stop receiving calls until their owners verify them.

After editing `.env`, use `dcomp up -d --force-recreate worker backend`. A plain `up -d` does not restart a service whose compose file did not change.

## 8. Backups and safety

- Take an EBS snapshot (EC2 → Volumes → Create snapshot) before each update, or schedule them with Data Lifecycle Manager.
- Use [paired backups and isolated recovery](../deploy/RECOVERY.md) for PostgreSQL and media. Run `bash deploy/backup.sh` from the project root during a maintenance window. Keep a separate encrypted off-host copy and test restoration to a new database.
- Uptime: add `*/5 * * * * cd ~/ai-call-translator && bash deploy/uptime-check.sh https://astatalk.live >> ~/uptime.log 2>&1` to the same crontab. It restarts the stack when the health URL stops answering. For an alert by email or phone, also add a free monitor on uptimerobot.com for `https://astatalk.live/api/health/`.
- Stop all AI spending at once: set `TRANSLATION_ENABLED=false` in `.env`, then `dcomp up -d --force-recreate worker backend`.
- To stop billing, terminate the instance, release the Elastic IP and delete snapshots you no longer need.

## 9. If something fails

| Symptom | Cause and fix |
|---|---|
| `No space left on device` during build | disk too small: grow the volume to 30 GiB (step 1) |
| Commands hang, `systemctl` times out | too little RAM: use t3.medium or larger |
| `POSTGRES_PASSWORD variable is not set` | the command is missing `--env-file .env`; use the `dcomp` alias |
| Backend restarts, `PermissionError … staticfiles` | old image: pull the latest `main` (Dockerfile creates that folder for `appuser`), then `dcomp down`, `docker volume rm asta_static`, `dcomp up -d --build` |
| Certificate never issues (`403` or timeout in `dcomp logs web`) | more than one `A` record or a parked domain; fix DNS (step 2), then `dcomp restart web` |
| Worker `401` from LiveKit | key and secret from different projects, or a truncated secret (check `awk -F= '/^LIVEKIT_API_(KEY|SECRET)=/{print $1,length($2)}' .env`) |
| Worker `InvalidUrlClientError … __FILL__` | `LIVEKIT_URL` still a placeholder |
| 400 `DisallowedHost` | `DJANGO_ALLOWED_HOSTS` must contain the domain |
| 403 on actions after login | `CSRF_TRUSTED_ORIGINS` must be `https://YOUR.DOMAIN` |
| Tablet cannot use the microphone | page must be `https://`; allow the mic in Chrome |

Calling real phone numbers is **not** part of this deployment: it needs a SIP provider and a LiveKit SIP server (see `docs/TELEPHONY.md`).
