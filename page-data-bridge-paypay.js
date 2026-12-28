// page-data-bridge-paypay.js — MAIN world で PayPayフリマ商品ページの React ツリーから
// 出品日時・更新日時・出品者評価（total / goodRatio）を読み取り、
// document.documentElement.dataset.usPaypayItem（JSON文字列）として ISOLATED world の content.js に渡す。
// 画面内の移動では __NEXT_DATA__ が更新されないため。ネットワークアクセスなし・例外は外に出さない。
(function() {
  'use strict';

  const ATTR = 'usPaypayItem';
  const POLL_MS = 250;
  const POLL_MAX_MS = 20000;
  let _timer = null;
  let _gen = 0; // 開始ごとに増やし、古いポーリングを無効化する

  const getUrlId = () => {
    const m = location.pathname.match(/^\/item\/([a-zA-Z][0-9a-zA-Z]+)\/?$/);
    return m ? m[1] : '';
  };

  const isItemObj = (o, id) => !!o && typeof o === 'object' && o.id === id && typeof o.createDate === 'string';

  // 商品の表から React のノードをたどり、URLのIDと同じ商品オブジェクトだけを返す。
  // 評価まで持つ物を優先し、無ければ日時だけの物を返す
  const findItem = (id) => {
    const el = document.querySelector('table.ItemTable__Component');
    if (!el) return null;
    const fk = Object.keys(el).find(k => k.indexOf('__reactFiber') === 0);
    if (!fk) return null;
    let fiber = el[fk];
    let guard = 0;
    let first = null;
    while (fiber && guard++ < 100) {
      // DOM が持つノードは1つ前の描画の物のことがあるので、もう片方（alternate）も見る（ID一致は変わらず必須）
      for (const f of [fiber, fiber.alternate]) {
        const props = f && f.memoizedProps;
        if (!props || typeof props !== 'object') continue;
        const candidates = [props.item];
        try { candidates.push(props.store && props.store.getState().itemsState.items.item); } catch (e) {}
        for (const c of candidates) {
          if (!isItemObj(c, id)) continue;
          if (c.seller && c.seller.rating) return c;
          first = first || c;
        }
      }
      fiber = fiber.return;
    }
    return first;
  };

  const clear = () => {
    try { delete document.documentElement.dataset[ATTR]; } catch (e) {}
  };

  const num = (v) => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : null);

  const tryOnce = (id) => {
    try {
      const item = findItem(id);
      if (!item) return 0;
      const r = item.seller && item.seller.rating;
      const rating = (r && num(r.total) !== null && num(r.goodRatio) !== null)
        ? { total: r.total, goodRatio: r.goodRatio } : null;
      document.documentElement.dataset[ATTR] = JSON.stringify({
        id: id,
        createDate: item.createDate,
        updateDate: typeof item.updateDate === 'string' ? item.updateDate : null,
        rating: rating,
        url: location.href
      });
      return rating ? 2 : 1;
    } catch (e) {
      return 0;
    }
  };

  const start = () => {
    try {
      _gen++;
      const gen = _gen;
      if (_timer) { clearTimeout(_timer); _timer = null; }
      clear();
      const id = getUrlId();
      if (!id) return;
      const t0 = Date.now();
      let extra = 0;
      const tick = () => {
        if (gen !== _gen) return;
        const st = tryOnce(id); // 0=未検出, 1=評価なしで書込済み, 2=評価ありで書込済み
        if (st === 2) { _timer = null; return; }
        // 評価が未取得なら約3秒だけ追加で待って書き直す
        if (st === 1 && ++extra > 12) { _timer = null; return; }
        if (Date.now() - t0 >= POLL_MAX_MS) { _timer = null; return; }
        _timer = setTimeout(tick, POLL_MS);
      };
      tick();
    } catch (e) {}
  };

  try {
    window.addEventListener('us-url-change', () => { setTimeout(start, 0); });
    window.addEventListener('popstate', () => { setTimeout(start, 0); });
    start();
  } catch (e) {}
})();
