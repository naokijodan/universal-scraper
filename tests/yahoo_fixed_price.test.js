// ヤフオクの形式の判定（巡回君用）: node --test tests/yahoo_fixed_price.test.js
const test = require('node:test');
const assert = require('node:assert');
const S = require('../junkai-site.js');

const ID = 'f1257416569';
const P = '/jp/auction/' + ID;
const fmt = (item, buttons, path) => S.fmtInfo('yahuoku', {
  querySelectorAll: () => buttons.map((t) => ({ textContent: t })),
  getElementById: () => ({ textContent: JSON.stringify({ props: { pageProps: { initialState: { item: { detail: { item } } } } } }) })
}, path || P);
// 2026-12-25 に実ページで読んだ値
const store = { auctionId: ID, isStore: true, price: 39500, bidorbuy: 39500, taxinPrice: 43450, taxinBidorbuy: 43450, status: 'open' };
const but = (o) => Object.assign({}, store, o);

test('ストアの定額商品（購入手続きへだけ）は固定価格', () => {
  assert.deepEqual(fmt(store, ['購入手続きへ']), { fmt: 'fixed', detail: '定額（購入手続きへ）' });
});
test('入札できる物・即決価格の無い物・価格が違う物・終わった物・別の商品は、購入手続きへ があっても固定価格にしない', () => {
  assert.equal(fmt(store, ['購入手続きへ', '入札する']).fmt, 'unknown');
  assert.equal(fmt(but({ bidorbuy: undefined }), ['購入手続きへ']).fmt, 'unknown');
  assert.equal(fmt(but({ bidorbuy: 0, price: 0 }), ['購入手続きへ']).fmt, 'unknown');
  assert.equal(fmt(but({ price: 1000 }), ['購入手続きへ']).fmt, 'unknown');
  assert.equal(fmt(but({ status: 'closed' }), ['購入手続きへ']).fmt, 'unknown');
  assert.equal(fmt(but({ status: undefined }), ['購入手続きへ']).fmt, 'unknown');
  assert.equal(fmt(store, ['購入手続きへ'], '/jp/auction/x1').fmt, 'unknown');
  assert.equal(fmt(store, []).fmt, 'unknown');
});
test('今までの判定は変わらない', () => {
  assert.deepEqual(fmt(but({}), ['今すぐ落札']), { fmt: 'fixed', detail: '即決のみ' });
  assert.match(fmt(but({ price: 1500 }), ['今すぐ落札', '入札する']).detail, /入札あり・即決あり/);
  assert.equal(fmt(but({ bidorbuy: undefined }), ['入札する']).fmt, 'auction');
});
