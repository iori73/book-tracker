#!/usr/bin/env node
// Kindle → Notion Books sync.
//   node sync.mjs              dry run: print the plan, change nothing
//   node sync.mjs --apply      write the plan to Notion (no deletions, ever)
// Options: --no-cloud  --no-local  --debug  --max-create N
//          --samples all|opened|none  --exclude "title" (repeatable)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { config } from './lib/config.mjs';
import { Notion, prop } from './lib/notion.mjs';
import { readLocalLibrary } from './lib/kindle-local.mjs';
import { mergeItems, plan } from './lib/plan.mjs';

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const apply = has('--apply');
const maxIdx = args.indexOf('--max-create');
if (maxIdx >= 0) config.maxCreatesPerRun = Number(args[maxIdx + 1]);
const smpIdx = args.indexOf('--samples');
if (smpIdx >= 0) config.createSamples = args[smpIdx + 1];
args.forEach((a, i) => a === '--exclude' && config.excludeTitles.push(args[i + 1]));

function notify(title, message) {
  try {
    execFileSync('osascript', [
      '-e',
      `display notification ${JSON.stringify(message)} with title ${JSON.stringify(title)}`,
    ]);
  } catch {
    /* not on macOS / no GUI session */
  }
}

function log(line) {
  console.log(line);
  try {
    fs.mkdirSync(config.logDir, { recursive: true });
    fs.appendFileSync(path.join(config.logDir, 'kindle-sync.log'), line + '\n');
  } catch {
    /* logging must never break the sync */
  }
}

function toProperties(p) {
  const out = {};
  if (p.name !== undefined) out.Name = prop.title(p.name);
  if (p.author !== undefined) out.Author = prop.text(p.author);
  if (p.status !== undefined) out.Status = prop.status(p.status);
  if (p.formats !== undefined) out.Format = prop.multi(p.formats);
  if (p.amazonUrl !== undefined) out['Amazon URL'] = prop.url(p.amazonUrl);
  if (p.percent !== undefined && p.percent !== null) out['Kindle Progress Percent'] = prop.number(p.percent);
  if (p.syncedAt) out['Kindle Synced At'] = prop.date(p.syncedAt);
  return out;
}

async function main() {
  log(`\n=== ${new Date().toISOString()} ${apply ? 'APPLY' : 'dry run'} ===`);

  let cloud = [];
  let cloudNote = 'skipped';
  if (!has('--no-cloud')) {
    try {
      const { readCloudLibrary } = await import('./lib/kindle-cloud.mjs');
      cloud = await readCloudLibrary({ debugDump: has('--debug') });
      cloudNote = `${cloud.length} items`;
    } catch (e) {
      cloudNote = `unavailable (${e.message})`;
      if (e.name === 'AmazonAuthError' || /session expired/.test(e.message)) {
        notify('Kindle 同期', 'Amazon のログインが切れました。npm run login を1回実行してください。');
      }
    }
  }
  const local = has('--no-local') ? [] : readLocalLibrary();
  log(`cloud: ${cloudNote} / local: ${local.length} items`);

  // Offline check: --books-tsv <file> (name \t formats \t status \t asin) and
  // optional --skip-file <file>, one line each. Never writes.
  const tsvIdx = args.indexOf('--books-tsv');
  let notion;
  let books;
  let skip;
  if (tsvIdx >= 0) {
    if (apply) throw new Error('--books-tsv is for dry runs only');
    books = fs
      .readFileSync(args[tsvIdx + 1], 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line, i) => {
        const [name, f = '', status, asin = ''] = line.split('\t');
        return { id: `tsv-${i}`, name, author: '', status, formats: f ? f.split(',') : [], amazonUrl: asin, asin, kindlePercent: null };
      });
    const skipIdx = args.indexOf('--skip-file');
    skip = skipIdx >= 0 ? fs.readFileSync(args[skipIdx + 1], 'utf8').split('\n').filter(Boolean) : [];
  } else {
    notion = new Notion();
    [books, skip] = await Promise.all([notion.allBooks(), notion.skipList()]);
  }
  log(`notion: ${books.length} books / skip list: ${skip.length} lines`);

  const items = mergeItems(cloud, local);
  const result = plan({ books, items, skip });

  // New rows without an author (local-only items): look it up (NDL, Google Books).
  const { lookupTitle } = await import('./lib/lookup.mjs');
  for (const c of result.creates) {
    if (c.props.author) continue;
    const query = c.props.name.replace(/\s*[(（][^)）]*[)）]\s*$/, '');
    const meta = await lookupTitle(query);
    if (meta?.author) c.props.author = meta.author;
  }

  for (const c of result.creates) {
    const p = c.props;
    log(`+ 追加 [${p.formats.join('+')}|${p.status}] ${p.name}${p.author ? ' / ' + p.author : ''}`);
  }
  for (const u of result.updates) log(`~ 更新 ${u.book.name}: ${u.why.join(', ')}`);
  for (const s of result.skipped) log(`- 除外 ${s.item.title} (${s.reason})`);
  for (const w of result.waiting) log(`… 保留 ${w.title}（書名がローマ字。クラウドの書名待ち）`);
  if (result.deferred.length) {
    log(`! 上限 ${config.maxCreatesPerRun} 件を超えた ${result.deferred.length} 件は次回以降（--max-create で変更）`);
    for (const c of result.deferred) log(`  (保留) [${c.props.formats.join('+')}] ${c.props.name}`);
  }
  log(
    `summary: create ${result.creates.length}, update ${result.updates.length}, ` +
      `skip ${result.skipped.length}, deferred ${result.deferred.length}`,
  );

  if (!apply) return;

  let ok = 0;
  const errors = [];
  for (const c of result.creates) {
    try {
      await notion.create(toProperties(c.props));
      ok++;
    } catch (e) {
      errors.push(`${c.props.name}: ${e.message}`);
    }
  }
  for (const u of result.updates) {
    try {
      await notion.update(u.book.id, toProperties(u.changes));
      ok++;
    } catch (e) {
      errors.push(`${u.book.name}: ${e.message}`);
    }
  }
  errors.forEach((e) => log(`ERROR ${e}`));
  log(`applied ${ok}, errors ${errors.length}`);
  if (result.creates.length || errors.length) {
    notify(
      'Kindle 同期',
      `追加 ${result.creates.length}・更新 ${result.updates.length}` +
        (errors.length ? `・エラー ${errors.length}` : ''),
    );
  }
  if (errors.length) process.exitCode = 1;
}

main().catch((e) => {
  log(`FATAL ${e.message}`);
  notify('Kindle 同期', `失敗: ${e.message.slice(0, 120)}`);
  process.exitCode = 1;
});
