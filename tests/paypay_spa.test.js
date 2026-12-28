// PayPayフリマの画面内移動まわり: node --test tests/paypay_spa.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const src = read('content.js');
const block = src.slice(src.indexOf('// >>> paypay-pure'), src.indexOf('// <<< paypay-pure'));
const { _paypayItemId: idOf, _paypayReady: ready, _makeSendOnce: makeOnce } = new Function(block + '; return { _paypayItemId, _paypayReady, _makeSendOnce };')();

const URL_OF = (id) => 'https://paypayfleamarket.yahoo.co.jp/item/' + id;

test('商品ページのパスだけから商品IDを出す', () => {
  assert.equal(idOf('/item/z123'), 'z123');
  assert.equal(idOf('/item/g9abc/'), 'g9abc');
  for (const p of ['/item/z123/question', '/item/z123/negotiate', '/search/abc', '/', '/item/123', '/user/p1']) assert.equal(idOf(p), '', p);
});

test('表示がその商品に切り替わったときだけ準備完了', () => {
  assert.equal(ready('z2', 'z2', '名前', URL_OF('z2'), 'z2'), true);
  assert.equal(ready('z2', 'z2', '名前', URL_OF('z2'), ''), true);
  assert.equal(ready('z2', 'z2', '名前', '', ' z2 '), true);
  assert.equal(ready('z2', 'z2', '', URL_OF('z2'), 'z2'), false); // 見出しなし
  assert.equal(ready('z2', 'z1', '名前', URL_OF('z2'), 'z2'), false); // URLがまだ前の商品
  assert.equal(ready('z2', 'z2', '名前', '', ''), false); // 根拠なし
  assert.equal(ready('z2', 'z2', '名前', URL_OF('z1'), 'z2'), false); // 片方が別の商品
  assert.equal(ready('z2', 'z2', '名前', URL_OF('z2'), 'z1'), false);
  assert.equal(ready('z2', 'z2', '名前', URL_OF('z22'), ''), false);
});

const runBridge = (pathname, props, altProps) => {
  const table = { __reactFiber$x: { memoizedProps: {}, return: { memoizedProps: props, alternate: altProps ? { memoizedProps: altProps } : null, return: null } } };
  const dataset = {};
  const ctx = {
    location: { pathname, href: 'https://paypayfleamarket.yahoo.co.jp' + pathname },
    document: { documentElement: { dataset }, querySelector: () => table },
    window: { addEventListener() {} },
    setTimeout: () => 0, clearTimeout() {}
  };
  vm.runInNewContext(read('page-data-bridge-paypay.js'), ctx);
  return dataset.usPaypayItem ? JSON.parse(dataset.usPaypayItem) : null;
};

test('橋渡しはURLのIDと同じ商品だけを書く', () => {
  const item = { id: 'z2', createDate: '2026-12-21T17:21:38+09:00', updateDate: '2026-12-22T00:00:00+09:00', seller: { rating: { total: 10, goodRatio: 90 } } };
  const got = runBridge('/item/z2', { item });
  assert.equal(got.createDate, item.createDate);
  assert.deepEqual(got.rating, { total: 10, goodRatio: 90 });
  assert.equal(runBridge('/item/z3', { item }), null);
  assert.equal(runBridge('/item/z2', { item: { ...item, id: 'z1' } }, { item }).id, 'z2'); // alternate 側にある
  assert.equal(runBridge('/item/z3', { item: { ...item, id: 'z1' } }, { item }), null);
  assert.equal(runBridge('/item/z2/question', { item }), null);
  assert.equal(runBridge('/item/z2', { store: { getState: () => ({ itemsState: { items: { item } } }) } }).id, 'z2');
});

test('送信は1つずつ。終われば次を送れる（失敗・中止のあとも）', async () => {
  const once = makeOnce();
  let sent = 0, release;
  const wait = new Promise((r) => { release = r; });
  const first = once(async () => { await wait; sent++; });
  once(async () => { sent++; });
  once(async () => { sent++; });
  release(); await first;
  assert.equal(sent, 1);
  await once(async () => { sent++; });
  await once(async () => false); // 中止
  await assert.rejects(once(async () => { throw new Error('x'); }));
  await once(async () => { sent++; });
  assert.equal(sent, 3);
});
test('待っていた入力欄が消えたときは次を通す', async () => {
  let stale = false, sent = 0;
  const once = makeOnce(() => stale);
  once(() => new Promise(() => {}));
  await once(async () => { sent++; });
  stale = true;
  await once(async () => { sent++; });
  assert.equal(sent, 1);
});

test('最初から古い待ち状態が残っていても、続けて押した分は1回だけ実行し、残りは知らせる', async () => {
  let flag = true, runs = 0, notices = 0, release;
  const gate = new Promise((r) => { release = r; });
  const once = makeOnce(() => { if (!flag) return false; flag = false; return true; }, () => { notices++; });
  const job = async () => { runs++; await gate; };
  const all = [once(job), once(job), once(job)];
  release();
  await Promise.all(all);
  assert.equal(runs, 1);
  assert.equal(notices, 2);
  await once(job);
  assert.equal(runs, 2);
});
