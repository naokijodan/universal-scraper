// checkViewed（巡回君からの閲覧記録の問い合わせ）の確認: node --test tests/check_viewed_validation.test.js
// background.js の巡回君の部分と michatta/background.js を、偽の chrome・IndexedDB の上でそのまま動かす
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

// 何を呼んでも失敗しない偽物
const stub = () => new Proxy(function () {}, {
  get: (t, k) => (k === 'then' ? undefined : stub()),
  apply: () => undefined
});

function load({ records = {}, legacy = {}, dbExists = true } = {}) {
  const writes = [];
  const opened = [];
  const database = {
    transaction: (name, mode) => {
      if (mode === 'readwrite') writes.push(name);
      return {
        objectStore: () => ({
          get: (id) => {
            const req = {};
            queueMicrotask(() => {
              req.result = Object.hasOwn(records, id) ? { id, timestamp: records[id] } : undefined;
              req.onsuccess();
            });
            return req;
          }
        })
      };
    }
  };
  const indexedDB = {
    databases: async () => (dbExists ? [{ name: 'MichattaKunDB' }] : []),
    open: () => {
      opened.push(1);
      const req = {};
      queueMicrotask(() => { req.result = database; req.onsuccess(); });
      return req;
    }
  };
  const chrome = {
    runtime: stub(),
    tabs: stub(),
    alarms: stub(),
    storage: {
      onChanged: stub(),
      sync: { get: async () => ({ enableMichatta: false }) },
      local: {
        get: async () => ({ mercari_viewed_items: legacy }),
        set: () => writes.push('local')
      }
    }
  };
  const ctx = vm.createContext({ chrome, indexedDB, console: { log() {}, warn() {}, error() {} }, self: stub(), setTimeout, clearTimeout, queueMicrotask });
  vm.runInContext(read('michatta/background.js'), ctx);
  const bg = read('background.js');
  const start = bg.indexOf('const JUNKAI_EXTENSION_ID');
  assert.ok(start > 0);
  vm.runInContext(bg.slice(start), ctx);
  const ask = async (ids) => {
    ctx.__req = { action: 'checkViewed', ids };
    // vm の中の配列・オブジェクトを外の形にそろえる
    return JSON.parse(JSON.stringify(await vm.runInContext('junkaiHandleExternal(__req)', ctx)));
  };
  return { ask, writes, opened };
}

// サイトごとのキー（extractItemId が作る形）
const KEYS = [
  'm12345678901',
  'abc123DEF456',
  'shop_2JGzyXfMDdp7UsmRSiCHvq',
  'paypay_z491889774',
  'yahoo_x1234567890',
  'hardoff_1234567',
  'rakuten_shop-name/item_code.01',
  'yshopping_store-id_prod_123-a.b',
  'amazon_B08N5WRWNW',
  'ebay_123456789012'
];

test('各サイトのキーを受け付け、記録のあるものだけ返す', async () => {
  const records = Object.fromEntries(KEYS.map((k) => [k, 1]));
  const { ask, writes } = load({ records });
  assert.deepStrictEqual(await ask([...KEYS, 'yahoo_none', 'rakuten_a/b']), { ok: true, viewed: KEYS });
  assert.deepStrictEqual(writes, []);
});

test('旧キー mercari_viewed_items からも各サイトのキーが引ける', async () => {
  const { ask } = load({ legacy: Object.fromEntries(KEYS.map((k) => [k, 1])), dbExists: false });
  assert.deepStrictEqual(await ask(KEYS), { ok: true, viewed: KEYS });
});

test('DB が無いときは開かない（作らない）', async () => {
  const { ask, opened } = load({ dbExists: false });
  assert.deepStrictEqual(await ask(KEYS), { ok: true, viewed: [] });
  assert.strictEqual(opened.length, 0);
});

test('英数字だけのIDは従来どおり', async () => {
  const { ask } = load({ records: { m111: 1 } });
  assert.deepStrictEqual(await ask(['m111', 'm222']), { ok: true, viewed: ['m111'] });
  assert.deepStrictEqual(await ask([]), { ok: true, viewed: [] });
});

test('不正なIDは全体を断る', async () => {
  const { ask } = load();
  const bad = [
    1, null, undefined, {}, ['m1'], '',
    'a b', 'a"b', "a'b", '<a>', 'a\n', 'a%20b', 'a?b', 'a#b', 'あ',
    'rakuten_a/../b', 'yshopping_a..b', '..',
    'a/b', 'a-b', 'a_b', '__proto__', 'unknown_abc',
    'shop_', 'shop_a/b', 'hardoff_abc', 'ebay_abc', 'amazon_short', 'yshopping_a/b', 'rakuten_',
    'a'.repeat(301), 'rakuten_' + 'a'.repeat(293)
  ];
  for (const x of bad) {
    const r = await ask(['m111', x]);
    assert.strictEqual(r.ok, false, JSON.stringify(x));
  }
});

test('長さと件数の上限', async () => {
  const { ask } = load();
  assert.strictEqual((await ask(['a'.repeat(300)])).ok, true);
  assert.strictEqual((await ask(['rakuten_' + 'a'.repeat(292)])).ok, true);
  assert.strictEqual((await ask(Array(500).fill('m1'))).ok, true);
  assert.strictEqual((await ask(Array(501).fill('m1'))).ok, false);
  assert.strictEqual((await ask('m1')).ok, false);
  assert.strictEqual((await ask(undefined)).ok, false);
});
