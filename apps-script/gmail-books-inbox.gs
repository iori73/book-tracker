/**
 * Gmail → Notion「Books 受信箱」 (Google Apps Script, runs in your own Google account)
 *
 * Finds book-shop / flea-market purchase mails and appends one to-do per mail
 * to a Notion page. A Claude cloud task then reads that page, decides which
 * items are books you own (not gifts) and registers them in the Books DB.
 *
 * Setup (once):
 *   1. https://script.google.com → New project → paste this file.
 *   2. Project Settings → Script properties:
 *        NOTION_TOKEN   = your Notion integration token
 *        INBOX_PAGE_ID  = id of the Notion page「Books 受信箱」
 *      (share that page with the integration)
 *   3. Run `backfill` once (all past mail, in batches; re-run until it says done).
 *   4. Triggers → Add trigger → `daily` → Time-driven → Day timer → 6–7am.
 *
 * Privacy: lines that look like an address, phone number, recipient name or
 * e-mail address are dropped before anything leaves Gmail.
 */

const LABEL = 'books-inbox-sent';

const SENDERS = [
  'amazon.co.jp', 'mercari.jp', 'mercari.com', 'fril.jp', 'paypayfleamarket.yahoo.co.jp',
  'auctions.yahoo.co.jp', 'rakuten.co.jp', 'books.rakuten.co.jp', 'honto.jp', 'kinokuniya.co.jp',
  'maruzenjunkudo.co.jp', 'yodobashi.com', 'bookoff.co.jp', 'hmv.co.jp', 'e-hon.ne.jp',
  'kosho.or.jp', 'tsutaya.co.jp', 'tower.jp',
];

const SUBJECT_WORDS = ['注文', '購入', '発送', 'ご購入', 'お買い上げ', 'Order', 'shipped'];

function baseQuery_() {
  return (
    `from:(${SENDERS.join(' OR ')}) ` +
    `subject:(${SUBJECT_WORDS.join(' OR ')}) ` +
    `-subject:(Kindle OR Audible) -label:${LABEL}`
  );
}

function daily() {
  run_(`${baseQuery_()} newer_than:4d`, 50);
}

/** Run by hand until it logs "done". Processes 40 threads per run, oldest last. */
function backfill() {
  const n = run_(baseQuery_(), 40);
  Logger.log(n ? `sent ${n}, run again` : 'done');
}

function run_(query, max) {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('NOTION_TOKEN');
  const pageId = props.getProperty('INBOX_PAGE_ID');
  if (!token || !pageId) throw new Error('Set NOTION_TOKEN and INBOX_PAGE_ID in Script properties');

  const label = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
  const threads = GmailApp.search(query, 0, max);
  const blocks = [];
  for (const t of threads) {
    const m = t.getMessages()[0];
    const date = Utilities.formatDate(m.getDate(), 'Asia/Tokyo', 'yyyy-MM-dd');
    const domain = (m.getFrom().match(/@([^>\s]+)/) || [])[1] || '?';
    const text = `${date} ${domain} — ${m.getSubject()}`.slice(0, 1900);
    blocks.push({
      object: 'block',
      type: 'to_do',
      to_do: {
        rich_text: [{ type: 'text', text: { content: text } }],
        checked: false,
        children: [
          {
            object: 'block',
            type: 'paragraph',
            paragraph: { rich_text: [{ type: 'text', text: { content: excerpt_(m.getPlainBody()) } }] },
          },
        ],
      },
    });
  }
  // Notion accepts up to 100 children per request.
  for (let i = 0; i < blocks.length; i += 50) {
    const res = UrlFetchApp.fetch(`https://api.notion.com/v1/blocks/${pageId}/children`, {
      method: 'patch',
      contentType: 'application/json',
      headers: { Authorization: `Bearer ${token}`, 'Notion-Version': '2022-06-28' },
      payload: JSON.stringify({ children: blocks.slice(i, i + 50) }),
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() >= 300) throw new Error(`Notion ${res.getResponseCode()}: ${res.getContentText()}`);
  }
  threads.forEach((t) => t.addLabel(label));
  return threads.length;
}

/** Item lines only: drop anything that looks personal, keep ~1500 chars. */
function excerpt_(body) {
  const personal = /〒|住所|電話|TEL|tel:|様$|様\s|お届け先|配送先|請求先|@|\d{2,4}-\d{2,4}-\d{3,4}|カード|ポイント残高/;
  return body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !personal.test(l) && !/^https?:\/\//.test(l))
    .join(' / ')
    .slice(0, 1500);
}
