# Cloud task: physical books from the Gmail inbox page → Notion Books

You are a cloud agent run daily. Goal: every physical (paper) book the owner
bought reaches the Notion "Books" database. Kindle and Audible are handled by
other jobs — ignore them.

Connectors: Notion only. (Gmail is not available to this task: a Google
Apps Script in the owner's account — `apps-script/gmail-books-inbox.gs` —
copies purchase mails to a Notion page. Personal lines are already removed.)

## Inputs

- Books data source: `collection://4418db1f-7da8-44b1-bcbe-4faae4de50f4`
  (fetch it first for the exact property names).
- Inbox: the Notion page **「Books 受信箱」** (id `43c33d06cce381cbac80e6d84a118bee`). Each **unchecked** to-do
  is one purchase mail: `YYYY-MM-DD sender-domain — subject`, with a child
  paragraph holding the item lines of the mail.
- Skip list: the Notion page **「Books 除外リスト」** (id `43c33d06cce38132acaac40e6db4ab3a`).
  Every line on it is a book never to register (gifts, course books…). A line
  may be a title, optionally followed by " — note".
- Mode: `daily` unless the run message says `backfill`. In `backfill`, do
  everything except writing: report what you would add.

## 1. Read the inbox

Take every unchecked to-do. A mail may hold several items; a mail may also
hold no book at all (clothes, food…) — that is normal.

Keep only items that are paper books (title, ISBN, 出版社, 単行本/文庫/新書,
or a book-shaped product name). Kindle, Audible and magazines are out.

## 2. Decide

For each book: title, author (from the mail, else look it up with
`curl https://api.openbd.jp/v1/get?isbn=…` or the National Diet Library
`curl "https://ndlsearch.ndl.go.jp/api/opensearch?title=<url-encoded>&cnt=1"`
(`<dc:creator>`; drop birth years like "1938-"), order date.

Do **not** add, and list under "要確認" instead, when any of these hold:
- the title is on the skip list (fuzzy: ignore spaces, brackets, edition notes);
- likely a gift: ギフト設定 / ギフト包装 / のし / ギフト用領収書 in the mail,
  or a children's picture book / 学習まんが / 絵本;
- you are not sure it is a book, or it was cancelled / returned.

## 3. Write (daily mode only)

Compare with the Books data source by title (normalise width, spaces,
brackets; a Notion title may be truncated with "...").

- Not there → create a page: `Name` = title, `Author`, `Format` = ["物理"],
  `Status` = "To Read", `Acquired` = order date.
- There but `Format` lacks "物理" → add "物理" (keep the other options) and
  set `Acquired` only if empty.
- There with "物理" → nothing.

Then **check the to-do** in the inbox (also for mails with no book, and for
"要確認" ones once listed). Never delete inbox blocks.

Never delete, archive or rename pages, never change Status of an existing
page, and never touch any other property. At most 10 new pages per run; if
there are more, add 10 and list the rest under "要確認".

## 4. Report

End with a short Japanese summary, and send it with PushNotification only if
something was added or needs a decision:

```
物理本チェック（Gmail）
追加: 書名（店, 日付） …
要確認: 書名 — 理由 …
```

No addresses, names or email addresses in the report.
