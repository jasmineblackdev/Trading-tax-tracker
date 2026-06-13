# Setaside

A trading tax reserve tracker for North Carolina traders (tax year 2026).
Tells you what to sweep into a separate account so your tax bill is always
covered, tracks it against the four quarterly estimated-tax deadlines, and
warns on possible wash sales.

> Educational tool. Not tax advice. Estimates only — confirm with a CPA,
> especially on quarterly estimated payments.

## Run locally

```bash
npm install
npm run dev
```

Open the URL it prints (usually http://localhost:5173).

## Deploy to Vercel

### Option A — through GitHub (recommended)

1. Create a new repo on GitHub (e.g. `setaside`).
2. In this folder:
   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/setaside.git
   git push -u origin main
   ```
3. Go to https://vercel.com, click **Add New → Project**, and import the repo.
4. Vercel auto-detects Vite. Leave the defaults:
   - Framework Preset: **Vite**
   - Build Command: `npm run build`
   - Output Directory: `dist`
5. Click **Deploy**. Done — you'll get a live URL.

### Option B — Vercel CLI

```bash
npm i -g vercel
vercel
```

Follow the prompts; accept the detected Vite settings.

## How data is stored

Your trades and quarterly payments are saved in the browser's `localStorage`.
That means:

- Data persists when you close and reopen the tab.
- Data is **per-browser and per-device** — it won't sync between your phone
  and laptop.
- Clearing browser data wipes it.

If you later want it to sync across devices, that requires adding a backend
database (e.g. Vercel Postgres or a KV store) and is a larger change.

## Tech

- React 18 + Vite
- No backend, no API keys, fully client-side
