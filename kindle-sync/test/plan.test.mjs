import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeItems, plan } from '../lib/plan.mjs';
import { config } from '../lib/config.mjs';
config.createSamples = 'all';
config.excludeTitles = [];
import { asinFromUrl, cleanTitle, findBook, isSkipped, titleKey } from '../lib/match.mjs';

const NOW = Date.parse('2026-12-20T12:00:00Z');
const daysAgo = (n) => new Date(NOW - n * 86400_000);
const book = (o) => ({ id: 'p', name: '', author: '', status: 'To Read', formats: [], amazonUrl: '', asin: '', kindlePercent: null, ...o });
const item = (o) => ({ source: 'local', asin: 'B000000000', title: '', authors: [], sample: false, opened: false, percent: null, localPercent: null, lastOpened: null, ...o });

test('asin and title helpers', () => {
  assert.equal(asinFromUrl('https://www.amazon.co.jp/gp/product/B0CWT9WV5Z/ref=x'), 'B0CWT9WV5Z');
  assert.equal(asinFromUrl('https://read.amazon.co.jp/?asin=B07DRD329N'), 'B07DRD329N');
  assert.equal(cleanTitle('魚の文化史 (講談社学術文庫) (Japanese Edition)'), '魚の文化史 (講談社学術文庫)');
  assert.equal(titleKey('日本・中国の文様事典 みみずく アート シリーズ (Japanese Edition)'), titleKey('日本・中国の文様事典 みみずく アート シリーズ'));
});

test('truncated Notion titles match, editions do not', () => {
  const books = [book({ name: '植物はそこまで知っている 感覚に満ちた世界に生きる植物たち (河出文庫) (Japan...' }), book({ name: '入社1年目の教科書 ワークブック' })];
  assert.ok(findBook(books, { title: '植物はそこまで知っている 感覚に満ちた世界に生きる植物たち (河出文庫) (Japanese Edition)' }));
  assert.equal(findBook(books, { title: '入社１年目の教科書 (Japanese Edition)' }), null);
});

test('new bought and sample books', () => {
  const r = plan({
    books: [],
    now: NOW,
    items: [
      item({ asin: 'B0DPFV8C61', title: '日本動物民俗誌 (講談社学術文庫) (Japanese Edition)' }),
      item({ asin: 'B07D3BYZWM', title: 'Seaweed: A Global History (Edible)', sample: true, opened: true, lastOpened: daysAgo(2) }),
      item({ asin: 'B07QLM9MNV', title: '君に友だちはいらない (Japanese Edition)', sample: true }),
    ],
  });
  const by = Object.fromEntries(r.creates.map((c) => [c.props.name, c.props]));
  assert.deepEqual(by['日本動物民俗誌 (講談社学術文庫)'].formats, ['Kindle']);
  assert.equal(by['日本動物民俗誌 (講談社学術文庫)'].status, 'To Read');
  assert.deepEqual(by['Seaweed: A Global History (Edible)'].formats, ['Kindle サンプル']);
  assert.equal(by['Seaweed: A Global History (Edible)'].status, 'Reading');
  assert.equal(by['君に友だちはいらない'].status, 'To Read');
});

test('buying a sample switches the format, keeps other formats', () => {
  const r = plan({
    now: NOW,
    books: [book({ name: 'Slime', formats: ['Audible', 'Kindle サンプル'] })],
    items: [item({ asin: 'B0AAAAAAAA', title: 'Slime' })],
  });
  assert.deepEqual(r.updates[0].changes.formats, ['Audible', 'Kindle']);
});

test('progress: cloud percent updates, status only moves forward', () => {
  const r = plan({
    now: NOW,
    books: [
      book({ id: 'a', name: 'A', asin: 'B0AAAAAAAA', status: 'To Read', kindlePercent: 3, formats: ['Kindle'], amazonUrl: 'x' }),
      book({ id: 'b', name: 'B', asin: 'B0BBBBBBBB', status: 'Read', kindlePercent: 90, formats: ['Kindle'], amazonUrl: 'x' }),
    ],
    items: [
      item({ source: 'cloud', asin: 'B0AAAAAAAA', title: 'A', percent: 20, opened: true }),
      item({ source: 'cloud', asin: 'B0BBBBBBBB', title: 'B', percent: 95, opened: true }),
    ],
  });
  const a = r.updates.find((u) => u.book.name === 'A').changes;
  assert.equal(a.percent, 20);
  assert.equal(a.status, 'Reading');
  const b = r.updates.find((u) => u.book.name === 'B').changes;
  assert.equal(b.percent, 95);
  assert.equal(b.status, undefined);
});

test('skip list by title with a note, and by ASIN', () => {
  const skip = ['ドラえもん 一年生 — 姪への贈り物', 'B07QLM9MNV'];
  assert.ok(isSkipped(skip, { title: 'ドラえもん一年生', asin: '' }));
  assert.ok(isSkipped(skip, { title: 'whatever', asin: 'B07QLM9MNV' }));
  assert.ok(!isSkipped(skip, { title: '魚の文化史', asin: 'B01ASIWY9I' }));
});

test('merge: bought beats sample, cloud percent wins over local', () => {
  const m = mergeItems(
    [item({ source: 'cloud', asin: 'B0AAAAAAAA', title: 'A', percent: 40, authors: ['著者'] })],
    [
      item({ asin: 'B0AAAAAAAA', title: 'A', percent: 10, lastOpened: daysAgo(1), sample: true }),
    ],
  );
  assert.equal(m.length, 1);
  assert.equal(m[0].sample, false);
  assert.equal(m[0].percent, 40);
  assert.deepEqual(m[0].authors, ['著者']);
});

test('create cap defers the rest', () => {
  const items = Array.from({ length: 25 }, (_, i) => item({ asin: `B0${String(i).padStart(8, '0')}`, title: `本${i}番` }));
  const r = plan({ books: [], items, now: NOW });
  assert.equal(r.creates.length, 20);
  assert.equal(r.deferred.length, 5);
});

test('no sample marker on a row that is already owned', () => {
  const r = plan({
    now: NOW,
    books: [book({ id: 'n', name: 'ノンデザイナーズ・デザインブック [第4版]', formats: ['物理'], amazonUrl: 'x' })],
    items: [item({ asin: 'B0CCCCCCCC', title: 'ノンデザイナーズ・デザインブック [第4版]', sample: true })],
  });
  assert.equal(r.updates.length, 0);
  assert.equal(r.creates.length, 0);
});

test('samples mode "opened" skips unread samples', () => {
  config.createSamples = 'opened';
  const r = plan({ books: [], now: NOW, items: [item({ asin: 'B0DDDDDDDD', title: '未読サンプル', sample: true })] });
  config.createSamples = 'all';
  assert.equal(r.creates.length, 0);
});
