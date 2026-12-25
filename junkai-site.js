// とりこみ君 junkai-site.js
// 巡回君（別の拡張機能）の依頼で使う、サイトごとの判定（商品ID・形式・出品者ID）だけをまとめた物。
// 普段の利用者の動作は変えない（content.js の巡回君用の関数 _junkai* からだけ呼ばれる）。
// DOM は引数 doc（document 相当）で受け取るので、node:test でも動かせる。
// 形はすべて 2026-12-17 に内蔵ブラウザで実測した物だけ。実測できなかった形は 'unknown'・空にして、送らない側に倒す。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.JunkaiSite = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 巡回君の中継を許すタブのURL（商品ページ）。メルカリ以外は、とりこみ君が対応して host 権限を持つサイトだけ
  const RELAY_URL_RE = /^https:\/\/(?:jp\.mercari\.com|paypayfleamarket\.yahoo\.co\.jp|auctions\.yahoo\.co\.jp|page\.auctions\.yahoo\.co\.jp|item\.fril\.jp|netmall\.hardoff\.co\.jp|item\.rakuten\.co\.jp|store\.shopping\.yahoo\.co\.jp)\//;

  const last = (pathname) => String(pathname || '').split('/').filter(Boolean).pop() || '';

  // 商品ページのパス（pathname）から商品IDを出す。メルカリ以外の6サイト（content.js の currentSite の名前）。違う形なら ''
  //   paypayfurima: /item/<ID>   yahuoku: /jp/auction/<ID>   rakuma: item.fril.jp/<ID>   hardoff: /product/<数字>/
  //   rakuten: /<店>/<商品コード>/   yahooshopping: /<店>/<商品コード>.html（/products/ の形は未実測なので ''）
  function idFromPath(site, pathname) {
    const p = String(pathname || '');
    let m;
    if (site === 'paypayfurima') { m = p.match(/^\/item\/([A-Za-z0-9]+)\/?$/); return m ? m[1] : ''; }
    if (site === 'yahuoku') { m = p.match(/\/auction\/([A-Za-z0-9]+)\/?$/); return m ? m[1] : ''; }
    if (site === 'rakuma') { m = p.match(/^\/([A-Za-z0-9]+)\/?$/); return m ? m[1] : ''; }
    if (site === 'hardoff') { m = p.match(/^\/product\/(\d+)\/?$/); return m ? m[1] : ''; }
    if (site === 'rakuten') { m = p.match(/^\/([^/]+)\/([^/]+)\/?$/); return m ? m[1] + '/' + m[2] : ''; }
    if (site === 'yahooshopping') { m = p.match(/^\/([^/]+)\/([^/]+)\.html$/); return m ? m[1] + '/' + m[2] : ''; }
    return '';
  }

  // とりこみ君の data.url から商品IDを出す。paypay・yahuoku・rakuma・hardoff は ID そのもの、rakuten・yahooshopping は URL（クエリ付き）
  function idFromData(site, dataUrl) {
    const u = String(dataUrl === null || dataUrl === undefined ? '' : dataUrl).trim();
    if (!u) return '';
    if (site === 'rakuten' || site === 'yahooshopping') {
      try { return idFromPath(site, new URL(u).pathname); } catch (e) { return ''; }
    }
    return u;
  }

  // 商品ページのIDとデータのIDが一致するか（別商品の混入を防ぐ。メルカリの _mercariDataMatchesPage と同じ種類の検査）。読めなければ false
  function dataMatchesPage(site, pathname, data) {
    const pid = idFromPath(site, pathname);
    const did = idFromData(site, data && data.url);
    return !!pid && !!did && pid.toLowerCase() === did.toLowerCase();
  }

  const btnTexts = (doc) => Array.from(doc.querySelectorAll('button,a,input[type=submit]')).map((b) => String((b.textContent || b.value || '')).replace(/\s+/g, ' ').trim());

  // 形式（fixed／auction／unknown）と細目。確実に読めた物だけ fixed。迷う物は unknown（送らない）
  //   paypayfurima: 「購入手続きへ」のボタン（Yahoo!フリマに入札の形式は無い）
  //   yahuoku: __NEXT_DATA__ の item の auctionId がページのIDと同じで、
  //     即決価格（bidorbuy > 0）と「今すぐ落札」のボタンが両方ある → fixed（細目: 即決のみ＝入札ボタンなし／入札あり・即決あり）
  //     ストアの定額商品（2026-12-25 実測 f1257416569。画面に「即決」の文字が無く、ボタンは「購入手続きへ」だけ）:
  //       即決価格があり、今の価格と同じで、入札のボタンが無く、出品中（status が open） → fixed（細目: 定額）。落札した後の「購入手続きへ」は出品中でないので通らない
  //     即決価格もボタンも無く「入札する」だけ → auction。それ以外の組み合わせ → unknown
  //   rakuma: 「購入に進む」  hardoff: 「カートに入れる」  rakuten: 「かごに追加」  yahooshopping: 「カートに入れる」
  function fmtInfo(site, doc, pathname) {
    const texts = btnTexts(doc);
    const has = (t) => texts.indexOf(t) >= 0;
    if (site === 'paypayfurima') return has('購入手続きへ') ? { fmt: 'fixed', detail: '' } : { fmt: 'unknown', detail: '' };
    if (site === 'rakuma') return has('購入に進む') ? { fmt: 'fixed', detail: '' } : { fmt: 'unknown', detail: '' };
    if (site === 'hardoff') return has('カートに入れる') ? { fmt: 'fixed', detail: '' } : { fmt: 'unknown', detail: '' };
    if (site === 'rakuten') return has('かごに追加') ? { fmt: 'fixed', detail: '' } : { fmt: 'unknown', detail: '' };
    if (site === 'yahooshopping') return has('カートに入れる') ? { fmt: 'fixed', detail: '' } : { fmt: 'unknown', detail: '' };
    if (site === 'yahuoku') {
      let it = null;
      try {
        const el = doc.getElementById('__NEXT_DATA__');
        const j = JSON.parse(el.textContent);
        it = j.props.pageProps.initialState.item.detail.item;
      } catch (e) { return { fmt: 'unknown', detail: '' }; }
      const pid = idFromPath('yahuoku', pathname);
      if (!it || !pid || String(it.auctionId || '').toLowerCase() !== pid.toLowerCase()) return { fmt: 'unknown', detail: '' };
      const buyNow = typeof it.bidorbuy === 'number' && it.bidorbuy > 0;
      const buyBtn = has('今すぐ落札');
      const bidBtn = has('入札する');
      if (buyNow && buyBtn) return { fmt: 'fixed', detail: bidBtn ? '入札あり・即決あり（今すぐ落札で購入）' : '即決のみ' };
      if (buyNow && !bidBtn && has('購入手続きへ') && it.price === it.bidorbuy && it.status === 'open') return { fmt: 'fixed', detail: '定額（購入手続きへ）' };
      if (!buyNow && !buyBtn && bidBtn) return { fmt: 'auction', detail: '入札のみ（即決価格なし）' };
      return { fmt: 'unknown', detail: '' };
    }
    return { fmt: 'unknown', detail: '' };
  }

  const idOfHref = (href) => String(href || '').split('?')[0].split('#')[0].split('/').filter(Boolean).pop() || '';

  // 出品者ID。商品ページの出品者リンクのIDと、とりこみ君が読んだ data.seller を突き合わせる。
  //   リンクのIDがすべて data.seller と一致したときだけ primaryId にする。食い違い・リンクなし・出品者が読めないときは primaryId を空にする。
  //   allIds は禁止・保留リストの照合用（読めたID全部。data.seller の文字も含める）
  //   paypayfurima: a[href*="/user/"]（商品ページに1つ） → 出品者ID（例 p12654892）
  //   yahuoku: a[href*="auctions.yahoo.co.jp/seller/"]（1つ） → aucUserId と同じ
  //   rakuma: a.shop_link の /shop/<ID>   hardoff: 出品者は店舗名（IDではない）→ 照合できないので primaryId は空
  //   rakuten・yahooshopping: 店のコードは URL の先頭の区切り（とりこみ君の data.seller は店名の文字のことがあり、一致したときだけ primaryId）
  function sellerIds(site, doc, pathname, data) {
    const mine = data && data.seller ? String(data.seller).trim() : '';
    const hrefs = (sel) => Array.from(doc.querySelectorAll(sel)).map((a) => a.getAttribute('href'));
    let ids = [];
    if (site === 'paypayfurima') ids = hrefs('a[href*="/user/"]').map(idOfHref).filter(Boolean);
    else if (site === 'yahuoku') ids = hrefs('a[href*="auctions.yahoo.co.jp/seller/"]').map(idOfHref).filter(Boolean);
    else if (site === 'rakuma') ids = hrefs('a.shop_link').map((h) => { const m = String(h || '').match(/\/shop\/([a-z0-9]+)/i); return m ? m[1] : ''; }).filter(Boolean);
    else if (site === 'hardoff') ids = hrefs('a[href*="/shop/"]').map((h) => { const m = String(h || '').match(/\/shop\/(\d+)\//); return m ? m[1] : ''; }).filter(Boolean).slice(0, 1);
    else if (site === 'rakuten' || site === 'yahooshopping') { const pid = idFromPath(site, pathname); if (pid) ids = [pid.split('/')[0]]; }
    const uniq = Array.from(new Set(ids));
    const consistent = !!mine && uniq.length > 0 && uniq.every((x) => x.toLowerCase() === mine.toLowerCase());
    const all = uniq.slice();
    if (mine && all.map((x) => x.toLowerCase()).indexOf(mine.toLowerCase()) < 0) all.push(mine);
    return { userId: uniq[0] || '', shopId: '', shops: false, allIds: all, primaryId: consistent ? mine : '' };
  }

  // 「送料別」なのに送料の金額を読めていない（楽天市場・Yahoo!ショッピング・オフモール）。
  // 抽出側は金額が読めないと送料0円のまま価格を出すので、巡回君の受け口ではこの物を送らない（抽出・普段の動きは変えない）。
  // 読み方は各サイトの抽出関数（extractRakutenProductInfo / extractYahooShoppingProductData / readHardoffShippingFromPage）と同じ
  const SHIP_SEP_RE = /送料別|別途送料|送料は別途|送料別途/;
  const RAKUTEN_SHIP_SEL = ['span.shipping_cost', '.postage', '.delivery_price', '[class*="shipping"]', '[class*="postage"]', '.shippingCost'];
  const YSHOP_SHIP_SEL = ['span[class*="shipping"]', 'span[class*="Shipping"]', 'div[class*="shipping"]', 'div[class*="Shipping"]', '[class*="postage"]', '[class*="delivery"]'];
  function numIn(t, needYen) {
    const m = String(t || '').match(needYen ? /(\d[\d,]*)\s*円/ : /(\d[\d,]*)/);
    return m ? parseInt(m[1].replace(/,/g, ''), 10) : 0;
  }
  function shippingUndetermined(site, doc, data) {
    if (site !== 'rakuten' && site !== 'yahooshopping' && site !== 'hardoff') return false;
    const text = (doc && doc.body && doc.body.innerText) || '';
    // 抽出と同じ条件: 「送料」の語があり、無料・込みの表記が無く、金額を読めない物（「送料別」の語が無くても対象）
    if (text.indexOf('送料') < 0) return false;
    if (/送料無料|送料込み|送料込/.test(text)) return false;
    if (site === 'hardoff') return !data || data.shippingSource !== 'page';
    // 楽天市場の抽出は「送料別」系の語があるときだけ金額を読む（無ければ0円のまま）
    if (site === 'rakuten' && !SHIP_SEP_RE.test(text)) return true;
    // 抽出と同じく、セレクタごとに「最初に一致した1要素」だけを見る（別の要素に金額があっても抽出は読まない）
    const first = function (sel) {
      try { if (doc.querySelector) return doc.querySelector(sel); const l = doc.querySelectorAll(sel); return l && l[0] ? l[0] : null; } catch (e) { return null; }
    };
    const sels = site === 'rakuten' ? RAKUTEN_SHIP_SEL : YSHOP_SHIP_SEL;
    for (let i = 0; i < sels.length; i++) {
      const e = first(sels[i]);
      if (!e) continue;
      const t = String(e.innerText || e.textContent || '').trim();
      if (site === 'rakuten') {
        // 楽天: 最初に文字のある要素1つだけを読む（getTextBySelectors と同じ）。そこに数字が無ければ0円
        if (t === '') continue;
        return numIn(t, false) <= 0;
      }
      // Yahoo!ショッピング: 「円」を含む最初の要素が 1〜5000 円ならそれを採る。そうでなければ次のセレクタへ
      if (t.indexOf('円') >= 0) { const v = numIn(t, true); if (v > 0 && v <= 5000) return false; }
    }
    return true;
  }

  // 送料の自動加算の対象: とりこみ君が送料入力の小窓を出す条件（_needsShippingInput）と同じ物のうち、メルカリ・Shops・ラクマ・Yahoo!フリマの「送料購入者負担」だけ。
  // ヤフオクの「送料が読めない」物と、楽天・Yahoo!ショッピング・オフモールの shippingUndetermined は対象外（今までどおり送らない）
  const AUTO_SHIPPING_PLATFORMS = ['mercari', 'mercari_shop', 'rakuma', 'paypayfurima'];
  function shippingAutoEligible(platform, needsInput) { return !!needsInput && AUTO_SHIPPING_PLATFORMS.indexOf(platform) >= 0; }
  function validShippingYen(y) { return Number.isInteger(y) && y >= 1 && y <= 20000; }

  // ---- ページに出ている送料の金額（メルカリShops の「送料別」商品だけ。2026-12-17 実測） ----
  // 読む場所は決まった2か所だけ（説明文からは読まない）:
  //   価格の下  [data-testid="product-shipping-fee"]  例「+ 送料 ¥550~1,100」
  //   詳細欄    [data-testid="送料"]                    例「¥690~1,740\n\n送料について」
  // Yahoo!フリマ（全品送料無料）・ラクマ（送料込み）・メルカリ個人（着払いは金額なし）は金額が出ないので対象外（固定額）。
  // 戻り値: { state:'none'|'ok'|'unreadable'|'mismatch', min, max, raw }
  //   none=Shops以外（金額が出ない。固定額を使う） / ok=2か所とも読めて一致（上限 max を足す） / unreadable=金額が出ているのに読めない / mismatch=2か所の値が食い違う
  //   notfound=Shops なのに2か所とも金額が見つからない / partial=Shops で片方しか読めない（この2つは送らない）
  function normYenText(s) {
    return String(s == null ? '' : s)
      .replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[，、､]/g, ',')
      .replace(/[～〜~∼]/g, '~')
      .replace(/[￥円]/g, function (c) { return c === '円' ? '円' : '¥'; })
      .replace(/\s+/g, ' ');
  }
  function parseYenRange(text) {
    const t = normYenText(text);
    const toks = t.match(/\d[\d,]*/g) || [];
    if (toks.length === 0) return { state: 'none' };
    const raw = t.replace(/送料について/g, '').replace(/送料/g, '').replace(/[+＋]/g, '').trim();
    if (t.indexOf('¥') < 0 && t.indexOf('円') < 0) return { state: 'unreadable', raw: raw };
    if (toks.length > 2) return { state: 'unreadable', raw: raw };
    const nums = [];
    for (let i = 0; i < toks.length; i++) {
      if (!/^(\d{1,3}(,\d{3})+|\d+)$/.test(toks[i])) return { state: 'unreadable', raw: raw };
      nums.push(parseInt(toks[i].replace(/,/g, ''), 10));
    }
    if (nums.length === 2 && !/\d\s*~\s*¥?\s*\d/.test(t)) return { state: 'unreadable', raw: raw }; // 2つの数字は「〜」でつながる範囲のときだけ
    const min = Math.min.apply(null, nums), max = Math.max.apply(null, nums);
    if (max <= 0) return { state: 'unreadable', raw: raw };
    return { state: 'ok', min: min, max: max, raw: raw };
  }
  function shippingShown(site, doc) {
    if (site !== 'mercari_shop' || !doc || !doc.querySelector) return { state: 'none' };
    const places = ['[data-testid="product-shipping-fee"]', '[data-testid="送料"]'];
    const reads = [];
    for (let i = 0; i < places.length; i++) {
      const e = doc.querySelector(places[i]);
      if (e) reads.push(parseYenRange(e.innerText || e.textContent || ''));
    }
    const shown = reads.filter(function (r) { return r.state !== 'none'; });
    // メルカリShopsの送料別の商品には、2か所とも金額が出る（実測）。出ていない・片方だけのときは、セレクタの変化や描画の遅れの疑いがあるので固定額で代用しない
    if (shown.length === 0) return { state: 'notfound' };
    const raw = shown.map(function (r) { return r.raw || ''; }).filter(Boolean).join(' / ');
    if (shown.some(function (r) { return r.state === 'unreadable'; })) return { state: 'unreadable', raw: raw };
    if (shown.length === 1) return { state: 'partial', min: shown[0].min, max: shown[0].max, raw: raw };
    if (shown.length === 2 && (shown[0].min !== shown[1].min || shown[0].max !== shown[1].max)) return { state: 'mismatch', min: Math.min(shown[0].min, shown[1].min), max: Math.max(shown[0].max, shown[1].max), raw: raw };
    return { state: 'ok', min: shown[0].min, max: shown[0].max, raw: raw };
  }

  return { shippingShown: shippingShown, parseYenRange: parseYenRange, shippingAutoEligible: shippingAutoEligible, validShippingYen: validShippingYen, shippingUndetermined: shippingUndetermined, RELAY_URL_RE: RELAY_URL_RE, idFromPath: idFromPath, idFromData: idFromData, dataMatchesPage: dataMatchesPage, fmtInfo: fmtInfo, sellerIds: sellerIds, _last: last };
});
