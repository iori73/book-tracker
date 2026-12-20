// Read the Kindle for Mac library (BookData.sqlite). Always works on a copy
// so the running Kindle app is never touched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.mjs';

// ZRAWBOOKTYPE, verified 2026-12-20 against the library:
//   10 = bought (ZBOOKID "A:<ASIN>-0"), 11 = sample ("A:<ASIN>-1"),
//   13 = personal document (PDF etc.), 16 = dictionary.
const TYPE_BOUGHT = 10;
const TYPE_SAMPLE = 11;

export function readLocalLibrary(dbPath = config.kindleDb) {
  if (!fs.existsSync(dbPath)) return [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kindle-sync-'));
  try {
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(dbPath + suffix)) {
        fs.copyFileSync(dbPath + suffix, path.join(tmp, 'BookData.sqlite' + suffix));
      }
    }
    const db = new DatabaseSync(path.join(tmp, 'BookData.sqlite'), { readOnly: true });
    const rows = db
      .prepare(
        `SELECT ZDISPLAYTITLE title, ZSORTTITLE sortTitle, ZBOOKID bookId, ZRAWBOOKTYPE type,
                ZRAWISUNREAD unread, ZRAWCURRENTPOSITION pos, ZRAWMAXPOSITION max,
                ZRAWLASTACCESSTIME lastAccess
           FROM ZBOOK
          WHERE ZRAWBOOKTYPE IN (?, ?) AND COALESCE(ZISHIDDENBYUSER,0) = 0`,
      )
      .all(TYPE_BOUGHT, TYPE_SAMPLE);
    db.close();
    return rows.map((r) => {
      const asin = (String(r.bookId).match(/^A:([A-Z0-9]{10})-/) ?? [])[1] ?? '';
      const percent =
        r.pos != null && r.max > 0 ? Math.min(100, Math.round((r.pos / r.max) * 100)) : null;
      // ZRAWLASTACCESSTIME is plain unix seconds (verified 2026-12-20; adding
      // the Core Data 2001 offset gives dates in 2057). Guard in case a later
      // build switches to the 2001 epoch: such values would be far in the past.
      let last = Number(r.lastAccess) || 0;
      if (last > 0 && last < 1_000_000_000) last += 978307200;
      return {
        source: 'local',
        asin,
        title: r.title,
        // Some Japanese books carry only a romanised title plus a katakana
        // reading here; the real title must come from the cloud library.
        romanized: /^[\x00-\x7F]+$/.test(String(r.title)) && /[\u30A0-\u30FF]/.test(String(r.sortTitle ?? '')),
        sample: r.type === TYPE_SAMPLE,
        opened: r.unread === 0,
        percent,
        lastOpened: last ? new Date(last * 1000) : null,
        authors: [],
      };
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
