// Shared settings. Nothing secret lives here: the Notion token is read from
// the macOS Keychain (or NOTION_TOKEN) at run time, never from the repo.
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const home = os.homedir();

export const config = {
  // Notion "Books" database (the portfolio's reading garden reads this one).
  booksDatabaseId: process.env.BOOKS_DATABASE_ID ?? '755779f0860541a79a34c0452d8f0f46',
  // A plain Notion page whose bullet list is the skip list (gifts, course books…).
  // Both this script and the Gmail cloud task read it. Set after the page exists.
  skipListPageId: process.env.BOOKS_SKIP_PAGE_ID ?? '',

  keychainService: 'book-tracker-notion',

  kindleDb: path.join(
    home,
    'Library/Containers/com.amazon.Lassen/Data/Library/Protected/BookData.sqlite',
  ),
  amazonProfileDir: path.join(home, 'Library/Application Support/book-tracker/amazon-profile'),
  amazonReadOrigin: 'https://read.amazon.co.jp',
  stateDir: path.join(home, 'Library/Application Support/book-tracker'),
  logDir: path.join(home, 'Library/Logs/book-tracker'),

  // Safety rails for unattended runs.
  maxCreatesPerRun: Number(process.env.MAX_CREATES ?? 20),
  // A local "last opened" newer than this counts as "reading now".
  recentDays: 14,
};

export const FORMAT_KINDLE = 'Kindle';
export const FORMAT_SAMPLE = 'Kindle サンプル';
export const FORMAT_PHYSICAL = '物理';

export function notionToken() {
  if (process.env.NOTION_TOKEN) return process.env.NOTION_TOKEN;
  try {
    return execFileSync(
      'security',
      ['find-generic-password', '-s', config.keychainService, '-w'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim();
  } catch {
    throw new Error(
      `Notion token not found. Store it once with:\n  security add-generic-password -s ${config.keychainService} -a notion -w`,
    );
  }
}
