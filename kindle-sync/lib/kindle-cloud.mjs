// Read the Kindle cloud library (all devices, incl. iPhone) from
// read.amazon.co.jp, using a dedicated browser profile the owner signed in to
// once with `npm run login`. This code never types a password.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { config } from './config.mjs';

export class AmazonAuthError extends Error {}

export async function openProfile({ headless = true } = {}) {
  fs.mkdirSync(config.amazonProfileDir, { recursive: true });
  // The installed Google Chrome (no browser download); its own profile dir,
  // separate from the everyday Chrome profile.
  return chromium.launchPersistentContext(config.amazonProfileDir, {
    channel: 'chrome',
    headless,
    locale: 'ja-JP',
    viewport: { width: 1280, height: 900 },
  });
}

function parseAuthors(list) {
  // The library API returns entries like "Surname, Given:" (trailing colon).
  return (list ?? [])
    .flatMap((a) => String(a).split(':'))
    .map((a) => a.trim())
    .filter(Boolean)
    // Latin "Surname, Given" → "Given Surname"
    .map((a) => (/^[A-Za-z .'-]+, [A-Za-z .'-]+$/.test(a) ? a.split(', ').reverse().join(' ') : a));
}

function toItem(raw) {
  const kind = `${raw.resourceType ?? ''} ${raw.originType ?? ''}`.toUpperCase();
  const pct = raw.percentageRead;
  return {
    source: 'cloud',
    asin: String(raw.asin ?? '').toUpperCase(),
    title: raw.title ?? '',
    authors: parseAuthors(raw.authors),
    sample: kind.includes('SAMPLE'),
    // The library list reports 0 for every book (2026-12-20), so 0 means unknown.
    percent: typeof pct === 'number' && pct > 0 ? Math.round(pct) : null,
    unlimited: raw.originType === 'KINDLE_UNLIMITED',
    opened: typeof pct === 'number' ? pct > 0 : null,
    lastOpened: null,
    raw,
  };
}

/**
 * Returns every item in the cloud library. `debugDump` writes the raw JSON of
 * the first page next to the logs, to check field names after Amazon changes.
 */
export async function readCloudLibrary({ debugDump = false } = {}) {
  const ctx = await openProfile();
  try {
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    await page.goto(`${config.amazonReadOrigin}/kindle-library`, { waitUntil: 'domcontentloaded' });
    if (/signin|ap\/signin/.test(page.url())) {
      throw new AmazonAuthError('Amazon session expired: run `npm run login` once.');
    }
    const items = [];
    const seen = new Set();
    for (const libraryType of ['BOOKS', 'SAMPLES']) {
      let token = '';
      for (let i = 0; i < 100; i++) {
        const res = await page.evaluate(
          async ({ libraryType, token }) => {
            const q = new URLSearchParams({
              query: '',
              libraryType,
              sortType: 'recency',
              querySize: '50',
            });
            if (token) q.set('paginationToken', token);
            const r = await fetch(`/kindle-library/search?${q}`, { credentials: 'include' });
            return { status: r.status, body: r.ok ? await r.json() : null };
          },
          { libraryType, token },
        );
        if (res.status === 401 || res.status === 403) {
          throw new AmazonAuthError('Amazon session expired: run `npm run login` once.');
        }
        if (!res.body) break; // e.g. SAMPLES not supported: BOOKS already has them
        if (debugDump && i === 0) {
          fs.mkdirSync(config.logDir, { recursive: true });
          fs.writeFileSync(
            path.join(config.logDir, `cloud-${libraryType}.json`),
            JSON.stringify(res.body, null, 2),
          );
        }
        for (const raw of res.body.itemsList ?? []) {
          const item = toItem(raw);
          if (libraryType === 'SAMPLES') item.sample = true;
          const key = `${item.asin}:${item.sample}`;
          if (item.asin && !seen.has(key)) {
            seen.add(key);
            items.push(item);
          }
        }
        token = res.body.paginationToken;
        if (!token) break;
      }
    }
    return items;
  } finally {
    await ctx.close();
  }
}
