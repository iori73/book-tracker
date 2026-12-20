#!/usr/bin/env node
// Register a book you own (physical by default) in the Notion Books DB.
//   node add-book.mjs "書名" [--isbn 978…] [--author 名前] [--acquired 2026-12-20]
//                     [--format 物理|Kindle] [--status "To Read"] [--apply] [--force]
// Without --apply it only shows what it would do. Existing rows are never
// duplicated: the format (and an empty Acquired date) is added to them instead.
import { FORMAT_PHYSICAL } from './lib/config.mjs';
import { Notion, prop } from './lib/notion.mjs';
import { findBook, isSkipped } from './lib/match.mjs';
import { lookupIsbn, lookupTitle } from './lib/lookup.mjs';

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const flag = (name) => args.includes(`--${name}`);
const positional = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const givenTitle = positional.join(' ').trim();
const isbn = opt('isbn');

if (!givenTitle && !isbn) {
  console.error('usage: node add-book.mjs "書名" [--isbn …] [--acquired YYYY-MM-DD] [--apply]');
  process.exit(2);
}

const meta = isbn ? await lookupIsbn(isbn) : await lookupTitle(givenTitle);
const title = givenTitle || meta?.title;
const author = opt('author') ?? meta?.author ?? '';
const format = opt('format') ?? FORMAT_PHYSICAL;
const status = opt('status') ?? 'To Read';
const acquired = opt('acquired') ?? new Date().toISOString().slice(0, 10);

const notion = new Notion();
const [books, skip] = await Promise.all([notion.allBooks(), notion.skipList()]);
const item = { title, asin: '' };

if (isSkipped(skip, item) && !flag('force')) {
  console.log(`除外リストにあるので登録しません: ${title}（登録するなら --force）`);
  process.exit(0);
}

const existing = findBook(books, item);
if (existing) {
  const changes = {};
  if (!existing.formats.includes(format)) changes.Format = prop.multi([...existing.formats, format]);
  if (!existing.acquired && opt('acquired')) changes.Acquired = prop.date(acquired);
  if (!existing.author && author) changes.Author = prop.text(author);
  if (!Object.keys(changes).length) {
    console.log(`登録済み・変更なし: ${existing.name}`);
    process.exit(0);
  }
  console.log(`~ 既存の行を更新: ${existing.name} → ${Object.keys(changes).join(', ')}`);
  if (flag('apply')) await notion.update(existing.id, changes);
} else {
  console.log(`+ 追加: ${title}${author ? ' / ' + author : ''} [${format}|${status}] 取得日 ${acquired}`);
  if (meta && givenTitle && meta.title && meta.title !== givenTitle) {
    console.log(`  (参考: 検索で見つかった書名「${meta.title}」。違う本なら --author で上書き)`);
  }
  if (flag('apply')) {
    await notion.create({
      Name: prop.title(title),
      Author: prop.text(author),
      Format: prop.multi([format]),
      Status: prop.status(status),
      Acquired: prop.date(acquired),
    });
  }
}
console.log(flag('apply') ? '反映しました。' : '(dry run — 反映するには --apply)');
