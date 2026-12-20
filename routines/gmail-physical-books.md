# Cloud task: physical books from Gmail → Notion Books

You are a cloud agent run daily. Goal: every physical (paper) book the owner
bought reaches the Notion "Books" database. Kindle and Audible are handled by
other jobs — ignore them.

Connectors: Gmail (read only) and Notion.

## Inputs

- Books data source: `collection://4418db1f-7da8-44b1-bcbe-4faae4de50f4`
  (fetch it first for the exact property names).
- Skip list: the Notion page titled **「Books 除外リスト」** (search for it).
  Every line on it is a book never to register (gifts, course books…). A line
  may be a title, optionally followed by " — note".
- Mode: `daily` unless the run message says `backfill`.

## 1. Find purchase emails

- `daily`: mail from the last **3 days** (overlap is fine; step 3 dedupes).
- `backfill`: all mail. **Do not write to Notion in backfill**: only report.

Search for order / purchase confirmations from bookshops and flea markets, e.g.
Amazon.co.jp (注文の確認, 発送済み — physical items only, not Kindle/Audible),
メルカリ (購入手続きが完了 / 商品を購入しました), ラクマ, Yahoo!フリマ, ヤフオク,
楽天ブックス, honto, 紀伊國屋書店, 丸善ジュンク堂, ヨドバシ.com, BOOKOFF,
HMV&BOOKS, e-hon, 日本の古本屋, TSUTAYA. Also any other sender whose mail is
plainly a book purchase.

Keep only items that are books (title, ISBN, 出版社, 単行本/文庫/新書, or a
book-shaped product name). Skip magazines unless clearly a book-like issue.

## 2. Decide

For each book: title, author (from the mail, else look it up with
`curl https://api.openbd.jp/v1/get?isbn=…` or
`https://www.googleapis.com/books/v1/volumes?q=intitle:…`), order date.

Do **not** add, and list under "要確認" instead, when any of these hold:
- the title is on the skip list (fuzzy: ignore spaces, brackets, edition notes);
- likely a gift: ギフト設定 / ギフト包装 / のし, a delivery name or address
  different from the usual one, or a children's picture book / 学習まんが;
- you are not sure it is a book, or it was cancelled / returned.

## 3. Write (daily mode only)

Compare with the Books data source by title (normalise width, spaces,
brackets; a Notion title may be truncated with "...").

- Not there → create a page: `Name` = title, `Author`, `Format` = ["物理"],
  `Status` = "To Read", `Acquired` = order date.
- There but `Format` lacks "物理" → add "物理" (keep the other options) and
  set `Acquired` only if empty.
- There with "物理" → nothing.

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
