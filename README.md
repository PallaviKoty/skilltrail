# Kids' Class Tracker

Mobile-first PWA to track a child's extracurricular classes, prepaid packages, attendance and make-ups.
React + TypeScript + Vite + Tailwind CSS v4 · IndexedDB (no backend, no login, no cloud) · installable & offline-capable.

Pre-populated activities: Dance (Wed), Music (Thu), Taekwondo (Fri), Swimming (Sun). Days, times, venues and colours are editable in **Activities**.

## Commands

```bash
npm install          # install dependencies
npm run dev          # run locally (http://localhost:5173)
npm test             # run unit tests (vitest)
npm run typecheck    # TypeScript check
npm run build        # production build into dist/
npm run preview      # serve the production build (http://localhost:4173)
npm run icons        # regenerate PWA icons (optional)
```

### Try it on your phone while developing
`npm run dev -- --host` and open the printed `http://<laptop-ip>:5173` on the phone (same Wi-Fi). Note: the service worker/install prompt only work over HTTPS, i.e. after deploying.

## Deploy

The app uses a relative asset base (`./`) and hash routing (`/#/calendar`), so it works from any sub-path with no server rewrite rules.

**GitHub Pages** – push to GitHub (branch `main`), then *Settings → Pages → Source: GitHub Actions*. The included workflow `.github/workflows/deploy.yml` runs tests, builds and publishes. URL: `https://<user>.github.io/<repo>/`.

**Netlify** – "Add new site → Import from Git" (build `npm run build`, publish `dist`; `netlify.toml` is included) or drag the `dist/` folder onto app.netlify.com/drop.

**Vercel** – import the repo; framework preset *Vite* (build `npm run build`, output `dist`).

### Open on your phone
1. Open the deployed HTTPS URL in Chrome (Android) or Safari (iOS).
2. Install: Chrome menu → *Install app / Add to Home screen*; Safari Share → *Add to Home Screen*.
3. **Data is per device/browser.** To move laptop data to the phone: laptop *Settings → Export complete JSON backup*, send the file to the phone (email, cloud drive, AirDrop…), then phone *Settings → Import / restore JSON backup*.

App updates (service worker auto-update) never touch IndexedDB, so stored data survives deployments. Clearing browser site data deletes it – **export backups regularly**. Use the same URL each time (a different origin = a different database).

## How the accounting works

Balances are **never stored**; they are calculated from package and class records (`src/lib/accounting.ts`).

| Status | Prepaid classes used | Make-up owed |
|---|---|---|
| Attended | 1 | – |
| Missed | 1 | +1 |
| Make-up (linked via `makeupForSessionId`) | 0 | −1 |
| Cancelled / Holiday / Scheduled (future) | 0 | – |

* Every payment creates a **new package**; existing packages/balances are never overwritten.
* **FIFO**: regular classes (attended/missed) are processed chronologically; each is allocated to ONE eligible package (start ≤ class date ≤ expiry, oldest package first, with free capacity). The package id is saved in the class record (`packageId`) and re-computed whenever a class/package is added, edited or deleted.
* Total purchased = Σ package classes; consumed = attended + missed regular classes; total remaining = purchased − consumed.
  *Usable remaining* = free classes in packages that have started and not expired; *expired unused* = free classes in expired packages (shown separately, packages are never deleted); classes in not-yet-started packages are shown as "not started".
* Make-ups owed = missed classes with no linked make-up; independent of package expiry.
* Warnings: a class with no eligible package is still recorded (and counts as consumed → negative remaining) but you are warned; a make-up with no outstanding missed class asks for confirmation (“Save anyway”). Duplicate activity/date/time records are rejected.
* Packages that have classes allocated cannot be deleted.
* Attendance % = attended ÷ (attended + missed).
* Calendar occurrences are generated from each activity's weekly schedule (from its "generate weekly classes from" date); a recorded class replaces the generated one for that date.

## Project layout

```
src/lib/types.ts       data models (Activity, Package, ClassSession, …)
src/lib/accounting.ts  FIFO allocation, balances, validation, pure state transitions
src/lib/db.ts          IndexedDB repository (atomic writes, seeding)
src/lib/backup.ts      JSON backup/restore validation, CSV export
src/lib/sample.ts      removable sample data (records flagged isSample)
src/store.tsx          React state; persist-then-update for every change
src/pages, components UI
```

Every create/edit/delete: pure function computes the next state → diff is written to IndexedDB in one transaction → UI state updates only after the write succeeds; failures are shown and nothing is silently discarded.

## Tests
`npm test` – 23 tests covering all 14 required scenarios (consumption rules, make-ups, top-ups, FIFO, start/expiry, expired unused, edit/delete recalculation, duplicate prevention, insufficient balance warning, JSON round-trip) plus IndexedDB persistence (via `fake-indexeddb`) and sample-data removal.

## Using it on your phone only (no laptop)
1. **Publish once** (needs a free GitHub account):
   ```powershell
   gh auth login
   gh repo create class-tracker --public --source . --push
   ```
   In the repo on github.com: *Settings -> Pages -> Source: GitHub Actions*. After ~2 minutes the app is at `https://<your-user>.github.io/class-tracker/`. (No personal data is in the code; your records live only in your browser.)
2. **Move the current data**: on the laptop, Settings -> *Export complete JSON backup* (from the same address you've been using, e.g. `http://localhost:5173`). Send the file to the phone.
3. **On the phone** open the HTTPS URL (any Wi-Fi or mobile data), add it to the home screen, then Settings -> *Import / restore JSON backup*.
4. From then on, enter data on the phone; it is saved on the phone and works offline. The laptop copy no longer updates (no sync) - the phone becomes the master copy.
5. Use Settings -> *Share backup* every few weeks (the app reminds you after 14 days).
To change the code later: edit, `git commit`, `git push` - the site rebuilds automatically and your phone data stays untouched. Always open the app from the same URL.
