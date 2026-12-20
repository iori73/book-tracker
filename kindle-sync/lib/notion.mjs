// Minimal Notion REST client (built-in fetch, no SDK).
import { config, notionToken } from './config.mjs';
import { asinFromUrl } from './match.mjs';

const API = 'https://api.notion.com/v1';
const VERSION = '2022-06-28';

async function call(method, path, body, token) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(API + path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Notion-Version': VERSION,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429 && attempt < 5) {
      const wait = Number(res.headers.get('retry-after') ?? 1) * 1000;
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    const json = await res.json();
    if (!res.ok) throw new Error(`Notion ${method} ${path}: ${res.status} ${json.message ?? ''}`);
    return json;
  }
}

const plain = (rich = []) => rich.map((t) => t.plain_text).join('');

/** One Books row, flattened to what the sync needs. */
export function toBook(page) {
  const p = page.properties;
  const amazonUrl = p['Amazon URL']?.url ?? '';
  return {
    id: page.id,
    name: plain(p.Name?.title),
    author: plain(p.Author?.rich_text),
    status: p.Status?.status?.name ?? null,
    formats: (p.Format?.multi_select ?? []).map((o) => o.name),
    amazonUrl,
    asin: asinFromUrl(amazonUrl),
    kindlePercent: p['Kindle Progress Percent']?.number ?? null,
    acquired: p.Acquired?.date?.start ?? null,
  };
}

export class Notion {
  constructor(token = notionToken()) {
    this.token = token;
  }

  async allBooks() {
    const out = [];
    let cursor;
    do {
      const res = await call(
        'POST',
        `/databases/${config.booksDatabaseId}/query`,
        { page_size: 100, start_cursor: cursor },
        this.token,
      );
      out.push(...res.results.map(toBook));
      cursor = res.has_more ? res.next_cursor : undefined;
    } while (cursor);
    return out;
  }

  /** Skip list: every bullet / numbered / to-do line on the skip page. */
  async skipList() {
    if (!config.skipListPageId) return [];
    const lines = [];
    let cursor;
    do {
      const qs = cursor ? `?start_cursor=${cursor}` : '';
      const res = await call('GET', `/blocks/${config.skipListPageId}/children${qs}`, null, this.token);
      for (const b of res.results) {
        if (!['bulleted_list_item', 'numbered_list_item', 'to_do'].includes(b.type)) continue;
        const rich = b[b.type]?.rich_text;
        if (rich) {
          const text = plain(rich).trim();
          if (text) lines.push(text);
        }
      }
      cursor = res.has_more ? res.next_cursor : undefined;
    } while (cursor);
    return lines;
  }

  async create(properties) {
    return call(
      'POST',
      '/pages',
      { parent: { database_id: config.booksDatabaseId }, properties },
      this.token,
    );
  }

  async update(pageId, properties) {
    return call('PATCH', `/pages/${pageId}`, { properties }, this.token);
  }
}

// ---- property builders -------------------------------------------------
export const prop = {
  title: (s) => ({ title: [{ text: { content: s.slice(0, 2000) } }] }),
  text: (s) => ({ rich_text: s ? [{ text: { content: s.slice(0, 2000) } }] : [] }),
  status: (name) => ({ status: { name } }),
  multi: (names) => ({ multi_select: names.map((name) => ({ name })) }),
  url: (u) => ({ url: u || null }),
  number: (n) => ({ number: n }),
  date: (iso) => ({ date: iso ? { start: iso } : null }),
};
