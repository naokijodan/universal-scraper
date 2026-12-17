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

  return { RELAY_URL_RE: RELAY_URL_RE, idFromPath: idFromPath, idFromData: idFromData, dataMatchesPage: dataMatchesPage, fmtInfo: fmtInfo, sellerIds: sellerIds, _last: last };
});
