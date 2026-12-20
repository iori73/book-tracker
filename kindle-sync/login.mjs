#!/usr/bin/env node
// Opens the sync's own browser profile on read.amazon.co.jp so the owner can
// sign in by hand (password, 2FA). Close the window when the library shows.
// The session is kept in ~/Library/Application Support/book-tracker/.
import { config } from './lib/config.mjs';
import { openProfile } from './lib/kindle-cloud.mjs';

const ctx = await openProfile({ headless: false });
const page = ctx.pages()[0] ?? (await ctx.newPage());
await page.goto(`${config.amazonReadOrigin}/kindle-library`);
console.log('ブラウザで Amazon にログインし、ライブラリが表示されたらウィンドウを閉じてください。');
await new Promise((resolve) => ctx.on('close', resolve));
console.log('保存しました。確認: npm run sync -- --no-local');
