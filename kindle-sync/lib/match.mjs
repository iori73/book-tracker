// Title normalisation and matching between Kindle items and Notion rows.

export function asinFromUrl(url = '') {
  const m = String(url).match(/(?:\/dp\/|\/gp\/product\/|[?&]asin=)([A-Z0-9]{10})/i);
  return m ? m[1].toUpperCase() : '';
}

/** Title as it should be shown in Notion: drop store suffixes, keep the series. */
export function cleanTitle(raw = '') {
  return String(raw)
    .replace(/\s*\((?:Japanese|English) Edition\)\s*$/i, '')
    .replace(/\s*Kindle版\s*$/, '')
    .replace(/\s*\[固定版\]/, '')
    .replace(/\.\.\.$/, '')
    .trim();
}

/**
 * Key for fuzzy comparison: NFKC, lower case, no brackets' contents of
 * edition/series noise, no spaces or punctuation.
 */
export function titleKey(raw = '') {
  let s = cleanTitle(raw).normalize('NFKC').toLowerCase();
  s = s.replace(/\s+(?:単行本|ペーパーバック|文庫|新書|kindle版).*$/i, '');
  s = s.replace(/[(（[【〔][^)）\]】〕]*[)）\]】〕]/g, ''); // (講談社学術文庫) etc.
  s = s.replace(/[(（[【〔][^)）\]】〕]*$/, ''); // "(Japan..." cut off mid-bracket
  s = s.replace(/[\s\p{P}\p{S}]/gu, '');
  return s;
}

/** Main title only (before a subtitle separator), for looser matching. */
export function mainKey(raw = '') {
  const base = cleanTitle(raw).normalize('NFKC');
  const head = base.split(/\s*(?:[:：\u3000]|――|—|―|\s-\s|〜|~)\s*/)[0];
  return titleKey(head);
}

/**
 * Find the Notion row for a Kindle item. ASIN wins; then exact key; then
 * prefix match (Notion titles are often truncated with "..."), then main title.
 */
export function findBook(books, item) {
  if (item.asin) {
    const byAsin = books.find((b) => b.asin === item.asin);
    if (byAsin) return byAsin;
  }
  const key = titleKey(item.title);
  if (!key) return null;
  const exact = books.find((b) => titleKey(b.name) === key);
  if (exact) return exact;
  // Prefix match only against a side that was visibly cut off ("..."):
  // otherwise "入社1年目の教科書" would swallow "入社1年目の教科書 ワークブック".
  const truncated = (s) => /(?:\.\.\.|…)\s*$/.test(String(s));
  const prefix = books.find((b) => {
    const k = titleKey(b.name);
    if (k.length < 6) return false;
    return (truncated(b.name) && key.startsWith(k)) || (truncated(item.title) && k.startsWith(key));
  });
  if (prefix) return prefix;
  const mk = mainKey(item.title);
  if (mk.length >= 5) {
    const byMain = books.find((b) => mainKey(b.name) === mk);
    if (byMain) return byMain;
  }
  // Store title = Notion title + a subtitle after a space:
  // "知性の核心は知覚にある DIAMOND ハーバード…" → "知性の核心は知覚にある".
  // …and the other way round ("人工知能は人間を超えるか ディープラーニング…").
  const headKey = (t) => titleKey(cleanTitle(t).normalize('NFKC').split(/\s/)[0]);
  const head = headKey(item.title);
  if (head.length >= 6) {
    const byHead = books.find((b) => titleKey(b.name) === head);
    if (byHead) return byHead;
  }
  if (key.length >= 6) {
    // A real subtitle is long; a short tail ("ワークブック") is another book.
    const byBookHead = books.find(
      (b) => headKey(b.name) === key && titleKey(b.name).length - key.length >= 8,
    );
    if (byBookHead) return byBookHead;
  }
  // Typos / OCR slips in hand-typed rows ("UIザイン", "lihito", "べ"/"ベ").
  return (
    books.find((b) => {
      const k = titleKey(b.name);
      if (k.length < 10 || key.length < 10) return false;
      const target = truncated(b.name) ? key.slice(0, k.length) : key;
      return similarity(k, target) >= 0.9;
    }) ?? null
  );
}

/** 1 - normalised Levenshtein distance. */
export function similarity(a, b) {
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  if (!m || !n) return 0;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}

/** Skip-list lines may be an ASIN, or a title (matched by key / prefix). */
export function isSkipped(skip, item) {
  const key = titleKey(item.title);
  return skip.some((line) => {
    const asin = line.match(/\b([A-Z0-9]{10})\b/);
    if (asin && item.asin && asin[1] === item.asin) return true;
    // "Title — note" : everything after a spaced dash is a free-form note.
    const k = titleKey(line.split(/\s[—–]\s|\s--\s/)[0]);
    return k.length >= 4 && key && (key === k || key.startsWith(k));
  });
}
