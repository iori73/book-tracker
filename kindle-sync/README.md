# kindle-sync — Notion「Books」に持っている本を全部届ける

ポートフォリオの読書の庭は Notion の Books DB しか描かない。ここはその DB を
持っている本と揃えておく仕組み。どの経路も **追加と更新だけ**（削除・アーカイブはしない）。

| 経路 | どこで | 何を |
|---|---|---|
| Kindle（購入・サンプル） | Mac、毎日 21:30（launchd） | `sync.mjs --apply` |
| 物理本（Gmail の購入メール） | Google Apps Script が Notion「Books 受信箱」へ写す → クラウド定期タスクが登録 | `../apps-script/gmail-books-inbox.gs`, `../routines/gmail-physical-books.md` |
| 物理本（直接） | 手元 / チャット「この本を登録して」 | `add-book.mjs` |
| 除外（贈り物・大学指定など） | Notion ページ「Books 除外リスト」 | 全経路が読む |

## 初回だけ

1. Notion のトークンをキーチェーンへ（値はリポジトリにもログにも出ない）:
   `security add-generic-password -s book-tracker-notion -a notion -w`
   （インテグレーションに Books DB と除外リストのページを共有しておく）
2. `npm install`
3. Amazon に自分でログイン（パスワードはスクリプトに渡らない）: `npm run login`
4. 確認: `npm run sync -- --debug`（dry run。何も書かない）
5. 反映: `npm run sync -- --apply`、続けて `./launchd/install.sh`

除外リストのページ ID は `BOOKS_SKIP_PAGE_ID` か `lib/config.mjs` の `skipListPageId`。

## Kindle の判定（`lib/plan.mjs`）

- 情報源: Amazon クラウド（read.amazon.co.jp、iPhone 分も入る）＋ Mac の Kindle DB
  （`ZRAWBOOKTYPE` 10=購入, 11=サンプル, 13=個人ドキュメント, 16=辞書。13/16 は無視）
- 照合: ASIN → 書名（全角半角・括弧・「...」切れ・副題・軽い誤字を吸収）
- 新規: 購入は `Kindle`、サンプルは `Kindle サンプル`。開いて 14 日以内なら Reading、
  購入で 99% 以上なら Read、途中で止まっていれば Paused、それ以外 To Read
- 既存: サンプルを買ったら `Kindle サンプル` → `Kindle`。空の Amazon URL・著者を補う。
  進捗 % はクラウドの値だけを書く。Status は To Read/Paused → Reading の一方向のみ
- 物理・Audible・Kindle で持っている行にはサンプル印を付けない
- 1 回に作るページは 20 件まで（`--max-create N`）。超えた分は次回へ

## 直接登録

```
node add-book.mjs "書名" --acquired 2026-12-20          # dry run
node add-book.mjs "書名" --acquired 2026-12-20 --apply  # 反映
```

既にある本は重複させず、`物理` と空の取得日だけ足す。除外リストの本は `--force` なしでは登録しない。

## テスト

`npm test`
