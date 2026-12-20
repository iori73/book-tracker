// Decide what to change in Notion. Pure: no I/O, so it is easy to test and
// the dry-run output is exactly what --apply would do.
import { FORMAT_KINDLE, FORMAT_SAMPLE, config } from './config.mjs';
import { cleanTitle, findBook, isSkipped, titleKey } from './match.mjs';

/** Merge cloud and local views of the library into one item per ASIN. */
export function mergeItems(cloud = [], local = []) {
  const byAsin = new Map();
  const put = (it) => {
    const prev = byAsin.get(it.asin);
    if (!prev) return byAsin.set(it.asin, { ...it });
    // A bought copy beats a sample of the same book.
    const sample = prev.sample && it.sample;
    const cloudSide = prev.source === 'cloud' ? prev : it.source === 'cloud' ? it : null;
    const localSide = prev.source === 'local' ? prev : it.source === 'local' ? it : null;
    byAsin.set(it.asin, {
      source: cloudSide && localSide ? 'both' : prev.source,
      asin: it.asin,
      title: cloudSide?.title || prev.title || it.title,
      authors: cloudSide?.authors?.length ? cloudSide.authors : prev.authors,
      sample,
      unlimited: Boolean(cloudSide?.unlimited || prev.unlimited),
      romanized: Boolean(cloudSide ? false : prev.romanized || it.romanized),
      // Progress comes from the cloud (covers the iPhone). Local is a fallback hint.
      percent: cloudSide?.percent ?? null,
      localPercent: localSide?.localPercent ?? localSide?.percent ?? prev.localPercent ?? null,
      opened: Boolean(prev.opened || it.opened),
      lastOpened: localSide?.lastOpened ?? prev.lastOpened ?? null,
    });
  };
  for (const it of cloud) put(it);
  for (const it of local) put({ ...it, localPercent: it.percent, percent: null });
  return [...byAsin.values()].filter((it) => it.asin);
}

const isRecent = (d, now) => d && now - d.getTime() < config.recentDays * 86400_000;

function statusForNew(item, now) {
  const pct = item.percent ?? item.localPercent ?? 0;
  if (!item.sample && pct >= 99) return 'Read';
  if (pct > 0 || item.opened) {
    if (isRecent(item.lastOpened, now)) return 'Reading';
    if (!item.sample && pct > 0) return 'Paused';
  }
  return 'To Read';
}

export function plan({ books, items, skip = [], now = Date.now() }) {
  const creates = [];
  const updates = [];
  const skipped = [];
  const known = [...books]; // grows with rows this run will create
  const touched = new Set();
  const waiting = []; // romanised local titles: wait for the cloud title
  const nowIso = new Date(now).toISOString();

  // Bought copies first so a sample never claims a row a purchase should.
  const ordered = [...items].sort((a, b) => Number(a.sample) - Number(b.sample));

  for (const item of ordered) {
    if (isSkipped(skip, item)) {
      skipped.push({ item, reason: 'skip list' });
      continue;
    }
    const book = findBook(known, item);
    if (book?.pending) continue; // same book already being created this run
    if (book && touched.has(book.id)) continue; // a bought copy already handled this row
    // A sample only matters for a row where nothing is owned yet: a physical,
    // Audible or Kindle copy makes the sample marker noise.
    if (book && item.sample && book.formats.some((f) => f !== FORMAT_SAMPLE)) continue;
    if (book) touched.add(book.id);
    const fmt = item.sample ? FORMAT_SAMPLE : FORMAT_KINDLE;
    const url = `https://www.amazon.co.jp/dp/${item.asin}`;

    if (!book) {
      const progressed = (item.percent ?? item.localPercent ?? 0) > 0;
      if (item.unlimited && !(config.createUnlimited === true || (config.createUnlimited === 'progress' && progressed))) {
        waiting.push({ ...item, why: 'Kindle Unlimited（読み放題）' });
        continue;
      }
      if (item.romanized) {
        waiting.push({ ...item, why: '書名がローマ字。クラウドの書名待ち' });
        continue;
      }
      if (item.sample && config.createSamples === 'none') continue;
      if (item.sample && config.createSamples === 'progress' && !progressed) continue;
      if (item.sample && config.createSamples === 'opened' && !item.opened) continue;
      if (config.excludeTitles.some((t) => titleKey(t) === titleKey(item.title))) continue;
      known.push({ pending: true, name: item.title, asin: item.asin, formats: [fmt] });
      const status = statusForNew(item, now);
      const props = {
        name: cleanTitle(item.title),
        author: item.authors.join(', '),
        status,
        formats: [fmt],
        amazonUrl: url,
        percent: item.sample ? null : item.percent,
        syncedAt: item.percent != null && !item.sample ? nowIso : null,
      };
      creates.push({ item, props });
      continue;
    }

    const changes = {};
    const why = [];

    // Format
    let formats = [...book.formats];
    if (!item.sample) {
      if (!formats.includes(FORMAT_KINDLE)) formats.push(FORMAT_KINDLE);
      formats = formats.filter((f) => f !== FORMAT_SAMPLE);
    } else if (!formats.includes(FORMAT_KINDLE) && !formats.includes(FORMAT_SAMPLE)) {
      formats.push(FORMAT_SAMPLE);
    }
    if (formats.join('|') !== book.formats.join('|')) {
      changes.formats = formats;
      why.push(`Format ${book.formats.join('+') || '(空)'} → ${formats.join('+')}`);
    }

    if (!book.amazonUrl) {
      changes.amazonUrl = url;
      why.push('Amazon URL を補う');
    }
    if (!book.author && item.authors.length) {
      changes.author = item.authors.join(', ');
      why.push(`著者を補う（${changes.author}）`);
    }

    // Progress (cloud only, bought books only)
    const pctChanged =
      !item.sample && item.percent != null && item.percent > (book.kindlePercent ?? -1); // never lower progress
    if (pctChanged) {
      changes.percent = item.percent;
      changes.syncedAt = nowIso;
      why.push(`進捗 ${book.kindlePercent ?? '-'}% → ${item.percent}%`);
    }

    // Status: only ever move forward into Reading, never to Read/Archived.
    const advanced = pctChanged && item.percent > (book.kindlePercent ?? 0);
    const readingNow =
      (item.opened || (item.percent ?? 0) > 0) &&
      (isRecent(item.lastOpened, now) || advanced) &&
      (item.percent ?? 0) < 100;
    if (readingNow && (book.status === 'To Read' || book.status === 'Paused')) {
      changes.status = 'Reading';
      why.push(`Status ${book.status} → Reading`);
    }

    if (why.length) updates.push({ book, item, changes, why });
  }

  const deferred = creates.splice(config.maxCreatesPerRun);
  return { creates, updates, skipped, deferred, waiting };
}
