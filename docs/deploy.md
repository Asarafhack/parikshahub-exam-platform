# ParikshaHub — Public Deployment Guide

## 1. Prerequisites
- Any Linux VM (e.g. 4 vCPU / 8 GB RAM) with Docker Engine + Docker Compose v2.
- A domain name pointing to the VM (for TLS via Caddy or Nginx).

## 2. Rotate Secrets & Configure Environment
Copy `.env.example` to `.env` on the server (never commit `.env`):
```bash
cp .env.example .env
# Generate strong random secrets:
openssl rand -hex 32   # -> JWT_SECRET
openssl rand -hex 32   # -> JWT_REFRESH_SECRET
openssl rand -hex 32   # -> OTP_SECRET
openssl rand -hex 32   # -> DEPARTMENT_HMAC_SECRET
```
Ensure `VITE_SHOW_DEMO_HINTS=false` and `NODE_ENV=production` in `.env`, and configure live SMTP for passwordless Email OTP delivery:
```bash
SMTP_HOST=smtp.your-provider.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-user
SMTP_PASS=your-smtp-password
MAIL_FROM=no-reply@parikshahub.example
```

## 3. Start Full Stack with One Command
```bash
docker compose up -d --build
docker compose up -d --scale admit-card-worker=3 --scale scoring-worker=3
```

## 4. TLS Reverse Proxy (Caddy Example)
```caddyfile
parikshahub.example.com {
  reverse_proxy localhost:5173
}
```
Demo role credentials for reviewer testing are listed in [README.md](../README.md).
