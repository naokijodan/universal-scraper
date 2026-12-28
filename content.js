// デバッグモード（本番はfalse、開発時はtrue）
const TORIKOMI_DEBUG = false;
const _log = TORIKOMI_DEBUG ? console.log.bind(console) : () => {};
// ========================================
// 共通ユーティリティ関数
// ========================================

// 日付をJST形式でフォーマット（YYYY-MM-DD HH:MM:SS JST）
const _formatJST = (d) => {
  if (!(d instanceof Date) || isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('ja-JP', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    timeZone: 'Asia/Tokyo'
  }).format(d).replace(/\//g, '-') + ' JST';
};

// 経過日数を計算（過去の日付→現在、小数第2位）
const _elapsedDays = (from) => {
  if (!(from instanceof Date) || isNaN(from.getTime())) return '';
  return ((new Date() - from) / (1000 * 60 * 60 * 24)).toFixed(2);
};


// 画像URLリストを分割してトリム
const _splitImageUrls = (urlStr) => {
  if (typeof urlStr !== 'string' || !urlStr) return [];
  return urlStr.split(',').map(url => url.trim()).filter(url => url);
};

// FIELD_DEFINITIONS.images.count=20 に合わせた画像出力上限
const HARD_IMAGE_CAP = 20;
const IMAGE_OUTPUT_ALL = 999;

const _normalizeImageOutputCount = (value) => {
  const parsedCount = Number(value);
  if (!Number.isFinite(parsedCount)) return IMAGE_OUTPUT_ALL;
  if (parsedCount <= 0) return 0;
  return parsedCount === IMAGE_OUTPUT_ALL ? IMAGE_OUTPUT_ALL : Math.min(parsedCount, HARD_IMAGE_CAP);
};

const _normalizeImageBase64Count = (value) => {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return 0;
  return Math.min(Math.max(n, 0), 10);
};

const _getMaxImageCount = (imageUrls, value) => {
  const effectiveCount = _normalizeImageOutputCount(value);
  const requestedCount = effectiveCount === IMAGE_OUTPUT_ALL ? HARD_IMAGE_CAP : effectiveCount;
  return Math.min(imageUrls.length, requestedCount, HARD_IMAGE_CAP);
};

// 共通ヘルパー: フリマアシスト要素からの評価取得
const _parseAssistRatings = () => {
  const assistRatings = document.querySelector("#furima-assist-seller-ratings");
  if (!assistRatings) return null;

  const spans = assistRatings.querySelectorAll("span");
  if (spans.length < 2) return null;

  let g = parseInt((spans[0]?.textContent || "").replace(/[^\d]/g, ''));
  let b = parseInt((spans[1]?.textContent || "").replace(/[^\d]/g, ''));
  let n = spans[2] ? parseInt((spans[2]?.textContent || "").replace(/[^\d]/g, '')) : null;

  g = Number.isNaN(g) ? null : g;
  b = Number.isNaN(b) ? null : b;
  n = (n !== null && Number.isNaN(n)) ? null : n;

  if (g === null && b === null) return null;
  return { good: g, bad: b, normal: n };
};

// 共通ヘルパー: テキストパターンからの評価検索
const _searchRatingText = () => {
  const bodyText = (document.body?.innerText || '').replace(/\s+/g, ' ');
  const goodMatch = bodyText.match(/良い[^\d]*([0-9,]+)/);
  const normalMatch = bodyText.match(/普通[^\d]*([0-9,]+)/);
  const badMatch = bodyText.match(/悪い[^\d]*([0-9,]+)/);

  let good = goodMatch ? parseInt(goodMatch[1].replace(/,/g, '')) : null;
  let normal = normalMatch ? parseInt(normalMatch[1].replace(/,/g, '')) : null;
  let bad = badMatch ? parseInt(badMatch[1].replace(/,/g, '')) : null;

  good = (good !== null && Number.isNaN(good)) ? null : good;
  normal = (normal !== null && Number.isNaN(normal)) ? null : normal;
  bad = (bad !== null && Number.isNaN(bad)) ? null : bad;

  // 「評価」だけで合計が取れた場合
  if (good === null && bad === null) {
    // 「評価」と数字が近接している場合のみ合計とみなす（間に文章を挟んで別の数字＝出品者名等を誤取得しない）
    const totalMatch = bodyText.match(/評価[^\d]{0,4}([0-9,]+)/);
    if (totalMatch) {
      const total = parseInt(totalMatch[1].replace(/,/g, ''));
      if (!Number.isNaN(total) && total > 0) {
        return { totalOnly: total };
      }
    }
  }

  if (good === null && bad === null) return null;
  return { good, bad, normal };
};

// 共通ヘルパー: page-data-bridge.js（MAIN world）がメルカリ商品ページのReactツリーから読み取った
// 出品日時・更新日時・評価内訳（document.documentElement.dataset.usPageItem）を同期で読む。
// 現在のURLの商品IDと一致しない場合（SPA遷移直後の古いデータ等）は null を返す。
const _getMercariPageItem = () => {
  try {
    const raw = document.documentElement.dataset.usPageItem;
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o || o.site !== 'mercari' || !o.id) return null;
    const m = location.pathname.match(/\/item\/(m\d+)/) || location.pathname.match(/\/shops\/product\/([A-Za-z0-9]+)/);
    if (!m || m[1] !== o.id) return null;
    // Unixタイム秒らしい値（1e9〜1e11）だけ採用。ミリ秒値や異常値は欠損扱い
    const isSec = (v) => typeof v === 'number' && isFinite(v) && v > 1e9 && v < 1e11;
    if (!isSec(o.created)) return null; // 出品日時が不正ならDOM/FA経路にフォールバック
    const created = o.created;
    const updated = isSec(o.updated) ? o.updated : null;
    const r = o.ratings;
    const ratings = (r && [r.good, r.normal, r.bad].every(v => typeof v === 'number' && isFinite(v) && v >= 0))
      ? { good: r.good, normal: r.normal, bad: r.bad } : null;
    const name = (typeof o.name === 'string' && o.name) ? o.name : null;
    return { id: o.id, created, updated, ratings, name };
  } catch (e) {
    return null;
  }
};

// 共通ヘルパー: JST の "YYYY/MM/DD HH:MM:SS" 表記（PayPayフリマ従来のテーブル表示と同形式）
const _fmtSlashJST = (d) => {
  if (!(d instanceof Date) || isNaN(d.getTime())) return '';
  const pad2 = (n) => String(n).padStart(2, '0');
  const j = new Date(d.getTime() + 9 * 3600 * 1000);
  return `${j.getUTCFullYear()}/${pad2(j.getUTCMonth() + 1)}/${pad2(j.getUTCDate())} ${pad2(j.getUTCHours())}:${pad2(j.getUTCMinutes())}:${pad2(j.getUTCSeconds())}`;
};

// >>> paypay-pure（tests/paypay_spa.test.js がこの範囲を取り出して試験する）
// PayPayフリマの商品ページのパス（/item/<ID>）だけから商品IDを返す。/item/<ID>/question などは商品ページではないので ''
const _paypayItemId = (pathname) => {
  const m = String(pathname || '').match(/^\/item\/([a-zA-Z][0-9a-zA-Z]+)\/?$/);
  return m ? m[1] : '';
};
// ページの表示がその商品に切り替わったか。見出しがあり、ld+json の offers.url と表の商品IDの
// 少なくとも一方が一致し、別の商品を指す値が1つも無いこと（画面内の移動中は前の商品の表示が残るため）
const _paypayReady = (id, urlId, h1Text, ldUrl, rowId) => {
  if (!id || urlId !== id || !String(h1Text || '').trim()) return false;
  const ld = String(ldUrl || '').split(/[?#]/)[0].replace(/\/$/, '');
  if (ld && !ld.endsWith('/item/' + id)) return false;
  const row = String(rowId || '').trim();
  if (row && row !== id) return false;
  return !!(ld || row);
};
// 1つずつ実行する仕組み。実行中に呼ばれた分は実行せず onBusy() で知らせる。isStale() が true のとき（待っていた相手が消えた）は通す
const _makeSendOnce = (isStale, onBusy) => {
  let busy = false;
  return async (fn) => {
    const stale = !!(isStale && isStale()); // 実行中でなくても毎回確かめる（古い待ち状態を最初の1回で解除するため）
    if (busy && !stale) { if (onBusy) onBusy(); return; }
    busy = true;
    try { return await fn(); } finally { busy = false; }
  };
};
// <<< paypay-pure

// PayPayフリマ: いまのDOMが id の商品になっているか
const _paypayPageReady = (id) => {
  let ldUrl = '';
  for (const tag of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const product = [].concat(JSON.parse(tag.textContent)).find(o => o && [].concat(o['@type']).includes('Product'));
      if (product) { ldUrl = [].concat(product.offers)[0]?.url || ''; break; }
    } catch (e) { /* 読めない ld+json は使わない */ }
  }
  const row = Array.from(document.querySelectorAll('table.ItemTable__Component tr'))
    .find(tr => !tr.hasAttribute('data-us-injected') && tr.querySelector('th')?.textContent.trim() === '商品ID');
  const td = row?.querySelector('td');
  const rowId = (td?.querySelector('span, p') || td)?.textContent || '';
  return _paypayReady(id, _paypayItemId(location.pathname), document.querySelector('h1')?.textContent, ldUrl, rowId);
};

// 共通ヘルパー: page-data-bridge-paypay.js（MAIN world）が React のデータから書いた値。URLの商品IDと一致する場合だけ返す
const _getPayPayBridgeItem = () => {
  try {
    const raw = document.documentElement.dataset.usPaypayItem;
    const o = raw ? JSON.parse(raw) : null;
    const id = _paypayItemId(location.pathname);
    return (o && id && o.id === id) ? o : null;
  } catch (e) {
    return null;
  }
};

// 共通ヘルパー: PayPayフリマの __NEXT_DATA__ から出品日時・更新日時を取得。
// item.id が URL の商品ID（/item/z… n… g… など先頭が英字1文字）と一致した場合のみ返す（SPA遷移後の古いデータ対策）。取れなければ null
// v1.6.24: 2026-11 から z 以外（n・g 等）で始まる商品番号が出てきたため、先頭の英字を限定しない。PayPayフリマのホスト以外では動かない
let _ppDatesCache = null; // { href, val }（取得成功時のみURL単位でキャッシュ）
const _getPayPayPageDates = () => {
  try {
    if (_ppDatesCache && _ppDatesCache.href === location.href) return _ppDatesCache.val;
    if (location.hostname !== 'paypayfleamarket.yahoo.co.jp') return null; // PayPayフリマ以外（メルカリ等）では動かない
    if (!/\/item\/[a-zA-Z][0-9a-zA-Z]+/.test(location.pathname)) return null; // 商品ページ以外はスキップ
    let nextItem = null;
    try {
      const nextEl = document.getElementById('__NEXT_DATA__');
      nextItem = nextEl ? JSON.parse(nextEl.textContent)?.props?.initialState?.itemsState?.items?.item : null;
    } catch (e) { /* 読めなければ下の React 側のデータを使う */ }
    const urlIdM = location.pathname.match(/\/item\/([a-zA-Z][0-9a-zA-Z]+)/);
    // __NEXT_DATA__ は画面内の移動では更新されないので、IDが違うときは React 側のデータ（ID一致のみ）を使う
    const item = (nextItem && urlIdM && nextItem.id === urlIdM[1] && (nextItem.createDate || nextItem.updateDate))
      ? nextItem : _getPayPayBridgeItem();
    if (!item) return null;
    const cd = item.createDate ? new Date(item.createDate) : null;
    const ud = item.updateDate ? new Date(item.updateDate) : null;
    const created = (cd && !isNaN(cd)) ? cd : null;
    const updated = (ud && !isNaN(ud)) ? ud : null;
    if (!created && !updated) return null;
    _ppDatesCache = { href: location.href, val: { created, updated } };
    return _ppDatesCache.val;
  } catch (e) {
    return null;
  }
};

// 共通ヘルパー: ラクマの出品日時を「出品からの経過時間(elapsed_time_from_exhibit)」から概算して Date で返す（時間単位に切り下げ）。
// 対象は本商品のみ: 同じJSONオブジェクト内の item_id が meta[product:retailer_item_id]（本商品ID）と一致するものだけ採用
// （おすすめ商品等の別商品の値を拾わない）。取れなければ null
let _frilDateCache = null; // { href, val }（取得成功時のみURL単位でキャッシュ。経過時間はページ読み込み時点の値）
const _getFrilEstimatedListedDate = () => {
  try {
    if (_frilDateCache && _frilDateCache.href === location.href) return _frilDateCache.val;
    if (!/^\/[0-9a-f]{32}\/?$/.test(location.pathname)) return null; // 商品ページ以外はスキップ
    const mainId = document.querySelector('meta[property="product:retailer_item_id"]')?.getAttribute('content') || '';
    if (!mainId) return null;
    let hours = null;
    for (const sc of document.querySelectorAll('script:not([src])')) {
      const txt = sc.textContent || '';
      if (txt.indexOf('elapsed_time_from_exhibit') === -1) continue;
      const re = /"elapsed_time_from_exhibit"\s*:\s*"(\d+)"/g;
      let m;
      while ((m = re.exec(txt)) !== null) {
        // 同じ { ... } オブジェクト内を切り出して item_id を確認
        const st = txt.lastIndexOf('{', m.index);
        const en = txt.indexOf('}', m.index);
        if (st === -1 || en === -1) continue;
        const idm = txt.slice(st, en + 1).match(/"item_id"\s*:\s*"(\d+)"/);
        if (idm && idm[1] === mainId) { hours = parseInt(m[1], 10); break; }
      }
      if (hours !== null) break;
    }
    if (hours === null || !Number.isFinite(hours) || hours < 0) return null;
    // 注意: N はページ読み込み時点の経過時間。ページを開いたままの時間ぶんだけ概算がずれうる（時間単位の概算なので許容）
    // 現在時刻 − N時間 を時間単位に切り下げ（JSTは整時間オフセットなのでUTC切り下げで同じ）
    const HOUR = 3600 * 1000;
    const val = new Date(Math.floor((Date.now() - hours * HOUR) / HOUR) * HOUR);
    _frilDateCache = { href: location.href, val };
    return val;
  } catch (e) {
    return null;
  }
};

// 巡回君用: 評価の取得を試みて評価の数字を読めたか（データ → 真偽）。評価0件の出品者（数字が0と読めた）と、取得できなかった場合を区別するため。
// データ本体には足さない（送信・複製の中身を変えないため）
const _ratingCheckedMap = new WeakMap();

// 共通ヘルパー: 合計・悪い評価率の計算
const _calcRatingResult = (good, bad, normal, totalFallback, platform) => {
  const nums = [good, normal, bad].filter(v => typeof v === 'number' && !Number.isNaN(v));
  let total = nums.length ? nums.reduce((a, b) => a + b, 0) : 0;

  if (total === 0 && totalFallback && !Number.isNaN(totalFallback)) {
    total = totalFallback;
    _log(`[${platform} getSellerRating] フォールバック合計使用:`, total);
  }

  const badRate = (typeof bad === 'number' && total > 0)
    ? (bad * 100 / total).toFixed(2) + '%'
    : '';

  _log(`[${platform} getSellerRating] 最終結果:`, {
    reviewCount: total ? String(total) : '',
    badRate, good, bad, normal
  });

  // ratingChecked: 良い/普通/悪いの数字を読めた、または合計の数字を読めた（0を含む）
  const ratingChecked = nums.length > 0 || (typeof totalFallback === 'number' && !Number.isNaN(totalFallback));
  return { reviewCount: total ? String(total) : '', badRate, ratingChecked };
};

// Universal Product Scraper - Content Script
// eBay、楽天、Amazon、メルカリ、ヤフオク、ラクマに対応

console.log('🌐 Universal Product Scraper content.js が読み込まれました');

// ========================================
// 共通ノイズフィルタ関数（全プラットフォーム共通）
// ========================================
function isNoiseText(text) {
  if (!text || typeof text !== 'string') return true;

  const trimmed = text.trim();
  if (trimmed.length < 5) return true;

  // ※で始まる注意書き
  if (/^※/.test(trimmed)) return true;

  // 支払い関連
  if (/支払い方法|お支払い|クレジットカード|銀行振込|代金引換|コンビニ払い|後払い|分割払い|ボーナス払い/.test(trimmed)) return true;

  // ポイント・カード関連
  if (/獲得ポイント|ポイント加算|ポイントの|Amazonポイント|楽天ポイント|Tポイント|PayPayポイント/.test(trimmed)) return true;
  if (/Mastercard|プライム会員|キャンペーン等|ポイント還元|ポイント倍/.test(trimmed)) return true;

  // 配送関連
  if (/配送方法|配送地域|送料無料|送料込|送料別|配送料|お届け日|届け先|発送元|配送について/.test(trimmed)) return true;
  if (/宅配便|ゆうパック|クロネコ|佐川|ヤマト運輸|日本郵便|メール便|ネコポス|ゆうメール/.test(trimmed)) return true;
  if (/代引き|代金引換|沖縄|離島|送料を頂|別途送料|追加送料|送料がかかり/.test(trimmed)) return true;
  if (/出荷は受け付けて|発送不可|配送不可|お届けできません/.test(trimmed)) return true;

  // 保証関連
  if (/保証期間|メーカー保証|延長保証|保証書|保証の有無|保証について|返品保証/.test(trimmed)) return true;

  // 返品・交換関連
  if (/返品について|返品条件|交換について|キャンセル|返金/.test(trimmed)) return true;

  // 店舗・ショップ情報関連
  if (/営業時間|定休日|店舗情報|お問い合わせ|カスタマー|サポート/.test(trimmed)) return true;

  // Amazon/楽天の定型文
  if (/取り扱い開始日|この商品を見た|よく一緒に購入|スポンサー|おすすめ商品/.test(trimmed)) return true;
  if (/ウィッシュリスト|お気に入り|シェアする|ツイート|いいね/.test(trimmed)) return true;

  // レビュー関連
  if (/レビュー済み|グローバルレーティング|役に立った|参考になった|カスタマーレビュー/.test(trimmed)) return true;
  if (/^\d{4}年\d{1,2}月\d{1,2}日/.test(trimmed)) return true; // 日付で始まる

  // タグの集団を検出（短い単語がスペースで多数並んでいる）
  // 例: "時計 メンズ ブランド 腕時計 プレゼント ギフト 人気 おすすめ"
  // ただし、商品情報らしいキーワードが含まれている場合は除外しない
  const productInfoKeywords = /ブランド|サイズ|素材|カラー|色|生産国|原産国|メーカー|品番|型番|重量|cm|mm|kg|g|%/;
  if (!productInfoKeywords.test(trimmed)) {
    const words = trimmed.split(/[\s　,、]+/);
    // 8単語以上あり、90%以上が短い単語（3文字以下） = タグの集団と判定
    if (words.length >= 8) {
      const veryShortWords = words.filter(w => w.length <= 3);
      if (veryShortWords.length / words.length >= 0.9) {
        return true;
      }
    }
  }

  // 「|」区切りで短い単語が多数並んでいる場合もタグ（条件を厳しく）
  const pipeWords = trimmed.split(/\|/).map(w => w.trim());
  if (pipeWords.length >= 6) {
    const shortPipeWords = pipeWords.filter(w => w.length <= 5);
    if (shortPipeWords.length / pipeWords.length >= 0.9) {
      return true;
    }
  }

  return false;
}

(async function() {
  console.log('🚀 Universal Product Scraper 実行開始');

  // サイトを判別
  const hostname = window.location.hostname;
  const pathname = window.location.pathname;

  // PayPayフリマは画面内の移動（ページの再読み込みなし）で商品ページに入るので、検索ページなどでも終了せず待つ
  const _ppHost = hostname === 'paypayfleamarket.yahoo.co.jp';

  // ==========================================
  // 検索ページ判定（商品ページ判定より先に実行）
  // ==========================================
  if (typeof detectSearchPageSite === 'function') {
    const searchSite = detectSearchPageSite(hostname, pathname);
    if (searchSite) {
      _log('🔍 検索ページ検出:', searchSite, 'URL:', window.location.href);
      if (typeof initExternalLinksForSearch === 'function') {
        initExternalLinksForSearch(searchSite);
      }
      if (!_ppHost) return; // 商品ページ抽出は不要
    }
  }

  // PayPayフリマ: 商品ページのURLになるまで待つ（待っている間は何も表示しない）
  let _ppNavigated = false; // 一度でも画面内で移動したか（移動後は前の商品の表示が残りうる）
  const _ppWaitItemUrl = () => new Promise((resolve) => {
    let timer = null;
    const check = () => {
      if (!_paypayItemId(location.pathname)) return;
      window.removeEventListener('us-url-change', check);
      window.removeEventListener('popstate', check);
      clearInterval(timer);
      resolve();
    };
    window.addEventListener('us-url-change', check);
    window.addEventListener('popstate', check);
    timer = setInterval(check, 1000); // 通知を取りこぼしたときの保険
    check();
  });
  if (_ppHost) {
    const startPath = location.pathname;
    const markNavigated = () => { if (location.pathname !== startPath) _ppNavigated = true; };
    window.addEventListener('us-url-change', markNavigated);
    window.addEventListener('popstate', markNavigated);
    if (!_paypayItemId(startPath)) {
      await _ppWaitItemUrl();
      _ppNavigated = true;
    }
  }

  // 既存の商品ページ判定（変更なし）
  let currentSite = null;

  if (hostname.includes('ebay.') && pathname.includes('/itm/')) {
    currentSite = 'ebay';
  } else if (hostname.includes('rakuten.co.jp') && (pathname.includes('/item/') || pathname.match(/\/[a-z0-9_-]+\/[a-z0-9_-]+\//))) {
    currentSite = 'rakuten';
  } else if (hostname.includes('amazon.co.jp') && (pathname.includes('/dp/') || pathname.includes('/gp/product/'))) {
    currentSite = 'amazon';
  } else if (hostname.includes('mercari.com') && pathname.includes('/shops/product/')) {
    // メルカリショップ
    currentSite = 'mercari_shop';
  } else if (hostname.includes('mercari.com') && pathname.includes('/item/')) {
    // 通常のメルカリ
    currentSite = 'mercari';
  } else if ((hostname.includes('auctions.yahoo.co.jp') && pathname.includes('/auction/')) || (hostname.includes('page.auctions.yahoo.co.jp'))) {
    currentSite = 'yahuoku';
  } else if (hostname.includes('paypayfleamarket.yahoo.co.jp')) {
    // PayPayフリマ
    currentSite = 'paypayfurima';
  } else if (hostname.includes('shopping.yahoo.co.jp') && (pathname.includes('/products/') || hostname.includes('store.shopping.yahoo.co.jp'))) {
    // Yahoo!ショッピングの商品詳細ページ
    currentSite = 'yahooshopping';
  } else if (hostname.includes('fril.jp')) {
    // ラクマ: fril.jp, item.fril.jp など全てのサブドメインに対応
    currentSite = 'rakuma';
  } else if (hostname.includes('netmall.hardoff.co.jp') && /^\/product\/\d+\/?$/.test(pathname)) {
    currentSite = 'hardoff';
  } else {
    _log('❌ 対象外のサイトまたはページ:', hostname, pathname);
    return; // 対象外のサイト
  }

  _log('✅ サイト判別成功:', currentSite, 'URL:', window.location.href);

  // 設定を読み込み
  const settings = await chrome.storage.sync.get({
    enableEbay: false,
    enableRakuten: true,
    enableAmazon: true,
    enableMercari: true,
    // enableMercariShop は defaults から除外（旧 v1.3.x ユーザーが
    // enableMercari=false 保存している場合に enableMercariShop を引き継ぐマイグレーション用）
    enableYahoo: true,
    // enableYahooshopping は defaults から除外（同上、enableYahoo を引き継ぐ）
    enablePaypay: true,
    enableFril: true,
    enableHardoff: true,
    amazonLoadDelay: 3,
    ebayLoadDelay: 0,
    rakutenLoadDelay: 0,
    mercariLoadDelay: 0,
    yahooLoadDelay: 0,
    paypayLoadDelay: 0,
    frilLoadDelay: 0,
    hardoffLoadDelay: 3,
    hardoffShipping: 0,
    // AI 翻訳設定
    aiTranslationEnabled: false,
    aiModel: 'gpt-6-luna',
    aiCustomModel: '',
    aiWebSearchEnabled: true,
    aiImageCount: 1,
    aiPlatforms: { mercari: true, mercari_shop: true, ebay: false, rakuten: true, amazon: true, yahuoku: true, paypayfurima: true, yahooshopping: true, hardoff: true, rakuma: true },
    aiPromptOverride_common: '',
    aiPromptOverride_mercari: '',
    aiMyTags: '',
    alertKeywords: [],
    popupKeywords: [],
    excludeKeywords: [],
    excludeSellerIds: [],
    excludeShippingMethods: ['普通郵便', '定形', 'ゆうメール', 'スマートレター'],
    skipReviewCount: null,
    skipBadRate: null,
    skipDaysFromListing: null,
    buttonPosition: 'top-right',
    imageOutputCount: 999,
    imageBase64Count: 0,
    enableImageInClipboard: true,
    spreadsheets: [],
    lastUsedSheetId: null,
    // フリマサイトアラート条件（デフォルト値）
    alertBadRate: 5,
    alertLowReviewCount: 100,
    alertDaysFromListing: 180,
    alertDaysFromUpdate: 90,
    alertHandlingDays: false,
    alertShipFromHokkaido: true,
    alertShipFromOkinawa: true
  });

  // aiPlatforms のサブキーマージ（既存ユーザーの保存値に新サイト keys が無い場合に
  // デフォルト値を補完する。chrome.storage.sync.get はオブジェクト全体を置換で返すため、
  // サブキー単位ではフォールバックされない。マイグレーション目的の処理）
  const _defaultAiPlatforms = { mercari: true, mercari_shop: true, ebay: false, rakuten: true, amazon: true, yahuoku: true, paypayfurima: true, yahooshopping: true, hardoff: true, rakuma: true };
  settings.aiPlatforms = Object.assign({}, _defaultAiPlatforms, settings.aiPlatforms || {});

  // 旧共有キーからのマイグレーション（v1.3.x で enableMercari / enableYahoo が
  // mercari_shop / yahooshopping にも適用されていた時代の保存値を尊重する）
  // 新独立キーが保存されていない（undefined）場合は旧共有キー → 最終的に default true
  if (typeof settings.enableMercariShop !== 'boolean') {
    settings.enableMercariShop = (typeof settings.enableMercari === 'boolean')
      ? settings.enableMercari : true;
  }
  if (typeof settings.enableYahooshopping !== 'boolean') {
    settings.enableYahooshopping = (typeof settings.enableYahoo === 'boolean')
      ? settings.enableYahoo : true;
  }

  _log('⚙️ 設定読み込み完了:', settings);

  // このサイトが無効化されている場合は終了
  if (currentSite === 'ebay' && !settings.enableEbay) {
    _log('⚠️ eBayが無効化されています');
    return;
  }
  if (currentSite === 'rakuten' && !settings.enableRakuten) {
    _log('⚠️ 楽天が無効化されています');
    return;
  }
  if (currentSite === 'amazon' && !settings.enableAmazon) {
    _log('⚠️ Amazonが無効化されています');
    return;
  }
  if (currentSite === 'mercari' && !settings.enableMercari) {
    _log('⚠️ メルカリが無効化されています');
    return;
  }
  if (currentSite === 'mercari_shop' && !settings.enableMercariShop) {
    _log('⚠️ メルカリショップが無効化されています');
    return;
  }
  if (currentSite === 'yahuoku' && !settings.enableYahoo) {
    _log('⚠️ ヤフオクが無効化されています');
    return;
  }
  if (currentSite === 'yahooshopping' && !settings.enableYahooshopping) {
    _log('⚠️ Yahoo!ショッピングが無効化されています');
    return;
  }
  if (currentSite === 'paypayfurima' && !settings.enablePaypay) {
    _log('⚠️ PayPayフリマが無効化されています');
    return;
  }
  if (currentSite === 'rakuma' && !settings.enableFril) {
    _log('⚠️ ラクマが無効化されています');
    return;
  }
  if (currentSite === 'hardoff' && !settings.enableHardoff) {
    _log('⚠️ ハードオフが無効化されています');
    return;
  }

  // サイト別の色設定
  const siteColors = {
    ebay: { primary: '#3665f3', hover: '#2952cc' },
    rakuten: { primary: '#bf0000', hover: '#a00000' },
    amazon: { primary: '#FF9900', hover: '#e88b00' },
    mercari: { primary: '#FF0211', hover: '#E60210' },
    mercari_shop: { primary: '#4169E1', hover: '#315ABD' }, // メルカリショップは青系
    yahuoku: { primary: '#FF0033', hover: '#E6002E' },
    paypayfurima: { primary: '#FF6B00', hover: '#E65C00' },
    rakuma: { primary: '#E91E63', hover: '#C2185B' },
    yahooshopping: { primary: '#FF0033', hover: '#E6002E' },
    hardoff: { primary: '#FFCC00', hover: '#e6b800' }
  };

  const colors = siteColors[currentSite];
  const _isPayPaySite = currentSite === 'paypayfurima';

  // PayPayフリマ: キーワード等のハイライトは React の文字ノードを span に置き換える。
  // そのまま画面内の移動が起きると新しい商品の文字が前のまま残るので、元のノードを覚えておいて戻す
  const _ppHighlights = [];
  const _ppRestoreHighlights = () => {
    for (let i = _ppHighlights.length - 1; i >= 0; i--) {
      const [span, node] = _ppHighlights[i];
      if (span.parentNode) span.replaceWith(node);
    }
    _ppHighlights.length = 0;
    try { document.querySelectorAll('[data-scraper-highlighted]').forEach(e => e.removeAttribute('data-scraper-highlighted')); } catch (e) {}
  };

  // ==========================================
  // 巡回君（別の拡張機能）との受け渡し（junkaiInspect / junkaiSend）
  // 巡回君からの依頼（background.js 経由の chrome.tabs.sendMessage）が来たときだけ動く。
  // 普段の利用者（巡回君を入れていない人）の動作には影響しない。
  // 登録はここ（早い位置）で行い、読み取りが終わるまでは {ready:false} を返す。
  // _junkaiReady は、IIFE の最後（初回の読み取りと画面の準備がすべて終わった後）に true にする。
  // ==========================================
  let _junkaiReady = false;
  let _junkaiReadyAt = 0; // 準備が終わった時刻（巡回君が「ボタンの出現から5秒」を待つ目安）
  const _junkaiSent = new Map(); // 同じページでの二重送信防止: 商品ID → 受付ID
  const _junkaiNormList = (v) => Array.isArray(v) ? v.filter(k => k && String(k).trim()) : (typeof v === 'string' && v ? v.split('\n').filter(k => k.trim()) : []);

  // 不足項目の補完（「送る」ボタンと同じ補完。DOM読み取りのみ）
  async function _junkaiRefill(data) {
    _mercariRefillDates(data);
    await _mercariRefillSellerRating(data);
    _mercariRefillDescription(data);
    _mercariRefillImages(data);
  }

  // 巡回君に返す・送信可否に使う「不足項目」。評価件数が 0（数値の0・文字の'0'）の物は「取れた値」として扱う
  // （新規出品者は「評価件数が少ない」の警告で判定される）。_getMissingFields 自体は普段の動作のため変えない
  function _junkaiMissing(data) {
    const rc = data.reviewCount;
    // 評価の取得を試みて数字を読めた（ratingChecked）のに空なら、評価0件の出品者。不足にしない
    const zeroReview = rc === 0 || (typeof rc === 'string' && rc.trim() === '0') || (_ratingCheckedMap.get(data) === true && (rc === '' || rc === null || rc === undefined));
    return _getMissingFields(data, true).filter(f => !(zeroReview && f === '評価件数'));
  }

  // 商品ページの形式（auction／fixed／unknown）。jp.mercari.com の実測した目印だけで決める（自動出品の手順 Step 3 と同じ判定）
  // メルカリ以外のサイトは junkai-site.js（実測した形だけ。読めなければ unknown＝送らない）
  function _junkaiFmtInfo() {
    if (!_isMercariSite) return (typeof JunkaiSite !== 'undefined') ? JunkaiSite.fmtInfo(currentSite, document, location.pathname) : { fmt: 'unknown', detail: '' };
    return { fmt: _junkaiFmt(), detail: '' };
  }
  // 商品ページのIDとデータのIDが一致するか（別商品の混入防止）。メルカリは従来の検査、他サイトは junkai-site.js
  function _junkaiDataMatches(data) {
    if (_isMercariSite) return _mercariDataMatchesPage(data);
    return (typeof JunkaiSite !== 'undefined') && JunkaiSite.dataMatchesPage(currentSite, location.pathname, data);
  }
  // 送料別で金額不明（楽天市場・Yahoo!ショッピング・オフモール）。巡回君の経路だけで使い、普段の抽出・送信は変えない
  function _junkaiShippingUndetermined(data) {
    return !_isMercariSite && typeof JunkaiSite !== 'undefined' && JunkaiSite.shippingUndetermined(currentSite, document, data);
  }
  function _junkaiFmt() {
    if (!_isMercariSite) return _junkaiFmtInfo().fmt;
    if (location.hostname !== 'jp.mercari.com') return 'unknown';
    const root = document.querySelector('[data-testid="item-detail-container"]') || document.querySelector('[data-testid="product-detail-container"]') || document.body;
    const txt = (root.innerText || '').replace(/\s+/g, ' ');
    if (document.querySelector('[data-testid="bid-button"]') || /オークション商品|入札に進む|入札する|現在\s*[¥￥]\s*\d/.test(txt)) return 'auction';
    if (root !== document.body && /購入手続きへ/.test(txt)) return 'fixed';
    return 'unknown';
  }

  // 出品者ID。とりこみ君が普段 data.seller を取っている方法（最初のプロフィールリンク）の値と、
  // 商品の詳細欄（item-detail-container / product-detail-container）の中のプロフィールリンクのIDを突き合わせる。
  // 詳細欄の中のIDがすべて data.seller と一致したときだけ primaryId にする。食い違い・詳細欄が見つからない・出品者が読めない
  // ときは primaryId を空にする（→ 巡回君は sellerPending にして送らない）。allIds は禁止リストの照合用（読めたID全部）
  function _junkaiSellerIds(data) {
    if (!_isMercariSite) return (typeof JunkaiSite !== 'undefined') ? JunkaiSite.sellerIds(currentSite, document, location.pathname, data) : { userId: '', shopId: '', shops: false, allIds: [], primaryId: '' };
    // ID は「profile」の次の部分。Shops の詳細欄には /shops/profile/<ID>/details（ショップ情報詳細）のリンクもあり、最後の部分を取ると
    // 「details」を別の出品者と読んで食い違いになる（2026-12-17 実測）
    const idOf = (a) => { if (!a) return ''; const seg = (a.getAttribute('href') || '').split('?')[0].split('#')[0].split('/').filter(Boolean); const i = seg.indexOf('profile'); return i >= 0 && seg[i + 1] ? seg[i + 1] : ''; };
    const userId = idOf(document.querySelector('a[href^="/user/profile/"]'));
    const shopId = idOf(document.querySelector('a[href^="/shops/profile/"]'));
    const shops = location.pathname.includes('/shops/product/');
    const root = document.querySelector('[data-testid="item-detail-container"]') || document.querySelector('[data-testid="product-detail-container"]');
    // コメント欄（comment-list）の中は、コメントした人（出品者以外）のリンクがあるので照合に使わない（2026-12-17 実測）
    const all = root ? Array.from(new Set(Array.from(root.querySelectorAll('a[href^="/user/profile/"], a[href^="/shops/profile/"]')).filter(a => !a.closest('[data-testid="comment-list"]')).map(a => idOf(a) || '(IDが読めないリンク)'))) : []; // 読めないリンクは黙って捨てず、食い違いとして扱う
    const mine = data && data.seller ? String(data.seller).trim() : '';
    // all.length > 0 は外さないこと: data.seller はページ全体の最初のプロフィールリンクから取るので、出品者欄が読めずコメント欄だけのときは
    // コメントした人になりうる。そのときは all が空になり、primaryId を空（送らない）にして守る
    const consistent = !!mine && all.length > 0 && all.every(x => x.toLowerCase() === mine.toLowerCase());
    return { userId: userId, shopId: shopId, shops: shops, allIds: all, primaryId: consistent ? mine : '' };
  }

  let _junkaiSending = false; // 送信処理中の印（並行呼び出しによる二重送信を防ぐ）

  async function _junkaiInspect(conditions) {
    if (!_junkaiReady || !extractedData || extractedData.error) return { ready: false };
    const data = extractedData;
    // 手元のデータが現在のページの商品か確認（通知は出さない。メルカリは従来の検査、他サイトは商品IDの一致）
    if (!_junkaiDataMatches(data)) return { ready: false };
    if (_isMercariSite) await _junkaiRefill(data);
    if (!_junkaiDataMatches(data)) return { ready: false }; // 補完の await の間にページが変わっていないか再確認
    // 条件はコピーに重ねる。settings 本体・storage は書き換えない
    const cfg = Object.assign({}, settings, (conditions && typeof conditions === 'object' && !Array.isArray(conditions)) ? conditions : {});
    // キーワードは DOM を書き換えない方法（タイトル・説明文のテキストに対する判定）
    const exKw = _junkaiNormList(cfg.alertKeywords);
    const atKw = _junkaiNormList(cfg.popupKeywords);
    const t = detectKeywords(data.name || data.title || '', exKw, atKw);
    const d = detectKeywords(data.description || '', exKw, atKw);
    const foundExclude = [...new Set([...t.excludeMatches, ...d.excludeMatches])];
    const foundAttention = [...new Set([...t.alertMatches, ...d.alertMatches])];
    const alerts = computeAlerts(data, { foundExcludeKeywords: foundExclude, foundAttentionKeywords: foundAttention }, cfg)
      .map(a => ({ type: a.type, title: a.title, message: a.message }));
    const imgs = Array.isArray(data.imageUrl) ? data.imageUrl : (typeof data.imageUrl === 'string' ? _splitImageUrls(data.imageUrl) : []);
    const out = {};
    ['platform', 'url', 'price', 'name', 'description', 'seller', 'condition', 'shippingPayer', 'shippingMethod', 'shipFrom',
      'handlingDays', 'listedFmt', 'updatedFmt', 'listedElapsedDays', 'updatedElapsedDays', 'reviewCount', 'badRate'
    ].forEach(k => { out[k] = data[k] === undefined ? null : data[k]; });
    out.imageUrl = imgs;
    return {
      ready: true,
      data: out,
      buttonPresent: !!document.getElementById('unified-scraper-preview-btn'),
      readySinceMs: Date.now() - _junkaiReadyAt,
      fmt: _junkaiFmtInfo().fmt,
      fmtDetail: _junkaiFmtInfo().detail,
      shippingUndetermined: _junkaiShippingUndetermined(data),
      shippingAutoEligible: (typeof JunkaiSite !== 'undefined') && JunkaiSite.shippingAutoEligible(data.platform, _needsShippingInput(data)) && _parseBasePrice(data) !== null,
      basePrice: _parseBasePrice(data),
      shippingShown: (typeof JunkaiSite !== 'undefined') ? JunkaiSite.shippingShown(currentSite, document) : { state: 'none' },
      ratingChecked: _ratingCheckedMap.get(data) === true, // 評価の取得を試みて数字を読めた（評価0件の出品者は reviewCount が空でも true）
      sellerIds: _junkaiSellerIds(data),
      missing: _junkaiMissing(data),
      alerts: alerts,
      keywords: { exclude: foundExclude, attention: foundAttention }
    };
  }

  // 確認ダイアログ・送料ポップアップを出さない「静かな送信」。
  // 人に聞く場面（不足項目あり・送料が決められない等）では送らず {sent:false, reason} を返す。
  async function _junkaiSend(sheetId, shippingYen, shippingMode) {
    if (_junkaiSending) return { sent: false, reason: '送信処理中' };
    _junkaiSending = true;
    try { return await _junkaiSendInner(sheetId, shippingYen, shippingMode); } finally { _junkaiSending = false; }
  }
  async function _junkaiSendInner(sheetId, shippingYen, shippingMode) {
    let separateCost = null; // 送料を別の項目で送るとき（shippingMode:'separate'）の金額
    if (!_junkaiReady || !extractedData || extractedData.error) return { sent: false, reason: '読み取りが終わっていません' };
    let data = extractedData;
    if (!_junkaiDataMatches(data)) return { sent: false, reason: '商品データが現在のページと一致しません' };
    if (_junkaiSent.has(data.url)) return { sent: true, accepted: _junkaiSent.get(data.url), duplicate: true };
    if (_isMercariSite) await _junkaiRefill(data);
    if (!_junkaiDataMatches(data)) return { sent: false, reason: '商品データが現在のページと一致しません' };
    const missing = _junkaiMissing(data);
    if (missing.length > 0) return { sent: false, reason: '不足項目あり: ' + missing.join('、') };
    if (_needsShippingInput(data)) {
      // 巡回君が送料の自動加算を指定したとき（行ごと）だけ、小窓を出さずに送料を足した新しいデータを送る。元の data は変えない
      const auto = (typeof JunkaiSite !== 'undefined') && JunkaiSite.shippingAutoEligible(data.platform, true) && JunkaiSite.validShippingYen(shippingYen);
      if (!auto) return { sent: false, reason: '送料が決められない（送料の入力が必要な商品）' };
      // ページに送料の金額が出ている物は、送信の直前にもう一度読んで、巡回君が決めた金額と照らす（食い違い・読めない・上限超えは送らない）
      const shown = JunkaiSite.shippingShown(currentSite, document);
      if (shown.state === 'mismatch') return { sent: false, reason: '送料の金額が食い違う' };
      if (shown.state === 'unreadable') return { sent: false, reason: '送料の金額が読めない' };
      if (shown.state === 'notfound') return { sent: false, reason: 'Shopsの送料表示が見つからない' };
      if (shown.state === 'partial') return { sent: false, reason: '送料の表示が片方しか読めない' };
      if (shown.state === 'ok' && shown.max > shippingYen) return { sent: false, reason: '送料の金額がページ表示（' + shown.raw + '）より小さい' };
      if (shippingMode === 'separate') {
        // 価格は元のまま。送料は別の項目（shippingCost）として送る（シート側が受け取れる状態になってから使う）
        if (_parseBasePrice(data) === null) return { sent: false, reason: '送料が決められない（価格を読めない）' };
        separateCost = shippingYen;
      } else {
        const adjusted = _buildShippingAdjusted(data, shippingYen);
        if (!adjusted) return { sent: false, reason: '送料が決められない（価格を読めないため送料を足せない）' };
        data = adjusted;
      }
    }
    if (_junkaiShippingUndetermined(data)) return { sent: false, reason: '送料が決められない（送料別で金額不明）' };
    // 送信直前に形式をもう一度確かめる（fixed のときだけ送る）
    const fmt = _junkaiFmt();
    if (fmt !== 'fixed') return { sent: false, reason: '送信直前の再確認で形式が違った（' + fmt + '）' };
    const sync = await chrome.storage.sync.get(['spreadsheets']);
    const target = (sync.spreadsheets || []).find(x => x && x.id === sheetId);
    if (!target) return { sent: false, reason: '送信先（sheetId）が見つかりません' };
    // 普段の「送る」ボタンと同じ整形・同じ送信経路（exportToSpreadsheet を共有）
    const res = await exportToSpreadsheet(data, _siteForData(data), colors, target, separateCost === null ? { quiet: true } : { quiet: true, shippingCost: separateCost });
    if (res && res.sent) {
      _junkaiSent.set(data.url, res.accepted);
      return { sent: true, accepted: res.accepted };
    }
    return { sent: false, reason: (res && res.reason) || '送信できませんでした' };
  }

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (!request || (request.action !== 'junkaiInspect' && request.action !== 'junkaiSend')) return false;
    // 自拡張機能（background.js）経由のものだけ受け付ける
    if (!sender || sender.id !== chrome.runtime.id) return false;
    const task = request.action === 'junkaiInspect' ? _junkaiInspect(request.conditions) : _junkaiSend(request.sheetId, request.shippingYen, request.shippingMode);
    task.then(sendResponse, (e) => sendResponse(
      request.action === 'junkaiInspect'
        ? { ready: false, error: String((e && e.message) || e) }
        : { sent: false, reason: '内部エラー: ' + String((e && e.message) || e) }
    ));
    return true;
  });

  // ページ上の要素をハイライト表示する関数
  function highlightPageElements() {
    _log('🎨 ページ要素のハイライト開始');

    // 除外キーワードと注目キーワードを取得
    const excludeKeywords = Array.isArray(settings.alertKeywords) ? settings.alertKeywords.filter(k => k.trim()) : (typeof settings.alertKeywords === 'string' && settings.alertKeywords ? settings.alertKeywords.split('\n').filter(k => k.trim()) : []);
    const attentionKeywords = Array.isArray(settings.popupKeywords) ? settings.popupKeywords.filter(k => k.trim()) : (typeof settings.popupKeywords === 'string' && settings.popupKeywords ? settings.popupKeywords.split('\n').filter(k => k.trim()) : []);

    if (excludeKeywords.length === 0 && attentionKeywords.length === 0) {
      _log('⚠️ キーワード設定なし');
      return { foundExcludeKeywords: [], foundAttentionKeywords: [] };
    }

    // 検出されたキーワードを記録
    const foundExcludeKeywords = new Set();
    const foundAttentionKeywords = new Set();

    // タイトルと説明文をハイライト
    const highlightText = (element, keywords, color, isExclude) => {
      if (!element) return;

      // テキストノードを直接処理
      const walker = document.createTreeWalker(
        element,
        NodeFilter.SHOW_TEXT,
        null,
        false
      );

      const textNodes = [];
      let node;
      while (node = walker.nextNode()) {
        // 2026-11-11: <style>/<script> の中身は書き換えない（ヤフオク説明文の shadowRoot に style がある）
        const ptag = node.parentNode && node.parentNode.nodeName ? node.parentNode.nodeName.toUpperCase() : '';
        if (ptag === 'STYLE' || ptag === 'SCRIPT') continue;
        textNodes.push(node);
      }

      textNodes.forEach(textNode => {
        const text = textNode.textContent;
        let hasMatch = false;
        // 2026-11-11: 元の文字を HTML として解釈させない（< や & を含む説明文が崩れないように）
        const _esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        let newHTML = _esc(text);

        keywords.forEach(keyword => {
          if (!keyword.trim()) return;
          // 特殊文字をエスケープ
          const escapedKeyword = keyword.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const regex = new RegExp(`(${escapedKeyword})`, 'gi');
          if (regex.test(text)) {
            hasMatch = true;
            const _escKw = _esc(keyword.trim()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            newHTML = newHTML.replace(new RegExp(`(${_escKw})`, 'gi'), `<mark style="background-color: ${color}; color: #000; padding: 2px 4px; border-radius: 2px;">$1</mark>`);

            // 検出されたキーワードを記録
            if (isExclude) {
              foundExcludeKeywords.add(keyword.trim());
            } else {
              foundAttentionKeywords.add(keyword.trim());
            }
          }
        });

        if (hasMatch) {
          const span = document.createElement('span');
          span.innerHTML = newHTML;
          textNode.parentNode.replaceChild(span, textNode);
          if (_isPayPaySite) _ppHighlights.push([span, textNode]);
        }
      });
    };

    // サイト別のセレクタでタイトル・説明文を検索してハイライト
    let titleSelectors = [];
    let descriptionSelectors = [];

    if (currentSite === 'mercari' || currentSite === 'mercari_shop') {
      titleSelectors = [
        'h1[data-testid="name"]',
        'h1.merBlock__title',
        'h2.item-name',
        'h1[class*="heading"]',
        'mer-heading[variant="headingM"]'
      ];
      descriptionSelectors = [
        '[data-testid="description"]',        // 2026-09-14: 実ページは <p data-testid="description"> のためタグ非依存にする（div/pre 指定は重複ハイライト防止のため削除）
        'div.item-description',
        'pre.item-description__inner',
        'mer-text[class*="description"]',
        'div[class*="ItemDescription"]'
      ];
    } else if (currentSite === 'rakuten') {
      titleSelectors = ['h1.item_name', 'h2.item_name', 'span.item_name'];
      descriptionSelectors = ['div.item_desc', 'div[class*="description"]'];
    } else if (currentSite === 'amazon') {
      titleSelectors = ['#productTitle', 'h1#title'];
      descriptionSelectors = ['#feature-bullets', '#productDescription'];
    } else if (currentSite === 'yahuoku') {
      // 2026-11-11: 現行ページは #itemTitle 内の h1。説明文は #description 内の shadowRoot（下で個別に処理）
      titleSelectors = ['#itemTitle h1', 'h1.ProductTitle__text', 'h1[class*="Title"]'];
      descriptionSelectors = ['div.ProductExplanation__commentBody'];
    } else if (currentSite === 'paypayfurima') {
      titleSelectors = [
        'h1[class*="Name"]',
        'h1.sc-',
        'h1[class*="name"]',
        'h1[class*="title"]',
        'h1[class*="Title"]',
        'h1',
        '[class*="ProductName"]',
        '[class*="productName"]',
        '[class*="ItemName"]',
        '[class*="itemName"]'
      ];
      descriptionSelectors = [
        '[class*="ItemText__Text"]',          // 2026-11-11: 現行ページの説明文（ページ内で1つだけ）
        'div[class*="Description"]',
        'p[class*="description"]',
        '[class*="ProductDescription"]',
        '[class*="itemDescription"]',
        'pre[class*="description"]'
      ];
    } else if (currentSite === 'rakuma') {
      titleSelectors = [
        'h1.item__name',                      // 2026-11-11: 現行ページの商品名
        'h1[class*="item-name"]',
        'h1.item_name',
        'h1.item-name',
        'h1',
        '.item-name',
        '[class*="ItemName"]',
        '[class*="itemName"]'
      ];
      descriptionSelectors = [
        'div[class*="item-description"]',
        'pre.description',
        '.item-description',
        '[class*="ItemDescription"]',
        '[class*="itemDescription"]',
        'pre[class*="description"]'
      ];
    }

    // タイトルをハイライト
    _log('🔍 キーワード検索:', { excludeKeywords, attentionKeywords });
    let titleFound = false;
    titleSelectors.forEach(selector => {
      const element = document.querySelector(selector);
      if (element) {
        const text = element.textContent?.trim() || '';
        _log('✅ タイトル要素発見:', selector, 'テキスト:', text.substring(0, 80));

        // テキストが実際に存在する場合のみハイライト
        if (text.length > 5) {
          highlightText(element, excludeKeywords, '#ffcccc', true); // 薄い赤（除外）
          highlightText(element, attentionKeywords, '#ffeb3b', false); // 濃い黄色（注目）
          titleFound = true;
        } else {
          console.warn('⚠️ タイトル要素はあるがテキストが空:', selector);
        }
      }
    });

    // タイトルが見つからない場合は、より広範囲に検索
    if (!titleFound) {
      console.warn('⚠️ タイトルセレクタで要素が見つからなかったため、汎用検索を実行');
      const allH1 = document.querySelectorAll('h1, h2');
      _log('🔍 h1/h2要素数:', allH1.length);

      // 優先度順に検索：1) item/titleクラス名を持つ要素 2) キーワードを含む要素
      const candidates = [];

      for (let index = 0; index < allH1.length; index++) {
        const h1 = allH1[index];
        const text = h1.textContent?.trim() || '';
        _log(`🔍 h${index}: テキスト長=${text.length}, 内容="${text.substring(0, 80)}", class="${h1.className}"`);

        // 商品タイトルらしい長さ（15文字以上、200文字以下）
        if (text.length >= 15 && text.length < 200) {
          const textLower = text.toLowerCase();
          const hasKeyword = [...excludeKeywords, ...attentionKeywords].some(kw =>
            kw && kw.trim() && (text.includes(kw.trim()) || textLower.includes(kw.trim().toLowerCase()))
          );
          const isItemTitle = h1.className && (h1.className.includes('item') || h1.className.includes('title') || h1.className.includes('name'));

          if (hasKeyword || isItemTitle) {
            const priority = isItemTitle ? 1 : 2; // クラス名があるものを優先
            candidates.push({ element: h1, text, hasKeyword, isItemTitle, priority });
            _log(`📌 候補追加: priority=${priority}, text="${text.substring(0, 50)}"`);
          }
        }
      }

      // 優先度順にソートして最優先の要素をハイライト
      if (candidates.length > 0) {
        candidates.sort((a, b) => a.priority - b.priority);
        const best = candidates[0];
        _log('✅ hタイトル発見（汎用）:', best.text.substring(0, 80), 'hasKeyword:', best.hasKeyword, 'isItemTitle:', best.isItemTitle);
        highlightText(best.element, excludeKeywords, '#ffcccc', true);
        highlightText(best.element, attentionKeywords, '#ffeb3b', false);
        titleFound = true;
      }
    }

    // それでも見つからない場合、商品名らしいテキストを持つ要素を探す
    // 2026-11-11: ヤフオクはページ全体を拾うとおすすめ欄等に反応するため対象外
    if (!titleFound && (currentSite === 'rakuma' || currentSite === 'paypayfurima')) {
      console.warn('⚠️ h1/h2でも見つからなかったため、商品名を直接検索');
      const allElements = document.querySelectorAll('div, span, p');
      allElements.forEach(el => {
        const text = el.textContent?.trim() || '';
        // 商品タイトルっぽい長さと内容（【】で始まる、または長めのテキスト）
        if ((text.startsWith('【') || text.length > 20) && text.length < 300 && el.children.length === 0) {
          // キーワードが含まれているかチェック
          const hasKeyword = [...excludeKeywords, ...attentionKeywords].some(kw => text.includes(kw));
          if (hasKeyword) {
            _log('✅ 商品名らしき要素発見:', text.substring(0, 80));
            highlightText(el, excludeKeywords, '#ffcccc', true);
            highlightText(el, attentionKeywords, '#ffeb3b', false);
            titleFound = true;
          }
        }
      });
    }

    // 説明文をハイライト
    let descFound = false;
    descriptionSelectors.forEach(selector => {
      const element = document.querySelector(selector);
      if (element) {
        _log('✅ 説明文要素発見:', selector, element.textContent.substring(0, 50));
        highlightText(element, excludeKeywords, '#ffcccc', true); // 薄い赤（除外）
        highlightText(element, attentionKeywords, '#ffeb3b', false); // 濃い黄色（注目）
        descFound = true;
      }
    });

    // 2026-11-11: ヤフオクの説明文は #description 内の shadowRoot にある
    if (!descFound && currentSite === 'yahuoku') {
      const box = document.getElementById('description');
      const host = box && Array.from(box.querySelectorAll('*')).find(el => el.shadowRoot);
      if (host && host.shadowRoot) {
        _log('✅ 説明文要素発見: #description shadowRoot');
        highlightText(host.shadowRoot, excludeKeywords, '#ffcccc', true);
        highlightText(host.shadowRoot, attentionKeywords, '#ffeb3b', false);
        descFound = true;
      }
    }

    // 説明文が見つからない場合も、より広範囲に検索
    if (!descFound && (currentSite === 'rakuma' || currentSite === 'paypayfurima')) {
      console.warn('⚠️ 説明文セレクタで要素が見つからなかったため、汎用検索を実行');
      const allPre = document.querySelectorAll('pre, div[class*="description"], div[class*="Description"]');
      allPre.forEach(el => {
        if (el.textContent && el.textContent.length > 50) {
          _log('✅ 説明文発見（汎用）:', el.textContent.substring(0, 50));
          highlightText(el, excludeKeywords, '#ffcccc', true);
          highlightText(el, attentionKeywords, '#ffeb3b', false);
        }
      });
    }

    _log('✅ ハイライト完了');
    _log('📝 検出されたキーワード:', {
      exclude: Array.from(foundExcludeKeywords),
      attention: Array.from(foundAttentionKeywords)
    });

    // 検出されたキーワードを返す
    return {
      foundExcludeKeywords: Array.from(foundExcludeKeywords),
      foundAttentionKeywords: Array.from(foundAttentionKeywords)
    };
  }

  // アラートの判定だけを行う関数（DOMには触らない）。cfg は設定オブジェクト（settings 本体、または巡回君の条件を重ねたコピー）。
  // showAlertBadges（描画）と、巡回君からの問い合わせ（junkaiInspect）の両方から使う。
  function computeAlerts(data, keywordInfo, cfg) {
    const alerts = [];

    // キーワード検出アラートを追加
    if (keywordInfo) {
      if (keywordInfo.foundExcludeKeywords && keywordInfo.foundExcludeKeywords.length > 0) {
        alerts.push({
          type: 'error',
          icon: '🚫',
          title: '除外キーワード検出',
          message: keywordInfo.foundExcludeKeywords.join(', ')
        });
      }

      if (keywordInfo.foundAttentionKeywords && keywordInfo.foundAttentionKeywords.length > 0) {
        alerts.push({
          type: 'warning',
          icon: '⚠️',
          title: '注目キーワード検出',
          message: keywordInfo.foundAttentionKeywords.join(', ')
        });
      }
    }

    // 除外セラーのチェック（完全一致のみ。部分一致は誤検知するため使わない）
    if (data.seller && Array.isArray(cfg.excludeSellerIds) && cfg.excludeSellerIds.length > 0) {
      const sellerId = data.seller.toString().trim().toLowerCase();
      const isExcludedSeller = cfg.excludeSellerIds.some(id =>
        id && id.toString().trim().toLowerCase() === sellerId
      );
      if (isExcludedSeller) {
        alerts.push({
          type: 'error',
          icon: '🚫',
          title: '除外セラー',
          message: data.seller
        });
      }
    }

    // 除外配送方法のチェック（部分一致。サイトごとに「普通郵便（定形、定形外）」のような表記揺れがあるため）
    if (data.shippingMethod && Array.isArray(cfg.excludeShippingMethods) && cfg.excludeShippingMethods.length > 0) {
      const shippingMethod = data.shippingMethod.toString();
      const matchedShippingMethods = cfg.excludeShippingMethods
        .map(word => (word || '').toString().trim())
        .filter(word => word && shippingMethod.includes(word));
      if (matchedShippingMethods.length > 0) {
        alerts.push({
          type: 'error',
          icon: '🚫',
          title: '除外配送方法',
          message: data.shippingMethod
        });
      }
    }

    // 発送元地域のチェック（北海道・沖縄）。shipFrom を持たないサイトでは何もしない
    if (data.shipFrom) {
      const shipFrom = data.shipFrom.toString();
      if (cfg.alertShipFromHokkaido !== false && shipFrom.includes('北海道')) {
        alerts.push({
          type: 'warning',
          icon: '⚠️',
          title: '発送元: 北海道',
          message: shipFrom
        });
      }
      if (cfg.alertShipFromOkinawa !== false && shipFrom.includes('沖縄')) {
        alerts.push({
          type: 'warning',
          icon: '⚠️',
          title: '発送元: 沖縄',
          message: shipFrom
        });
      }
    }

    // 悪い評価率のチェック
    if (cfg.alertBadRate && data.badRate) {
      const badRate = parseFloat(data.badRate);
      if (!isNaN(badRate) && badRate >= cfg.alertBadRate) {
        alerts.push({
          type: 'error',
          icon: '🚨',
          title: '悪い評価率が高い',
          message: `${badRate}% (基準: ${cfg.alertBadRate}%以上)`
        });
      }
    }

    // ヤフオク: 即決価格なし・送料が読めない警告
    if (data.platform === 'yahuoku') {
      if (data.noBuyNow) {
        alerts.push({
          type: 'warning',
          icon: '⚠️',
          title: '即決価格なし',
          message: '即決価格がありません。現在価格＋送料で送信します。'
        });
      }
      if (data.shippingUnreadable) {
        alerts.push({
          type: 'error',
          icon: '🚫',
          title: '送料が読めません',
          message: '送料が数字で読めません（着払い・未定など）。送信時に送料の入力を求めます（「内容確認」で価格を直して送ることもできます）。'
        });
      }
    }

    // 評価件数のチェック（0件も含む）
    const frimaPlatforms = ['mercari', 'mercari_shop', 'yahuoku', 'paypayfurima', 'rakuma'];
    const isFrimaPlatform = frimaPlatforms.includes(data.platform);

    if (cfg.alertLowReviewCount !== null && cfg.alertLowReviewCount !== undefined &&
        data.reviewCount !== null && data.reviewCount !== undefined && data.reviewCount !== '') {
      const reviewCount = parseInt(data.reviewCount);
      if (!isNaN(reviewCount) && reviewCount <= cfg.alertLowReviewCount) {
        alerts.push({
          type: 'warning',
          icon: '⚠️',
          title: '評価件数が少ない',
          message: `${reviewCount}件 (基準: ${cfg.alertLowReviewCount}件以下)`
        });
      }
    } else if (isFrimaPlatform && (data.reviewCount === null || data.reviewCount === undefined || data.reviewCount === '')) {
      // フリマサイトで評価件数が取得できなかった場合
      alerts.push({
        type: 'warning',
        icon: '⚠️',
        title: '評価件数が取得できませんでした',
        message: '出品者の評価件数を取得できませんでした。手動で確認してください'
      });
    }

    // 出品経過日数のチェック（ヤフオクの場合は終了までの残り日数）
    if (cfg.alertDaysFromListing && data.listedElapsedDays) {
      const days = parseFloat(data.listedElapsedDays);

      // ヤフオクの場合は終了までの残り日数として扱う
      if (data.platform === 'yahuoku') {
        if (!isNaN(days) && days >= 0) {
          alerts.push({
            type: 'info',
            icon: '⏰',
            title: '終了まで残り時間',
            message: `残り ${Math.ceil(days)} 日`
          });
        }
      } else {
        // フリマサイトの場合は出品からの経過日数
        if (!isNaN(days) && days >= cfg.alertDaysFromListing) {
          alerts.push({
            type: 'info',
            icon: '📅',
            title: '出品から時間が経過',
            message: `${Math.floor(days)}日経過 (基準: ${cfg.alertDaysFromListing}日以上)`
          });
        }
      }
    }

    // 更新経過日数のチェック（ヤフオクでは表示しない）
    if (data.platform !== 'yahuoku' && cfg.alertDaysFromUpdate && data.updatedElapsedDays) {
      const elapsedDays = parseFloat(data.updatedElapsedDays);
      if (!isNaN(elapsedDays) && elapsedDays >= cfg.alertDaysFromUpdate) {
        alerts.push({
          type: 'info',
          icon: '🔄',
          title: '更新から時間が経過',
          message: `${Math.floor(elapsedDays)}日経過 (基準: ${cfg.alertDaysFromUpdate}日以上)`
        });
      }
    }

    // 送料負担のチェック（無料以外をアラート）
    if (data.shippingPayer) {
      const shippingPayer = data.shippingPayer.toString();
      _log('📦 送料負担チェック:', shippingPayer);

      if (_isBuyerPaidShipping(shippingPayer)) {
        _log('⚠️ 送料負担アラート発動:', shippingPayer);
        alerts.push({
          type: 'warning',
          icon: '💰',
          title: '送料購入者負担',
          message: _needsShippingInput(data) ? `${shippingPayer}（送信時に送料の入力を求めます）` : `${shippingPayer}`
        });
      }
    }

    // 発送日数のチェック（4〜7日、または8日以上）
    if (cfg.alertHandlingDays && data.handlingDays) {
      const handlingDaysText = data.handlingDays.toString();
      const rangeMatch = handlingDaysText.match(/(\d+)[〜～~](\d+)/);
      const singleMatch = handlingDaysText.match(/(\d+)/);

      let maxDays = 0;
      if (rangeMatch) {
        maxDays = parseInt(rangeMatch[2]);
      } else if (singleMatch) {
        maxDays = parseInt(singleMatch[1]);
      }

      if (maxDays >= 8) {
        alerts.push({
          type: 'error',
          icon: '🚨',
          title: '発送日数がとても長い',
          message: `${handlingDaysText}（8日以上）`
        });
      } else if (maxDays >= 4) {
        alerts.push({
          type: 'warning',
          icon: '📦',
          title: '発送日数が長い',
          message: `${handlingDaysText}`
        });
      }
    }

    return alerts;
  }

  // アラートバッジを表示する関数（フリマサイト用）
  function showAlertBadges(data, keywordInfo) {
    if (!data) return;

    _log('🚨 アラートバッジ表示開始');

    // 既存のアラートコンテナを削除
    const existing = document.getElementById('unified-scraper-alerts');
    if (existing) existing.remove();

    const alerts = computeAlerts(data, keywordInfo, settings);

    if (alerts.length === 0) {
      _log('✅ アラート条件に該当なし');
      return;
    }

    // アラートコンテナを作成
    const alertContainer = document.createElement('div');
    alertContainer.id = 'unified-scraper-alerts';
    alertContainer.style.cssText = `
      position: fixed;
      top: 60px;
      left: 10px;
      z-index: 100000;
      max-width: 280px;
      background: white;
      border-radius: 6px;
      box-shadow: 0 4px 16px rgba(0,0,0,0.2);
      padding: 8px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      cursor: move;
      animation: slideInLeft 0.3s ease-out;
      font-size: 12px;
    `;

    // ヘッダー（ドラッグハンドル + 閉じるボタン）
    const header = document.createElement('div');
    header.style.cssText = `
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 4px;
      padding: 2px 2px 6px 2px;
      border-bottom: 1px solid #e0e0e0;
      cursor: move;
    `;

    const title = document.createElement('div');
    title.textContent = '⚠️ アラート';
    title.style.cssText = `
      font-size: 11px;
      font-weight: 700;
      color: #424242;
    `;

    const closeButton = document.createElement('button');
    closeButton.textContent = '×';
    closeButton.style.cssText = `
      background: none;
      border: none;
      color: #757575;
      font-size: 16px;
      cursor: pointer;
      padding: 0;
      width: 16px;
      height: 16px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 2px;
      transition: all 0.2s;
    `;

    closeButton.addEventListener('mouseenter', () => {
      closeButton.style.backgroundColor = '#f5f5f5';
      closeButton.style.color = '#000';
    });

    closeButton.addEventListener('mouseleave', () => {
      closeButton.style.backgroundColor = 'transparent';
      closeButton.style.color = '#757575';
    });

    closeButton.addEventListener('click', (e) => {
      e.stopPropagation();
      alertContainer.remove();
    });

    header.appendChild(title);
    header.appendChild(closeButton);
    alertContainer.appendChild(header);

    // アラート一覧
    alerts.forEach(alert => {
      const bgColor = alert.type === 'error' ? '#ffebee' : alert.type === 'warning' ? '#fff3e0' : '#e3f2fd';
      const borderColor = alert.type === 'error' ? '#f44336' : alert.type === 'warning' ? '#ff9800' : '#2196F3';
      const textColor = alert.type === 'error' ? '#c62828' : alert.type === 'warning' ? '#e65100' : '#1565c0';

      const alertBox = document.createElement('div');
      alertBox.style.cssText = `
        background: ${bgColor};
        border-left: 3px solid ${borderColor};
        border-radius: 3px;
        padding: 6px 8px;
        margin-bottom: 6px;
        box-shadow: 0 1px 4px rgba(0,0,0,0.1);
        display: flex;
        align-items: start;
        gap: 6px;
      `;

      alertBox.innerHTML = `
        <span style="font-size: 14px; flex-shrink: 0;">${alert.icon}</span>
        <div style="flex: 1;">
          <div style="font-weight: 700; color: ${textColor}; font-size: 11px; margin-bottom: 2px;">${alert.title}</div>
          <div style="font-size: 10px; color: #424242; line-height: 1.3;">${alert.message}</div>
        </div>
      `;

      alertContainer.appendChild(alertBox);
    });

    // ドラッグ機能を追加
    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let containerStartLeft = 10;
    let containerStartTop = 60;

    header.addEventListener('mousedown', (e) => {
      isDragging = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      containerStartLeft = parseInt(alertContainer.style.left);
      containerStartTop = parseInt(alertContainer.style.top);
      alertContainer.style.cursor = 'grabbing';
      e.preventDefault();
    });

    document.addEventListener('mousemove', (e) => {
      if (!isDragging || !alertContainer.isConnected) return; // 再描画で外された古いバッジのリスナーは何もしない

      const deltaX = e.clientX - dragStartX;
      const deltaY = e.clientY - dragStartY;
      const newLeft = containerStartLeft + deltaX;
      const newTop = containerStartTop + deltaY;

      alertContainer.style.left = `${Math.max(0, Math.min(newLeft, window.innerWidth - alertContainer.offsetWidth))}px`;
      alertContainer.style.top = `${Math.max(0, Math.min(newTop, window.innerHeight - alertContainer.offsetHeight))}px`;
    });

    document.addEventListener('mouseup', () => {
      if (!isDragging) return;
      isDragging = false;
      alertContainer.style.cursor = 'move';
    });

    // アニメーションのスタイルを追加
    if (!document.getElementById('unified-scraper-alert-styles')) {
      const style = document.createElement('style');
      style.id = 'unified-scraper-alert-styles';
      style.textContent = `
        @keyframes slideInLeft {
          from {
            transform: translateX(-300px);
            opacity: 0;
          }
          to {
            transform: translateX(0);
            opacity: 1;
          }
        }
      `;
      document.head.appendChild(style);
    }

    document.body.appendChild(alertContainer);
    _log(`✅ アラートバッジ ${alerts.length}個表示完了`);
  }

  // ページ上の要素を直接ハイライトする関数（フリマサイト用）
  function highlightAlertElements(data) {
    if (!data) return;

    _log('🎨 ページ要素のハイライト開始');

    // ハイライト用のヘルパー関数（テキスト部分のみをハイライト）
    const addTextHighlight = (element, pattern, type) => {
      if (!element || element.dataset.scraperHighlighted) return false;

      const colors = {
        error: '#ffcccc',    // 薄い赤（除外）
        warning: '#ff5252',  // 赤（警告：評価件数、発送日数）
        info: '#ff5252'      // 赤（情報：出品日、更新日）
      };

      const bgColor = colors[type] || colors.warning;

      // テキストノードを探索
      const walker = document.createTreeWalker(
        element,
        NodeFilter.SHOW_TEXT,
        null,
        false
      );

      const textNodes = [];
      let node;
      while (node = walker.nextNode()) {
        if (pattern.test(node.textContent)) {
          textNodes.push(node);
        }
      }

      if (textNodes.length === 0) return false;

      // マッチしたテキストノードだけをハイライト
      textNodes.forEach(textNode => {
        const text = textNode.textContent;
        const match = text.match(pattern);
        if (match) {
          const newHTML = text.replace(pattern, `<mark style="background-color: ${bgColor}; color: #000; padding: 2px 4px; border-radius: 2px;">$1</mark>`);
          const span = document.createElement('span');
          span.innerHTML = newHTML;
          textNode.parentNode.replaceChild(span, textNode);
          if (_isPayPaySite) _ppHighlights.push([span, textNode]);
        }
      });

      element.dataset.scraperHighlighted = 'true';
      return true;
    };

    // フリマサイト共通のハイライト処理
    if (currentSite === 'mercari' || currentSite === 'mercari_shop' || currentSite === 'yahuoku' || currentSite === 'paypayfurima' || currentSite === 'rakuma') {
      _log('🔍 フリマサイトのアラート要素を検索中...', currentSite);

      // 悪い評価率のハイライト（評価率の数字だけ）
      if (settings.alertBadRate && data.badRate) {
        const badRate = parseFloat(data.badRate);
        if (!isNaN(badRate) && badRate >= settings.alertBadRate) {
          _log('🚨 悪い評価率検出:', badRate);

          // 評価率を含む要素を探す
          const allElements = document.querySelectorAll('*');
          allElements.forEach(el => {
            if (el.children.length > 2) return; // リーフ要素のみ
            const text = el.textContent?.trim() || '';
            // 「31件」または「31」のパターン（評価セクション内）
            if (text.match(/^\d+件?$/) || (text.match(/^\d+$/) && el.closest('[class*="rating"]'))) {
              const pattern = /(\d+件?)/;
              addTextHighlight(el, pattern, 'error');
            }
          });
        }
      }

      // 評価件数のハイライト（件数の数字だけ、0件も含む）
      if (settings.alertLowReviewCount !== null && settings.alertLowReviewCount !== undefined &&
          data.reviewCount !== null && data.reviewCount !== undefined && data.reviewCount !== '') {
        const reviewCount = parseInt(data.reviewCount);
        if (!isNaN(reviewCount) && reviewCount <= settings.alertLowReviewCount) {
          _log('⚠️ 評価件数少ない:', reviewCount, '基準:', settings.alertLowReviewCount);

          // 評価件数を含む要素を探す（より広範囲に）
          const allElements = document.querySelectorAll('*');
          allElements.forEach(el => {
            if (el.children.length > 2) return; // リーフ要素のみ
            const text = el.textContent?.trim() || '';

            // 「31」だけの場合や「31件」の場合に対応
            if ((text === data.reviewCount.toString() || text === `${data.reviewCount}件`) && !el.dataset.scraperHighlighted) {
              _log('✅ 評価件数要素発見:', text, el.tagName);
              const pattern = text.includes('件') ? /(\d+件)/ : /(\d+)/;
              addTextHighlight(el, pattern, 'warning');
            }
          });
        }
      }

      // 発送日数のハイライト（日数部分だけ）
      _log('📦 発送日数チェック開始 - settings.alertHandlingDays:', settings.alertHandlingDays, 'data.handlingDays:', data.handlingDays);

      // 発送日数を含む要素を探す（設定に関わらず4日以上の範囲をハイライト）
      const allElements = document.querySelectorAll('*');
      let foundShippingDays = false;

      allElements.forEach(el => {
        // 子要素が少ない（リーフに近い）要素のみをチェック
        if (el.children.length > 3) return;

        const text = el.textContent?.trim() || '';

        // 「4〜7日で発送」「4～7日で発送」「4~7日で発送」（半角・全角チルダ対応）
        const match = text.match(/(\d+)[〜～~](\d+)日(で発送)?/);
        if (match && text.length < 50) { // テキストが短い要素のみ（精度向上）
          const minDays = parseInt(match[1]);
          const maxDays = parseInt(match[2]);

          // 最大日数が4日以上の場合
          if (maxDays >= 4 || (settings.alertHandlingDays && maxDays >= settings.alertHandlingDays)) {
            _log('✅ 発送日数ハイライト対象:', text, 'element:', el.tagName, 'children:', el.children.length);
            const pattern = /(\d+[〜～~]\d+日(で発送)?)/;
            const highlightType = maxDays >= 8 ? 'error' : 'warning';
            const highlighted = addTextHighlight(el, pattern, highlightType);
            if (highlighted) {
              foundShippingDays = true;
              _log('🎨 発送日数ハイライト成功');
            }
          }
        }
      });

      if (!foundShippingDays) {
        console.warn('⚠️ 発送日数の要素が見つかりませんでした');
      }

      // 送料負担のハイライト（購入者負担の場合）
      _log('💰 送料負担ハイライト開始 - shippingPayer:', data.shippingPayer);

      if (data.shippingPayer) {
        const shippingPayer = data.shippingPayer.toString();

        if (_isBuyerPaidShipping(shippingPayer)) {
          _log('💰 送料負担ページハイライト対象:', shippingPayer);

          // 送料・配送料関連の要素を検索
          const allElements = document.querySelectorAll('*');
          let foundShipping = false;

          allElements.forEach(el => {
            if (el.children.length > 3) return;
            const text = el.textContent?.trim() || '';

            // 送料関連キーワード + 購入者負担パターン
            const hasShippingKeyword = text.match(/送料|配送料|配送の方法|発送方法/);
            const hasPaidPattern =
              text.includes('購入者') ||
              text.includes('落札者') ||
              text.includes('着払') ||
              text.includes('別途') ||
              text.match(/送料.*\d+円/) ||
              text.includes('送料別');

            if (hasShippingKeyword && hasPaidPattern && text.length < 100) {
              _log('✅ 送料負担要素発見:', text);
              // 購入者負担・着払いなどをハイライト
              const pattern = /(購入者負担|落札者負担|着払い|送料別|送料\d+円)/;
              if (pattern.test(text)) {
                addTextHighlight(el, pattern, 'warning');
                foundShipping = true;
              }
            }
          });

          if (!foundShipping) {
            console.warn('⚠️ 送料負担の要素が見つかりませんでした');
          }
        }
      }

      // 出品日のハイライト（日数部分だけ）
      if (data.platform !== 'yahuoku' && settings.alertDaysFromListing && data.listedElapsedDays) { // ヤフオクは残り日数のため除外
        const elapsedDays = parseFloat(data.listedElapsedDays);
        if (!isNaN(elapsedDays) && elapsedDays >= settings.alertDaysFromListing) {
          _log('📅 出品経過日数:', elapsedDays);

          // 出品日時の日付部分だけをハイライト
          const allElements = document.querySelectorAll('*');
          allElements.forEach(el => {
            if (el.children.length > 2) return; // リーフ要素のみ
            const text = el.textContent?.trim() || '';
            // 「210日前」のような形式を探す
            const daysMatch = text.match(/\d+日前/);
            if (daysMatch && !el.dataset.scraperHighlighted) {
              const days = parseInt(daysMatch[0]);
              if (days >= settings.alertDaysFromListing) {
                _log('✅ 出品日要素発見:', text);
                const pattern = /(\d+日前)/;
                addTextHighlight(el, pattern, 'info');
              }
            }
          });
        }
      }

      // 更新日のハイライト（日数部分だけ）
      if (settings.alertDaysFromUpdate && data.updatedElapsedDays) {
        const elapsedDays = parseFloat(data.updatedElapsedDays);
        if (!isNaN(elapsedDays) && elapsedDays >= settings.alertDaysFromUpdate) {
          _log('🔄 更新経過日数:', elapsedDays);

          // 更新日時の日付部分だけをハイライト
          const allElements = document.querySelectorAll('*');
          allElements.forEach(el => {
            if (el.children.length > 2) return; // リーフ要素のみ
            const text = el.textContent?.trim() || '';
            // 「149日前」のような形式を探す
            const daysMatch = text.match(/\d+日前/);
            if (daysMatch && !el.dataset.scraperHighlighted) {
              const days = parseInt(daysMatch[0]);
              if (days >= settings.alertDaysFromUpdate) {
                _log('✅ 更新日要素発見:', text);
                const pattern = /(\d+日前)/;
                addTextHighlight(el, pattern, 'info');
              }
            }
          });
        }
      }
    }

    _log('✅ ページ要素のハイライト完了');
  }

  // ローディング表示を作成
  const loadingIndicator = document.createElement('div');
  loadingIndicator.id = 'unified-scraper-loading';
  loadingIndicator.innerHTML = '商品情報を取得中...';

  const loadingStyles = {
    position: 'fixed',
    zIndex: '9999',
    padding: '12px 20px',
    backgroundColor: '#f5f5f5',
    color: '#666',
    border: '2px solid #ddd',
    borderRadius: '8px',
    fontSize: '14px',
    fontWeight: 'bold',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.1)'
  };

  // 位置設定
  if (settings.buttonPosition === 'top-right') {
    loadingStyles.top = currentSite === 'ebay' ? '150px' : '150px';
    loadingStyles.right = '20px';
  } else if (settings.buttonPosition === 'bottom-right') {
    loadingStyles.bottom = '20px';
    loadingStyles.right = '20px';
  }

  Object.assign(loadingIndicator.style, loadingStyles);
  document.body.appendChild(loadingIndicator);

  // PayPayフリマ: 待っている間に商品ページ以外へ移ったら読み込み表示を隠す
  const _ppSleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  const _ppToggleLoading = () => { loadingIndicator.style.display = _paypayItemId(location.pathname) ? '' : 'none'; };
  if (_isPayPaySite) {
    window.addEventListener('us-url-change', _ppToggleLoading);
    window.addEventListener('popstate', _ppToggleLoading);
    _ppToggleLoading();
  }
  // PayPayフリマ: 表示がいまのURLの商品に切り替わるまで待つ。別の商品や検索に移ったら追いかける
  async function _ppWaitReady() {
    for (;;) {
      if (!_paypayItemId(location.pathname)) {
        loadingIndicator.style.display = 'none';
        await _ppWaitItemUrl();
        loadingIndicator.style.display = '';
      }
      const id = _paypayItemId(location.pathname);
      const t0 = Date.now();
      let ready = false;
      let fallback = false; // 直接読み込みで、切り替わりを確認できないまま進んだ
      while (_paypayItemId(location.pathname) === id) {
        // 移動していない直接読み込みは古い表示がありえないので、10秒で確認できなくても従来どおり進む
        if (_paypayPageReady(id)) { ready = true; break; }
        if (!_ppNavigated && Date.now() - t0 >= 10000) { ready = fallback = true; break; }
        if (Date.now() - t0 >= 30000) loadingIndicator.style.display = 'none';
        await _ppSleep(250);
      }
      if (!ready) continue;
      // 出品日時のデータ（page-data-bridge-paypay.js）を最大3秒だけ待つ
      const t1 = Date.now();
      while (_paypayItemId(location.pathname) === id && !_getPayPayPageDates() && Date.now() - t1 < 3000) await _ppSleep(250);
      // 日付を待つ間に画面が書き換わり始めていないか、抽出の直前にもう一度確かめる
      if (_paypayItemId(location.pathname) === id && (_paypayPageReady(id) || (fallback && !_ppNavigated))) return;
      await _ppSleep(250);
    }
  }

  // ページ読み込み待機
  if (currentSite === 'mercari' || currentSite === 'mercari_shop') {
    // メルカリ: MutationObserverで主要DOM要素が揃った瞬間に抽出開始
    _log('⏱️ メルカリDOM監視を開始...');
    const _isMercariReady = () => {
      const titleEl = document.querySelector('h1[class*="heading"]') || document.querySelector('[data-testid="name"]');
      const hasTitle = titleEl && titleEl.textContent?.trim();
      const priceEl = document.querySelector('meta[name="product:price:amount"]') || document.querySelector('[data-testid="price"]');
      const hasPrice = priceEl && (priceEl.content?.trim() || priceEl.textContent?.trim());
      const hasLdjson = document.querySelector('script[type="application/ld+json"]');
      // 出品日時を必須にする（更新日時は「一度も更新されていない商品」に存在しないため必須にしない）
      // ページ内データ（page-data-bridge.js）が取れていれば日時は揃っているとみなす
      const _pageItem = _getMercariPageItem();
      const hasDates = document.querySelector('span[data-testid="出品日時"]') || document.querySelector('span[data-testid="開始日時"]') || (_pageItem && _pageItem.created);
      const hasSeller = document.querySelector('a[href^="/user/profile/"]') || document.querySelector('a[href^="/shops/profile/"]');
      const hasRating = document.querySelector('[data-testid="seller-link"]') || document.querySelector('[data-testid="shops-information"]') || document.querySelector('[data-testid="shops-profile-link"]');
      return hasTitle && hasPrice && hasLdjson && hasDates && hasSeller && hasRating;
    };

    // 既に揃っているかチェック
    if (!_isMercariReady()) {
      await new Promise((resolve) => {
        const observer = new MutationObserver(() => {
          if (_isMercariReady()) {
            clearTimeout(timeout);
            observer.disconnect();
            _log('✅ メルカリDOM準備完了');
            resolve();
          }
        });

        const timeout = setTimeout(() => {
          observer.disconnect();
          _log('⚠️ メルカリDOM監視タイムアウト（15秒）');
          resolve();
        }, 15000);

        const targetNode = document.body || document.documentElement;
        observer.observe(targetNode, { childList: true, subtree: true });
        // page-data-bridge.js（MAIN world）のデータ書き込みも検知（日時がDOMに出ない場合の準備完了判定用）
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-us-page-item'] });
      });
    } else {
      _log('✅ メルカリDOM即時準備完了');
    }

    // 画像読み込み用の追加待機（ユーザー設定）
    const mercariDelay = (settings.mercariLoadDelay || 0) * 1000;
    if (mercariDelay > 0) {
      _log(`⏱️ メルカリ画像読み込み待機中... (${mercariDelay / 1000}秒)`);
      await new Promise(resolve => setTimeout(resolve, mercariDelay));
    }
  } else {
    // メルカリ以外: 従来の固定待機
    let waitTime = currentSite === 'ebay' ? (settings.waitTime * 1000) :
                   currentSite === 'rakuten' ? (settings.checkDelay * 1000) : 2000;

    if (currentSite === 'ebay') {
      // カウントダウン表示
      let countdown = Math.ceil(waitTime / 1000);
      loadingIndicator.innerHTML = `商品情報を取得中... (${countdown}秒)`;

      const countdownInterval = setInterval(() => {
        countdown--;
        if (countdown > 0) {
          loadingIndicator.innerHTML = `商品情報を取得中... (${countdown}秒)`;
        } else {
          loadingIndicator.innerHTML = '商品情報を取得中... (もう少し)';
          clearInterval(countdownInterval);
        }
      }, 1000);
    }

    await new Promise(resolve => setTimeout(resolve, waitTime));

    // eBay用の追加待機
    if (currentSite === 'ebay') {
      let retryCount = 0;
      const maxRetries = 10;
      while (retryCount < maxRetries) {
        const itemSpecSection = document.querySelector('div[class*="ux-layout-section--itemDetails"]');
        if (itemSpecSection) {
          _log(`Item specificsセクションを検出 (${retryCount * 500}ms後)`);
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 500));
        retryCount++;
      }
    }

    // サイト別の読み込み待機時間を適用（秒→ミリ秒に変換）
    const loadDelays = {
      'amazon': (settings.amazonLoadDelay || 0) * 1000,
      'ebay': (settings.ebayLoadDelay || 0) * 1000,
      'rakuten': (settings.rakutenLoadDelay || 0) * 1000,
      'yahuoku': (settings.yahooLoadDelay || 0) * 1000,
      'yahooshopping': (settings.yahooLoadDelay || 0) * 1000,
      'paypayfurima': (settings.paypayLoadDelay || 0) * 1000,
      'rakuma': (settings.frilLoadDelay || 0) * 1000,
      'hardoff': (settings.hardoffLoadDelay || 0) * 1000
    };

    const delayMs = loadDelays[currentSite] || 0;
    if (delayMs > 0) {
      _log(`⏱️ ${currentSite}の画像読み込みを待機中... (${delayMs / 1000}秒)`);
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }

  if (_isPayPaySite) {
    await _ppWaitReady(); // ここから抽出までは await を挟まない
    window.removeEventListener('us-url-change', _ppToggleLoading);
    window.removeEventListener('popstate', _ppToggleLoading);
  }

  // 商品情報を抽出
  let extractedData = null;
  try {
    if (currentSite === 'ebay') {
      extractedData = extractEbayProductInfo();
    } else if (currentSite === 'rakuten') {
      extractedData = extractRakutenProductInfo(settings);
    } else if (currentSite === 'amazon') {
      extractedData = extractAmazonProductData();
    } else if (currentSite === 'mercari') {
      extractedData = await extractMercariProductData();
    } else if (currentSite === 'mercari_shop') {
      // メルカリショップは通常のメルカリと同じ構造なので、同じ関数を使用
      extractedData = await extractMercariProductData();
      // プラットフォーム名だけ変更
      if (extractedData && !extractedData.error) {
        extractedData.platform = 'mercari_shop';
      }
    } else if (currentSite === 'yahuoku') {
      extractedData = extractYahooProductData();
    } else if (currentSite === 'paypayfurima') {
      extractedData = extractPayPayProductData();
    } else if (currentSite === 'rakuma') {
      extractedData = extractFrilProductData();
    } else if (currentSite === 'yahooshopping') {
      extractedData = extractYahooShoppingProductData();
    } else if (currentSite === 'hardoff') {
      extractedData = extractHardoffProductData();
    }
    
    if (extractedData && extractedData.error) {
      loadingIndicator.remove();
      showNotification('エラー', extractedData.error, 'error', colors);
      return;
    }

    if (currentSite === 'amazon' && (!extractedData || !extractedData.asin || extractedData.asin === 'N/A')) {
      loadingIndicator.remove();
      showNotification('エラー', '商品情報の取得に失敗しました', 'error', colors);
      return;
    }

    if ((currentSite === 'mercari' || currentSite === 'mercari_shop' || currentSite === 'yahuoku' || currentSite === 'paypayfurima' || currentSite === 'rakuma') && (!extractedData || !extractedData.url)) {
      loadingIndicator.remove();
      showNotification('エラー', '商品情報の取得に失敗しました', 'error', colors);
      return;
    }
  } catch (error) {
    loadingIndicator.remove();
    showNotification('エラー', 'データの抽出に失敗しました: ' + error.message, 'error', colors);
    return;
  }

  loadingIndicator.remove();

  _log('✅ データ抽出完了、ボタン作成開始');

  // メルカリ: 出品日時/更新日時が未取得のまま抽出が完了した場合の保険。
  // バックグラウンドタブで開かれてDOM未描画のまま抽出されたケースを想定し、
  // タブが表示状態に戻った瞬間に一度だけ再スキャンする（ポーリングはしない）。
  // 注: 現状 UI 側に日時専用の常設バッジは無く、未取得警告は各送信系ボタンのクリック時に
  // _mercariRefillDates を呼ぶ形で対応済みのため、ここではデータの補完のみ行いUI再描画は行わない。
  // （未取得項目の visibilitychange 補完は、_armMercariVisibilityRefill の定義後（下のメルカリSPA対応ブロック末尾）で登録する）

  // ページ要素をハイライト表示（少し遅延させてDOM構築完了を待つ）
  let detectedKeywords = null;
  setTimeout(() => {
    if (_isPayPaySite && extractedData.url !== _paypayItemId(location.pathname)) return; // 移動後は前の商品の印を付けない
    try {
      _log('🎨 ハイライト実行開始（遅延後）');
      detectedKeywords = highlightPageElements();

      // フリマサイトの場合、キーワード検出結果をバッジに反映
      if ((currentSite === 'mercari' || currentSite === 'mercari_shop' || currentSite === 'yahuoku' || currentSite === 'paypayfurima' || currentSite === 'rakuma') && detectedKeywords) {
        const existingBadge = document.getElementById('unified-scraper-alerts');
        if (existingBadge) {
          existingBadge.remove();
        }
        showAlertBadges(extractedData, detectedKeywords);
      }
    } catch (error) {
      console.error('❌ ハイライト表示エラー:', error);
    }
  }, 500);

  // フリマサイトの場合、アラートバッジとページ要素ハイライトを表示
  if (currentSite === 'mercari' || currentSite === 'mercari_shop' || currentSite === 'yahuoku' || currentSite === 'paypayfurima' || currentSite === 'rakuma') {
    try {
      showAlertBadges(extractedData, null);

      // ページ要素ハイライトも少し遅延
      setTimeout(() => {
        if (_isPayPaySite && extractedData.url !== _paypayItemId(location.pathname)) return;
        try {
          _log('🚨 アラートハイライト実行開始（遅延後）');
          highlightAlertElements(extractedData);
        } catch (error) {
          console.error('❌ アラートハイライトエラー:', error);
        }
      }, 500);
    } catch (error) {
      console.error('❌ アラートバッジ表示エラー:', error);
    }
  }

  // ==========================================
  // メルカリ・PayPayフリマ: SPA遷移（別商品への移動）対応
  // 商品データは初回読み込み時に1回だけ抽出されるため、ページ内遷移後に前の商品のデータを
  // 送信・コピーしないよう、(1) 各ボタン操作前の照合（_mercariGuardData）と
  // (2) URL変化時の再抽出（_refreshMercariData）を行う。
  // ==========================================
  const _isMercariSite = (currentSite === 'mercari' || currentSite === 'mercari_shop');
  const _isSpaGuardSite = _isMercariSite || _isPayPaySite; // 前の商品のデータを送らないための照合をするサイト
  const _mercariUrlItemId = () => {
    if (_isPayPaySite) return _paypayItemId(location.pathname);
    const m = location.pathname.match(/\/item\/([a-zA-Z0-9]+)/) || location.pathname.match(/\/shops\/product\/([a-zA-Z0-9]+)/);
    return m ? m[1] : '';
  };
  // PayPayフリマ: URLが前の商品のまま画面が読み込み中（見出しが空）の間は、前の商品を送らない。
  // ただし直接読み込みで最初から見出しが無かった商品は、移動していない限りそのまま使える
  const _ppNoH1Id = (_isPayPaySite && !document.querySelector('h1')?.textContent.trim()) ? extractedData.url : '';
  const _ppShown = () => !_isPayPaySite || !!document.querySelector('h1')?.textContent.trim() ||
    (!_ppNavigated && !!_ppNoH1Id && _ppNoH1Id === _mercariUrlItemId());
  const _mercariNorm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const _mercariDomTitle = () => _mercariNorm(
    document.querySelector('h1[class*="heading"]')?.textContent ||
    document.querySelector('[data-testid="name"]')?.textContent || '');
  // canonical / og:url / ld+json のうち、新しい商品IDを含むものの数
  const _mercariIdEvidence = (id) => {
    let n = 0;
    if ((document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '').includes(id)) n++;
    if ((document.querySelector('meta[property="og:url"]')?.getAttribute('content') || '').includes(id)) n++;
    if ((document.querySelector('script[type="application/ld+json"]')?.textContent || '').includes(id)) n++;
    return n;
  };
  // ページ（DOM）が新しい商品に切り替わったか。
  // /item/ ページは page-data-bridge のデータ（React側・ID一致）が必須。さらにDOMのタイトルが
  // そのデータの name と一致、または canonical/og:url/ld+json に新ID があり前の商品とタイトルが変わっていること。
  const _mercariPageReady = (id, prevTitle) => {
    if (_mercariUrlItemId() !== id) return false;
    const title = _mercariDomTitle();
    if (!title) return false;
    const pi = _getMercariPageItem();
    if (/\/item\//.test(location.pathname) && !(pi && pi.id === id)) return false;
    if (pi && pi.name && _mercariNorm(pi.name) === title) return true;
    const ev = _mercariIdEvidence(id);
    return ev >= 1 && (title !== prevTitle || ev >= 2);
  };

  // 前の商品用のアラートバッジ・ハイライト・AI翻訳済み表示を消す
  function _clearMercariItemUi() {
    _closeMercariItemModals(); // 前の商品のデータを持つ AI結果モーダル・内容確認モーダルを閉じる
    try {
      if (_isPayPaySite) _ppRestoreHighlights();
      document.getElementById('unified-scraper-alerts')?.remove();
      document.querySelectorAll('mark[style*="padding: 2px 4px"]').forEach(mk => {
        const sp = mk.parentElement;
        if (sp && sp.tagName === 'SPAN' && Array.from(sp.childNodes).every(n => n.nodeType === 3 || (n.nodeType === 1 && n.tagName === 'MARK'))) {
          sp.replaceWith(document.createTextNode(sp.textContent));
        }
      });
      document.querySelectorAll('[data-scraper-highlighted]').forEach(e => e.removeAttribute('data-scraper-highlighted'));
      const aiBtn = document.getElementById('unified-scraper-ai-btn');
      if (aiBtn && !aiBtn.disabled) {
        delete aiBtn.dataset.aiApplied;
        aiBtn.innerHTML = '🤖 AI 翻訳（eBay 出品データ生成）';
        aiBtn.style.backgroundColor = '#6a1b9a';
      }
    } catch (e) { /* 表示の後始末なので失敗しても続行 */ }
  }

  // 現在の extractedData に対するアラートバッジ・ハイライト（初回読み込み時と同じ内容）
  function _renderMercariAlerts() {
    const data = extractedData;
    try {
      showAlertBadges(data, null);
      setTimeout(() => {
        try {
          if (extractedData !== data) return;
          if (_isPayPaySite && !_mercariDataMatchesPage(data)) return;
          highlightAlertElements(data);
          const kw = highlightPageElements();
          if (kw) {
            document.getElementById('unified-scraper-alerts')?.remove();
            showAlertBadges(data, kw);
          }
        } catch (e) { console.error('❌ メルカリ再表示エラー:', e); }
      }, 500);
    } catch (e) { console.error('❌ アラートバッジ再表示エラー:', e); }
  }

  // タブが再表示されたとき未取得項目を一度だけ補完する（多タブ背景ロード対策）。再呼び出しで置き換え（重複登録しない）
  let _mercariVisHandler = null;
  function _armMercariVisibilityRefill() {
    if (_mercariVisHandler) {
      document.removeEventListener('visibilitychange', _mercariVisHandler);
      _mercariVisHandler = null;
    }
    if (!(_isMercariSite && extractedData && (!extractedData.listedFmt || !extractedData.updatedFmt || !extractedData.reviewCount || !extractedData.description || !_hasAnyImageUrl(extractedData)))) return;
    const handler = async () => {
      if (document.visibilityState !== 'visible') return;
      // 現在のページと別の商品のデータには、今のDOMから補完しない
      if (!extractedData || extractedData.url !== _mercariUrlItemId()) return;
      const filledDates = _mercariRefillDates(extractedData);
      const filledRating = await _mercariRefillSellerRating(extractedData);
      const filledDescription = _mercariRefillDescription(extractedData);
      const filledImages = _mercariRefillImages(extractedData);
      if (filledDates || filledRating || filledDescription || filledImages) {
        showAlertBadges(extractedData, null);
      }
      if (!extractedData.listedFmt || !extractedData.updatedFmt || !extractedData.reviewCount || !extractedData.description || !_hasAnyImageUrl(extractedData)) {
        return;
      }
      document.removeEventListener('visibilitychange', handler);
      if (_mercariVisHandler === handler) _mercariVisHandler = null;
    };
    _mercariVisHandler = handler;
    document.addEventListener('visibilitychange', handler);
  }

  // 現在のURLの商品を再抽出して extractedData を差し替える。成功で true。
  // ページが新商品に切り替わったと確認できるまで最大10秒待つ。確認できなければ差し替えず false（送信系は照合で止まる）
  let _mercariRefreshInflight = null;
  let _mercariRefreshId = '';
  function _refreshMercariData() {
    const targetId = _mercariUrlItemId();
    if (!_isSpaGuardSite || !targetId) return Promise.resolve(false);
    if (_mercariRefreshInflight && _mercariRefreshId === targetId) return _mercariRefreshInflight;
    _mercariRefreshId = targetId;
    const p = (async () => {
      try {
        const prevTitle = _mercariNorm(extractedData?.name || '');
        const t0 = Date.now();
        let ready = false;
        while (Date.now() - t0 < 10000) {
          if (_mercariUrlItemId() !== targetId) return false; // さらに別商品へ移動（そちらの遷移処理に任せる）
          if (_isPayPaySite ? _paypayPageReady(targetId) : _mercariPageReady(targetId, prevTitle)) { ready = true; break; }
          await new Promise(r => setTimeout(r, 250));
        }
        if (!ready) {
          console.warn('[メルカリ再抽出] ページが新しい商品に切り替わったことを確認できませんでした:', targetId);
          return false;
        }
        if (_isPayPaySite) { // 出品日時のデータを最大3秒だけ待つ
          const t1 = Date.now();
          while (_mercariUrlItemId() === targetId && !_getPayPayPageDates() && Date.now() - t1 < 3000) await _ppSleep(250);
          if (_mercariUrlItemId() !== targetId || !_paypayPageReady(targetId)) return false;
        }
        const fresh = _isPayPaySite ? extractPayPayProductData() : await extractMercariProductData();
        // 抽出中(await後)にURLが変わっていたら破棄（対象IDは開始時に確定したもの）
        if (_mercariUrlItemId() !== targetId) return false;
        if (!fresh || fresh.error || fresh.url !== targetId || !fresh.name) return false;
        if (!_isPayPaySite) fresh.platform = location.pathname.includes('/shops/product/') ? 'mercari_shop' : 'mercari';
        const prevRerun = extractedData && extractedData._aiRerun;
        if (_mercariUrlItemId() !== targetId) return false; // 差し替え直前の最終確認
        extractedData = fresh;
        if (prevRerun) fresh._aiRerun = prevRerun; // AI翻訳の再実行フック（extractedData を参照する閉包）を引き継ぐ
        _clearMercariItemUi();
        _renderMercariAlerts();
        _armMercariVisibilityRefill();
        _log('✅ メルカリ再抽出完了:', targetId);
        return true;
      } catch (e) {
        console.error('[メルカリ再抽出] 失敗:', e);
        return false;
      }
    })();
    _mercariRefreshInflight = p;
    p.then(() => { if (_mercariRefreshInflight === p) _mercariRefreshInflight = null; });
    return p;
  }

  // ==========================================
  // 送料入力（送料が別払いで金額が読めない商品の送信前ポップアップ）
  // 対象: ヤフオク=shippingUnreadable / メルカリ・メルカリShops・ラクマ・PayPayフリマ=送料購入者負担
  // 各サイトの抽出関数は価格に送料を足していない（ヤフオクは読めた時だけ足す）ことを確認済み。
  // 送信・AI翻訳の直前に呼び、入力額を足した「新しいデータ」を返す（元の extractedData は変更しない）。
  // ==========================================
  // 送料購入者負担の判定（アラートバッジ・ページハイライト・送料入力ポップアップで共通）
  function _isBuyerPaidShipping(payer) {
    if (!payer) return false;
    const s = payer.toString();
    // 出品者負担・送料無料のパターン
    const isFreeShipping =
      s.includes('出品者') ||
      /送料[込こ]/.test(s) || // 送料込み、送料込
      s.includes('無料') ||
      s.includes('0円') ||
      s.includes('FREE');
    // 購入者負担のパターン
    const isPaidShipping =
      s.includes('購入者') ||
      s.includes('落札者') ||
      s.includes('着払') ||
      s.includes('別途') ||
      s.includes('送料別') ||
      /\d+円/.test(s); // 数字+円が含まれる場合
    return !isFreeShipping || isPaidShipping;
  }

  const _SHIPPING_INPUT_PLATFORMS = ['mercari', 'mercari_shop', 'rakuma', 'paypayfurima'];
  const _shippingInputCache = new Map(); // 商品キー → 入力済み送料(円)。ページを開いている間だけ保持
  let _shippingPopupOpen = false;

  function _needsShippingInput(data) {
    if (!data || data.error || data._shippingAdjusted) return false;
    if (data.platform === 'yahuoku') return !!data.shippingUnreadable;
    if (_SHIPPING_INPUT_PLATFORMS.includes(data.platform)) return _isBuyerPaidShipping(data.shippingPayer);
    return false; // Amazon / 楽天 / eBay 等は専用の送料ロジックがあるため聞かない
  }

  function _shippingItemKey(data) {
    return (data.platform || '') + ':' + (data.url || location.href);
  }

  // 全角数字・全角カンマを半角に直し、0以上の整数なら数値、不正なら null
  function _parseShippingInput(raw) {
    const s = String(raw == null ? '' : raw)
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/[，、]/g, ',')
      .replace(/[\s円¥￥]/g, '');
    if (!/^[0-9,]+$/.test(s)) return null;
    const digits = s.replace(/,/g, '');
    if (!/^[0-9]{1,9}$/.test(digits)) return null;
    return parseInt(digits, 10);
  }

  function _parseBasePrice(data) {
    const s = String(data.price == null ? '' : data.price).replace(/[,\s円¥￥]/g, '');
    return /^[0-9]+$/.test(s) ? parseInt(s, 10) : null;
  }

  // 元データを変更せず、価格に送料を足した新しいデータを返す
  function _buildShippingAdjusted(data, shipping) {
    const base = _parseBasePrice(data);
    if (base === null) return null;
    const adjusted = Object.assign({}, data);
    adjusted.price = String(base + shipping);
    adjusted.shippingUnreadable = false;
    adjusted._shippingAdjusted = true;
    adjusted._shippingEntered = shipping;
    return adjusted;
  }

  // 送料入力ポップアップ。送信=数値、やめる=null
  function _askShippingPopup(data) {
    return new Promise((resolve) => {
      _shippingPopupOpen = true;
      const base = _parseBasePrice(data);
      const payerText = data.shippingPayer ? String(data.shippingPayer) : '';
      const overlay = document.createElement('div');
      overlay.id = 'unified-scraper-shipping-modal';
      Object.assign(overlay.style, {
        position: 'fixed', top: '0', left: '0', width: '100%', height: '100%',
        backgroundColor: 'rgba(0,0,0,0.5)', zIndex: '2147483647',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontFamily: 'sans-serif'
      });
      const box = document.createElement('div');
      Object.assign(box.style, {
        backgroundColor: 'white', color: '#333', borderRadius: '10px', padding: '20px 22px',
        width: '380px', maxWidth: '92vw', boxShadow: '0 8px 30px rgba(0,0,0,0.35)', fontSize: '13px', lineHeight: '1.6'
      });
      const lead = (data.platform === 'yahuoku')
        ? '送料が数字で読み取れません（着払い・未定など）。'
        : '送料は購入者が別に支払う商品で、金額は読み取れません。';
      box.innerHTML =
        '<div style="font-size:16px;font-weight:bold;margin-bottom:10px;">送料を入力してください</div>' +
        '<div style="margin-bottom:6px;">' + escapeAiText(lead) + '</div>' +
        (payerText ? '<div style="margin-bottom:6px;color:#666;">送料の負担: ' + escapeAiText(payerText) + '</div>' : '') +
        '<div style="margin-bottom:10px;color:#666;">' +
          (base !== null ? '商品の価格 ' + base.toLocaleString() + ' 円に、入力した送料を足した金額を送信します。' : '入力した送料を価格に足して送信します。') +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:6px;">' +
          '<input type="text" id="us-shipping-input" inputmode="numeric" autocomplete="off" placeholder="例: 800" style="flex:1;padding:8px;border:2px solid #2196F3;border-radius:6px;font-size:15px;">' +
          '<span>円</span>' +
        '</div>' +
        '<div id="us-shipping-error" style="color:#c62828;font-size:12px;min-height:18px;margin-top:4px;"></div>' +
        '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">' +
          '<button type="button" id="us-shipping-cancel" style="padding:8px 16px;border:1px solid #ccc;border-radius:6px;background:#f5f5f5;cursor:pointer;font-size:13px;">やめる</button>' +
          '<button type="button" id="us-shipping-ok" style="padding:8px 18px;border:none;border-radius:6px;background:#2196F3;color:white;font-weight:bold;cursor:pointer;font-size:13px;">送信</button>' +
        '</div>';
      overlay.appendChild(box);
      document.body.appendChild(overlay);
      const input = box.querySelector('#us-shipping-input');
      const errEl = box.querySelector('#us-shipping-error');

      let done = false;
      const finish = (val) => {
        if (done) return;
        done = true;
        document.removeEventListener('keydown', onKey, true);
        document.removeEventListener('keyup', swallow, true);
        document.removeEventListener('keypress', swallow, true);
        overlay.remove();
        _shippingPopupOpen = false;
        resolve(val);
      };
      const submit = () => {
        const v = _parseShippingInput(input.value);
        if (v === null) {
          errEl.textContent = '0以上の整数（円）を入力してください。';
          input.focus();
          return;
        }
        finish(v);
      };
      // ポップアップ表示中は、サイト側のショートカットにキー入力を渡さない
      const swallow = (e) => { e.stopPropagation(); };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); return; }
        if (e.key === 'Enter') {
          if (e.isComposing || e.keyCode === 229) return; // 日本語変換の確定Enterは送信にしない
          e.preventDefault(); e.stopPropagation(); submit(); return;
        }
        e.stopPropagation();
      };
      document.addEventListener('keydown', onKey, true);
      document.addEventListener('keyup', swallow, true);
      document.addEventListener('keypress', swallow, true);
      box.querySelector('#us-shipping-ok').addEventListener('click', (e) => { e.stopPropagation(); submit(); });
      box.querySelector('#us-shipping-cancel').addEventListener('click', (e) => { e.stopPropagation(); finish(null); });
      overlay.addEventListener('click', (e) => { e.stopPropagation(); });
      input.addEventListener('input', () => { errEl.textContent = ''; });
      setTimeout(() => { try { input.focus(); } catch (e) {} }, 0);
    });
  }

  // 送信・AI翻訳の直前に呼ぶ。そのまま進めてよいデータ（必要なら送料加算済みの新データ）を返す。中止なら null
  async function _prepareShippingForSend(data) {
    if (!_needsShippingInput(data)) return data;
    const key = _shippingItemKey(data);
    let shipping = _shippingInputCache.get(key);
    if (shipping === undefined) {
      // すでに入力待ち（ポップアップが外から消えていたら待ち状態を解除）
      if (_shippingPopupOpen && !document.getElementById('unified-scraper-shipping-modal')) _shippingPopupOpen = false;
      if (_shippingPopupOpen) return null;
      if (_parseBasePrice(data) === null) {
        showNotification('エラー', '価格が読み取れないため、送料を足せません。「内容確認」で価格を入力して送信してください。', 'error', colors);
        return null;
      }
      shipping = await _askShippingPopup(data);
      if (shipping === null) {
        showNotification('送信を中止しました', '送料が未入力のため、何も送信していません。', 'info', colors);
        return null;
      }
      _shippingInputCache.set(key, shipping);
    }
    const adjusted = _buildShippingAdjusted(data, shipping);
    if (!adjusted) {
      showNotification('エラー', '価格が読み取れないため、送料を足せません。', 'error', colors);
      return null;
    }
    return adjusted;
  }

  const _MERCARI_MISMATCH_MSG = '商品データが現在のページと一致しません。ページを再読み込みしてください。';
  // 安全網: 保持中のデータが現在ページの商品と一致するか確認。不一致なら再抽出し（最大10秒、更新中の通知を出す）、
  // それでも一致しなければ中止して通知する。true=続行してよい
  async function _mercariGuardData() {
    if (!_isSpaGuardSite) return true;
    const cur = _mercariUrlItemId();
    if (cur && extractedData && !extractedData.error && extractedData.url === cur && _ppShown()) return true;
    if (cur) showNotification('商品データを更新中…', '現在のページの商品情報を読み込み直しています。しばらくお待ちください。', 'info', colors);
    const ok = cur ? await _refreshMercariData() : false;
    if (ok && extractedData && extractedData.url === _mercariUrlItemId() && _ppShown()) return true;
    showNotification('エラー', _MERCARI_MISMATCH_MSG, 'error', colors);
    return false;
  }

  // PayPayフリマ: 照合の待ち（数秒かかることがある）の間に同じボタンを押し直した分は無視する（AI翻訳の二重実行・小窓の二重表示の防止）
  const _ppGuardWaiting = new Set();
  async function _guardOnce(kind) {
    if (_ppGuardWaiting.has(kind)) return false;
    _ppGuardWaiting.add(kind);
    try { return await _mercariGuardData(); } finally { _ppGuardWaiting.delete(kind); }
  }

  // 送信・コピー系の途中（await の後）で、手元のデータがまだ現在ページの商品か確認。違えば通知して false
  function _mercariStillCurrent(data) {
    if (_mercariDataMatchesPage(data)) return true;
    showNotification('エラー', _MERCARI_MISMATCH_MSG, 'error', colors);
    return false;
  }

  // AI結果モーダル用: モーダルを開いた時点のデータ(snap)と翻訳結果(ai)が現在ページの商品のものか確認
  function _mercariAiSnapOk(snap, ai) {
    if (!_isSpaGuardSite) return true;
    if (!snap || snap.ai !== ai) return false;
    return _mercariDataMatchesPage(snap);
  }

  // 内容確認モーダル用: モーダルを開いた時点の商品ID(origId)が今も現在ページの商品か確認し、編集データのURL(商品ID)をそれで固定する
  // （画面上の #preview-url の値は使わない）
  function _mercariModalCheck(origId, edited) {
    if (!_isSpaGuardSite) return true;
    if (origId && origId === _mercariUrlItemId()) {
      if (edited) edited.url = origId;
      return true;
    }
    showNotification('エラー', _MERCARI_MISMATCH_MSG, 'error', colors);
    return false;
  }

  // 送信・コピーに渡す site 引数: データの platform（mercari / mercari_shop）に合わせる（/item/ と /shops/product/ の間の遷移対策）
  function _siteForData(data) {
    if (_isMercariSite && data && (data.platform === 'mercari' || data.platform === 'mercari_shop')) return data.platform;
    return currentSite;
  }

  // 再描画対象の既存データ参照モーダルを閉じる
  function _closeMercariItemModals() {
    try { document.getElementById('unified-scraper-ai-modal')?.remove(); } catch (e) {}
    try { document.getElementById('unified-scraper-modal')?.remove(); } catch (e) {}
    try { closeMultiExportPopup_(); } catch (e) {}
  }

  // 同期版（コピー・送信の最終段での二重チェック用）: data.url が現在ページの商品IDと一致するか
  function _mercariDataMatchesPage(data) {
    if (!_isSpaGuardSite) return true;
    return !!(data && data.url && data.url === _mercariUrlItemId() && _ppShown());
  }

  // 初回抽出で未取得の項目があれば、タブ再表示時に一度だけ補完する
  _armMercariVisibilityRefill();

  // PayPayフリマ: 商品ページ以外ではボタンとアラートを隠し、商品ページに戻ったら出す
  function _ppSyncVisibility() {
    const onItem = !!_mercariUrlItemId();
    const box = document.getElementById('unified-scraper-button-container');
    if (box) box.style.display = onItem ? 'flex' : 'none';
    const alerts = document.getElementById('unified-scraper-alerts');
    if (alerts) alerts.style.display = onItem ? '' : 'none';
  }

  // URLが別の商品に変わったら再抽出（同じ商品IDのままのURL変化は無視）
  if (_isSpaGuardSite) {
    let _navTimer = null;
    // PayPayフリマは抽出した商品のIDを基準にする（抽出からここまでの間に移動していたら下ですぐ再抽出する）
    let _lastItemId = _isPayPaySite ? extractedData.url : _mercariUrlItemId();
    const onMercariNav = () => {
      if (_isPayPaySite) {
        _ppSyncVisibility();
        // 画面が書き換わる前に、ハイライトで置き換えた文字ノードをすぐ元に戻す
        if (_mercariUrlItemId() !== _lastItemId) { _lastItemId = null; _ppRestoreHighlights(); }
      }
      clearTimeout(_navTimer);
      _navTimer = setTimeout(() => {
        const id = _mercariUrlItemId();
        if (id === _lastItemId) return;
        _lastItemId = id;
        _clearMercariItemUi();
        if (id) _refreshMercariData();
      }, 300);
    };
    window.addEventListener('us-url-change', onMercariNav);
    window.addEventListener('popstate', onMercariNav);
    if (_isPayPaySite && _mercariUrlItemId() !== _lastItemId) onMercariNav();
  }

  // 保存された位置を取得
  let buttonPosition = null;
  try {
    const saved = await chrome.storage.local.get(['buttonPosition']);
    if (saved.buttonPosition) {
      buttonPosition = saved.buttonPosition;
    }
  } catch (e) {
    _log('ボタン位置の読み込みに失敗、デフォルト位置を使用');
  }

  // デフォルト位置の設定
  if (!buttonPosition) {
    if (settings.buttonPosition === 'bottom-right') {
      buttonPosition = { bottom: 20, right: 20 };
    } else {
      buttonPosition = { top: currentSite === 'ebay' ? 150 : currentSite === 'amazon' ? 100 : 150, right: 20 };
    }
  }

  _log('📍 ボタン位置:', buttonPosition);

  // ボタンを作成
  // ボタンコンテナを作成
  const buttonContainer = document.createElement('div');
  buttonContainer.id = 'unified-scraper-button-container';

  const containerStyles = {
    position: 'fixed',
    zIndex: '9999',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  };

  // 位置を設定
  if ('top' in buttonPosition) {
    containerStyles.top = `${buttonPosition.top}px`;
  } else if ('bottom' in buttonPosition) {
    containerStyles.bottom = `${buttonPosition.bottom}px`;
  }
  if ('right' in buttonPosition) {
    containerStyles.right = `${buttonPosition.right}px`;
  }

  Object.assign(buttonContainer.style, containerStyles);

  // 上段の行（内容確認 + コピー）
  const topRow = document.createElement('div');
  topRow.style.cssText = 'display: flex; gap: 8px; width: 100%;';

  // 1. 内容確認ボタン
  const previewButton = document.createElement('button');
  previewButton.id = 'unified-scraper-preview-btn';
  previewButton.innerHTML = `
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M10 2L2 6V10C2 14.5 5 18.5 10 20C15 18.5 18 14.5 18 10V6L10 2Z" fill="white"/>
      <path d="M8 10L10 12L14 8" stroke="${colors.primary}" stroke-width="2"/>
    </svg>
    内容確認
  `;

  const previewButtonStyles = {
    padding: '10px 12px',
    backgroundColor: colors.primary,
    color: 'white',
    border: 'none',
    borderRadius: '8px',
    fontSize: '13px',
    lineHeight: '1',
    fontWeight: 'bold',
    cursor: 'move',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    boxShadow: `0 4px 12px ${colors.primary}4d`,
    transition: 'background-color 0.2s',
    userSelect: 'none',
    flex: '1',
    whiteSpace: 'nowrap'
  };

  Object.assign(previewButton.style, previewButtonStyles);

  // 2. コピーボタン
  const copyButton = document.createElement('button');
  copyButton.id = 'unified-scraper-copy-btn';
  copyButton.innerHTML = `
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="4" y="4" width="10" height="12" rx="1" stroke="white" stroke-width="2" fill="none"/>
      <path d="M6 4V2H16V14H14" stroke="white" stroke-width="2" fill="none"/>
    </svg>
    コピー
  `;

  const copyButtonStyles = {
    padding: '10px 12px',
    backgroundColor: '#FF9800',
    color: 'white',
    border: 'none',
    borderRadius: '8px',
    fontSize: '13px',
    lineHeight: '1',
    fontWeight: 'bold',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    boxShadow: '0 4px 12px #FF98004d',
    transition: 'all 0.2s',
    userSelect: 'none',
    flex: '1',
    whiteSpace: 'nowrap'
  };

  Object.assign(copyButton.style, copyButtonStyles);

  // 上段にボタンを追加
  topRow.appendChild(previewButton);
  topRow.appendChild(copyButton);

  // 3. ダイレクトエクスポートボタン（下段）
  const exportButton = document.createElement('button');
  exportButton.id = 'unified-scraper-export-btn';
  exportButton.innerHTML = `
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M10 2L2 6V10C2 14.5 5 18.5 10 20C15 18.5 18 14.5 18 10V6L10 2Z" fill="white"/>
      <path d="M6 10L10 14L10 6M10 14L14 10" stroke="${colors.primary}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
    直接送信
  `;

  const exportButtonStyles = {
    padding: '10px 12px',
    backgroundColor: '#2196F3',
    color: 'white',
    border: 'none',
    borderRadius: '8px',
    fontSize: '13px',
    lineHeight: '1',
    fontWeight: 'bold',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    boxShadow: '0 4px 12px #2196F34d',
    transition: 'all 0.2s',
    userSelect: 'none',
    flex: '1',
    whiteSpace: 'nowrap'
  };

  Object.assign(exportButton.style, exportButtonStyles);

  // 選択送信ボタン
  const multiExportBtn = document.createElement('button');
  multiExportBtn.id = 'unified-scraper-multi-export-btn';
  multiExportBtn.textContent = '選択送信';
  Object.assign(multiExportBtn.style, {
    padding: '10px 10px',
    backgroundColor: '#2196F3',
    color: 'white',
    border: 'none',
    borderRadius: '8px',
    fontSize: '11px',
    lineHeight: '1',
    fontWeight: 'bold',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    whiteSpace: 'nowrap',
    flex: '1',
    transition: 'all 0.2s',
    boxShadow: '0 4px 12px #2196F34d',
    userSelect: 'none'
  });

  // 下段ラッパー
  const bottomRow = document.createElement('div');
  Object.assign(bottomRow.style, {
    display: 'flex',
    gap: '6px',
    width: '100%',
    position: 'relative'
  });
  bottomRow.appendChild(exportButton);
  bottomRow.appendChild(multiExportBtn);

  // コンテナにボタンを追加
  buttonContainer.appendChild(topRow);
  buttonContainer.appendChild(bottomRow);

  // 楽天・Amazon（楽天ブックス・ビック含む）は読み取りがずれることがあるため、直接送信の下に常時ヒントを出す
  // （送信はブロックしない／クリックを妨げない／ボタン幅に影響しない）
  if ((currentSite === 'rakuten' || currentSite === 'amazon') && !buttonContainer.querySelector('#unified-scraper-read-hint')) {
    const readHint = document.createElement('div');
    readHint.id = 'unified-scraper-read-hint';
    readHint.textContent = '楽天・Amazonは読み取りがずれることがあります。送る前に『内容確認』での確認をおすすめします';
    Object.assign(readHint.style, {
      width: '0',
      minWidth: '100%',
      boxSizing: 'border-box',
      padding: '4px 6px',
      fontSize: '11px',
      lineHeight: '1.4',
      fontWeight: 'normal',
      color: '#333',
      backgroundColor: 'rgba(255, 255, 255, 0.92)',
      border: '1px solid rgba(0, 0, 0, 0.15)',
      borderRadius: '6px',
      whiteSpace: 'normal',
      pointerEvents: 'none',
      userSelect: 'none'
    });
    buttonContainer.appendChild(readHint);
  }

  // ==========================================
  // AI 翻訳ボタン（aiPlatforms[currentSite] = true のサイトで表示）
  // ==========================================
  const aiPlatformOn = settings.aiPlatforms && settings.aiPlatforms[currentSite];
  if (settings.aiTranslationEnabled && aiPlatformOn && extractedData && !extractedData.error) {
    const aiButton = document.createElement('button');
    aiButton.id = 'unified-scraper-ai-btn';
    aiButton.innerHTML = '🤖 AI 翻訳（eBay 出品データ生成）';
    Object.assign(aiButton.style, {
      padding: '10px 16px',
      backgroundColor: '#6a1b9a',
      color: 'white',
      border: 'none',
      borderRadius: '8px',
      fontSize: '13px',
      fontWeight: 'bold',
      cursor: 'pointer',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '6px',
      boxShadow: '0 4px 12px rgba(106, 27, 154, 0.3)',
      transition: 'all 0.2s',
      userSelect: 'none',
      width: '100%',
      marginTop: '6px',
      whiteSpace: 'nowrap'
    });
    const originalAiLabel = aiButton.innerHTML;
    const aiOriginalBg = aiButton.style.backgroundColor;

    // AI 翻訳実行関数（強制再翻訳にも使う）
    const runAiTranslation = async (force = false) => {
      if (aiButton.disabled) return;
      if (!(await (_isPayPaySite ? _guardOnce('ai') : _mercariGuardData()))) return; // メルカリ: 現在のページの商品データか確認
      const aiOrig = extractedData; // 翻訳中にページ遷移しても別商品へ結果を付けない
      // 送料が別払いで金額不明の商品: 送料を入力してもらい、価格に足した新データで翻訳・送信する（元データは変更しない）
      const aiTarget = await _prepareShippingForSend(aiOrig);
      if (!aiTarget) return;
      if (aiTarget !== aiOrig && !_mercariStillCurrent(aiOrig)) return; // 入力待ちの間に別商品へ移っていないか
      // すでに結果があり、force でなければ再表示のみ
      if (!force && aiTarget.ai && !aiTarget.ai.error) {
        showAiResultModal(aiTarget.ai, colors, aiTarget);
        return;
      }
      aiButton.disabled = true;
      aiButton.innerHTML = '🔄 AI 翻訳中...（最長 60 秒）';
      aiButton.style.cursor = 'wait';
      try {
        const aiResult = await callAiTranslate(aiTarget, settings, _siteForData(aiTarget));
        if (aiOrig !== extractedData || !_mercariDataMatchesPage(aiTarget)) return; // 翻訳中に別商品へ遷移した場合は結果を捨てる
        aiTarget.ai = aiResult;
        if (aiTarget !== aiOrig) aiOrig.ai = aiResult; // 送料加算済みの複製で翻訳した場合も、元データに結果を残す（再表示用。結果は同じ参照）
        // 既存フィールド（name/description）は元の日本語のまま保持。
        // 「インポート用」は元データ（画像つき）、「v5インポート」は AI 英訳（画像なし）と役割分担。
        aiButton.dataset.aiApplied = 'true';
        showAiResultModal(aiResult, colors, aiTarget);
      } catch (err) {
        showNotification('AI 翻訳エラー', err?.message || '原因不明のエラー', 'error', colors);
      } finally {
        aiButton.disabled = false;
        if (aiButton.dataset.aiApplied === 'true') {
          aiButton.innerHTML = '✅ AI 翻訳済み（クリックで再表示）';
          aiButton.style.backgroundColor = '#4caf50';
        } else {
          aiButton.innerHTML = originalAiLabel;
          aiButton.style.backgroundColor = aiOriginalBg || '#6a1b9a';
        }
        aiButton.style.cursor = 'pointer';
      }
    };

    // 親スコープから参照できるようにする（モーダルの「再翻訳」ボタンから呼ぶ）
    extractedData._aiRerun = () => runAiTranslation(true);

    aiButton.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      await runAiTranslation(false);
    });
    buttonContainer.appendChild(aiButton);
  }

  // ==========================================
  // ハードオフ送料内訳表示（ハードオフのみ）
  // ボタン直下に「価格 X ＋ 送料 Y(設定値|ページ表示) ＝ Z 円」を表示
  // 県選択でページ送料が変わったら動的更新する
  // ==========================================
  let hardoffBreakdownEl = null;
  const updateHardoffBreakdown = () => {
    if (!hardoffBreakdownEl || !extractedData || extractedData.error) return;
    const price = Number(extractedData.price) || 0;
    const shipping = Number(extractedData.shipping) || 0;
    const total = Number(extractedData.total) || price;
    const sourceLabel = extractedData.shippingSource === 'page' ? 'ページ表示' : '設定値';
    hardoffBreakdownEl.textContent =
      `価格 ${price.toLocaleString()} ＋ 送料 ${shipping.toLocaleString()}（${sourceLabel}） ＝ ${total.toLocaleString()}円（出力値）`;
  };

  if (currentSite === 'hardoff' && extractedData && !extractedData.error) {
    hardoffBreakdownEl = document.createElement('div');
    hardoffBreakdownEl.id = 'unified-scraper-hardoff-breakdown';
    Object.assign(hardoffBreakdownEl.style, {
      fontSize: '11px',
      color: 'white',
      background: 'rgba(0, 0, 0, 0.55)',
      padding: '6px 8px',
      borderRadius: '6px',
      marginTop: '4px',
      width: '100%',
      boxSizing: 'border-box',
      textAlign: 'center',
      lineHeight: '1.4',
      whiteSpace: 'normal'
    });
    buttonContainer.appendChild(hardoffBreakdownEl);
    updateHardoffBreakdown();

    // 送料を再計算して extractedData と内訳表示を更新
    const recalcHardoffShipping = () => {
      try {
        const info = readHardoffShippingFromPage(settings);
        extractedData.shipping = info.shipping;
        extractedData.shippingSource = info.source;
        extractedData.total = (Number(extractedData.price) || 0) + info.shipping;
        updateHardoffBreakdown();
      } catch (error) {
        console.error('❌ Hardoff送料再計算エラー:', error);
      }
    };

    // 送料表示エリアの DOM 変化（display 属性 / 中身）を MutationObserver で監視
    // 県選択 → calcDelvCom が Ajax で送料取得 → DOM 書き換えが起きるのを Observer が必ず捕捉する
    const postageWrapper = document.querySelector('.product-detail-postage-price');
    if (postageWrapper) {
      const observer = new MutationObserver(recalcHardoffShipping);
      observer.observe(postageWrapper, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['style', 'class']
      });
    }
  }

  // ドラッグ機能（コンテナ全体をドラッグ）
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let containerStartTop = 0;
  let containerStartBottom = 0;
  let containerStartRight = 0;
  let isUsingTop = 'top' in buttonPosition;

  previewButton.addEventListener('mousedown', (e) => {
    isDragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;

    if (buttonContainer.style.top) {
      containerStartTop = parseInt(buttonContainer.style.top);
      isUsingTop = true;
    } else {
      containerStartBottom = parseInt(buttonContainer.style.bottom);
      isUsingTop = false;
    }
    containerStartRight = parseInt(buttonContainer.style.right);

    previewButton.style.cursor = 'grabbing';
    previewButton.style.transition = 'none';
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!isDragging) return;

    const deltaX = dragStartX - e.clientX;
    const deltaY = e.clientY - dragStartY;
    const newRight = containerStartRight + deltaX;

    // 楽天の場合はtop/bottomの切り替え機能
    if (currentSite === 'rakuten') {
      if (e.clientY < window.innerHeight / 2) {
        const newTop = isUsingTop ? containerStartTop + deltaY : (window.innerHeight - containerStartBottom - buttonContainer.offsetHeight - deltaY);
        buttonContainer.style.top = `${Math.max(0, Math.min(newTop, window.innerHeight - buttonContainer.offsetHeight))}px`;
        buttonContainer.style.bottom = '';
        isUsingTop = true;
      } else {
        const newBottom = isUsingTop ? (window.innerHeight - containerStartTop - buttonContainer.offsetHeight - deltaY) : containerStartBottom - deltaY;
        buttonContainer.style.bottom = `${Math.max(0, Math.min(newBottom, window.innerHeight - buttonContainer.offsetHeight))}px`;
        buttonContainer.style.top = '';
        isUsingTop = false;
      }
    } else {
      // eBay、Amazon用
      const newTop = containerStartTop + deltaY;
      const maxTop = window.innerHeight - buttonContainer.offsetHeight;
      buttonContainer.style.top = `${Math.max(0, Math.min(newTop, maxTop))}px`;
    }

    const maxRight = window.innerWidth - buttonContainer.offsetWidth;
    buttonContainer.style.right = `${Math.max(0, Math.min(newRight, maxRight))}px`;
  });

  document.addEventListener('mouseup', async (e) => {
    if (!isDragging) return;

    isDragging = false;
    previewButton.style.cursor = 'move';
    previewButton.style.transition = 'background-color 0.2s';

    // 位置を保存
    const newPosition = {};
    if (buttonContainer.style.top) {
      newPosition.top = parseInt(buttonContainer.style.top);
    } else {
      newPosition.bottom = parseInt(buttonContainer.style.bottom);
    }
    newPosition.right = parseInt(buttonContainer.style.right);

    try {
      await chrome.storage.local.set({ buttonPosition: newPosition });
      _log('ボタン位置を保存しました:', newPosition);
    } catch (e) {
      _log('ボタン位置の保存に失敗しました');
    }
  });

  previewButton.addEventListener('mouseenter', () => {
    if (!isDragging) {
      previewButton.style.backgroundColor = colors.hover;
    }
  });

  previewButton.addEventListener('mouseleave', () => {
    if (!isDragging) {
      previewButton.style.backgroundColor = colors.primary;
    }
  });

  copyButton.addEventListener('mouseenter', () => {
    copyButton.style.backgroundColor = '#FB8C00';
  });

  copyButton.addEventListener('mouseleave', () => {
    copyButton.style.backgroundColor = '#FF9800';
  });

  // プラットフォーム名の判定用（小文字で統一）
  const PLATFORM_NAMES = ['mercari', 'メルカリ', 'yahoo', 'ヤフオク', 'paypay', 'paypayフリマ', 'rakuma', 'ラクマ', 'rakuten', '楽天', 'amazon', 'アマゾン', 'yahooショッピング'];

  // 評価件数・出品日時を実際に抽出しているプラットフォーム（data.platform の値）。
  // これら以外（eBay・楽天系・Amazon・Yahoo!ショッピング・ハードオフ）はそもそも取得しないため未取得警告の対象外。
  // 根拠: 各 extract*ProductData の戻り値が reviewCount / listedFmt を含むのは mercari(mercari_shop含む)・yahuoku・paypayfurima・rakuma のみ
  const REVIEW_COUNT_PLATFORMS = ['mercari', 'mercari_shop', 'yahuoku', 'paypayfurima', 'rakuma'];
  const LISTED_DATE_PLATFORMS = ['mercari', 'mercari_shop', 'yahuoku', 'paypayfurima', 'rakuma'];

  // データ未取得チェック（共通）
  const _getMissingFields = (data, includeDetail) => {
    const missing = [];
    const name = (data.name || '').toLowerCase().trim();
    const needsReviewCount = REVIEW_COUNT_PLATFORMS.includes(data.platform);
    const needsListedDate = LISTED_DATE_PLATFORMS.includes(data.platform);
    if (!name || name === '商品名を取得できませんでした' || PLATFORM_NAMES.includes(name)) {
      missing.push('商品名');
    }
    if (!data.price || data.price === 0) {
      missing.push('価格');
    }
    if (!_hasAnyImageUrl(data)) {
      missing.push('画像');
    }
    if (includeDetail) {
      if (!data.description || data.description === '') {
        missing.push('説明文');
      }
      if (needsReviewCount && (!data.reviewCount || data.reviewCount === '')) {
        missing.push('評価件数');
      }
      if (needsListedDate && (!data.listedFmt || data.listedFmt === '')) {
        missing.push('出品日時');
      }
    }
    return missing;
  };

  // 1. 内容確認ボタンクリック
  // v1.6.6: ドラッグ判定（moveDistance < 5）を通過した実クリック時の処理を
  // 名前付き関数に切り出し、キーボードショートカット（triggerButton）からも
  // 同じ処理を呼べるようにする（ドラッグ判定はクリックイベント由来の座標が
  // 前提のため、ショートカット側はこの関数を直接呼んで判定自体をバイパスする）。
  const _runPreviewAction = async () => {
    if (!(await _mercariGuardData())) return; // メルカリ: 現在のページの商品データか確認
    const data = extractedData; // 以降はこのスナップショットだけを使う（途中で差し替わっても別商品を混ぜない）
    // メルカリ: 出品日時が未取得なら再スキャンして補完（多タブ背景ロード対策）
    _mercariRefillDates(data);
    // メルカリ: 評価件数が未取得なら再スキャンして補完（多タブ背景ロード対策）
    await _mercariRefillSellerRating(data);
    // メルカリ: 説明文が未取得なら再スキャンして補完（多タブ背景ロード対策）
    _mercariRefillDescription(data);
    // メルカリ: 画像が未取得なら再スキャンして補完（多タブ背景ロード対策）
    _mercariRefillImages(data);
    if (!_mercariStillCurrent(data)) return;
    // データ未取得警告（内容確認時）- 基本項目 + 説明文
    const missingFieldsPreview = _getMissingFields(data, false);
    if (!data.description || data.description === '') {
      missingFieldsPreview.push('説明文');
    }
    if (missingFieldsPreview.length > 0) {
      showNotification(
        '⚠️ 未取得データあり',
        missingFieldsPreview.join('・') + ' が取得できていません。ページをリロードすると取得できる場合があります。',
        'warning',
        colors
      );
    }
    showPreviewModal(data, _siteForData(data), colors, settings);
  };

  previewButton.addEventListener('click', (e) => {
    const moveDistance = Math.sqrt(
      Math.pow(e.clientX - dragStartX, 2) + Math.pow(e.clientY - dragStartY, 2)
    );
    if (moveDistance < 5) {
      _runPreviewAction().catch((e) => console.error("[_runPreviewAction] failed:", e?.message || e));
    }
  });

  // ショートカット（Alt+Shift+3 既定）からの呼び出し用フック。
  // triggerButton メッセージ受信時、ボタンが disabled でなければこの関数を呼ぶ。
  previewButton._triggerShortcutAction = _runPreviewAction;

  // 2. コピーボタンクリック（直接クリップボードにコピー）
  copyButton.addEventListener('click', async (e) => {
    e.stopPropagation(); // イベント伝播を停止
    if (!(await _mercariGuardData())) return; // メルカリ: 現在のページの商品データか確認
    const data = extractedData; // スナップショット

    // データ未取得警告（コピー時）
    const missingFieldsCopy = _getMissingFields(data, false);
    if (missingFieldsCopy.length > 0) {
      showNotification('⚠️ 未取得データあり', missingFieldsCopy.join('・') + ' が取得できていません', 'warning', colors);
    }

    try {
      // 既存のcopyToClipboard関数を使用
      await copyToClipboard(data, _siteForData(data), colors, settings);

      // 成功フィードバック
      const originalText = copyButton.innerHTML;
      copyButton.innerHTML = '✓ コピー完了！';
      copyButton.style.backgroundColor = '#4CAF50';

      setTimeout(() => {
        copyButton.innerHTML = originalText;
        copyButton.style.backgroundColor = '#FF9800';
      }, 2000);
    } catch (error) {
      console.error('コピーエラー:', error);
      alert('クリップボードへのコピーに失敗しました');
    }
  });

  // エクスポートボタンのホバーエフェクト
  exportButton.addEventListener('mouseenter', () => {
    exportButton.style.backgroundColor = '#1976D2';
    exportButton.style.transform = 'translateY(-2px)';
    exportButton.style.boxShadow = '0 6px 16px rgba(33, 150, 243, 0.4)';
  });

  exportButton.addEventListener('mouseleave', () => {
    exportButton.style.backgroundColor = '#2196F3';
    exportButton.style.transform = 'translateY(0)';
    exportButton.style.boxShadow = '0 4px 12px #2196F34d';
  });

  // 選択送信ボタンのホバーエフェクト
  multiExportBtn.addEventListener('mouseenter', () => {
    multiExportBtn.style.backgroundColor = '#1976D2';
    multiExportBtn.style.transform = 'translateY(-2px)';
    multiExportBtn.style.boxShadow = '0 6px 16px rgba(33, 150, 243, 0.4)';
  });

  multiExportBtn.addEventListener('mouseleave', () => {
    multiExportBtn.style.backgroundColor = '#2196F3';
    multiExportBtn.style.transform = 'translateY(0)';
    multiExportBtn.style.boxShadow = '0 4px 12px #2196F34d';
  });

  // 選択送信ポップアップ
  let multiExportPopup = null;

  function closeMultiExportPopup_() {
    if (multiExportPopup) {
      multiExportPopup.remove();
      multiExportPopup = null;
    }
  }

  multiExportBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!(await (_isPayPaySite ? _guardOnce('multi') : _mercariGuardData()))) return; // メルカリ: 現在のページの商品データか確認
    const data = extractedData; // スナップショット

    // メルカリ: 出品日時が未取得なら再スキャンして補完（多タブ背景ロード対策）
    _mercariRefillDates(data);
    // メルカリ: 評価件数が未取得なら再スキャンして補完（多タブ背景ロード対策）
    await _mercariRefillSellerRating(data);
    // メルカリ: 説明文が未取得なら再スキャンして補完（多タブ背景ロード対策）
    _mercariRefillDescription(data);
    // メルカリ: 画像が未取得なら再スキャンして補完（多タブ背景ロード対策）
    _mercariRefillImages(data);
    if (!_mercariStillCurrent(data)) return;

    // 既に開いている場合は閉じる
    if (multiExportPopup) {
      closeMultiExportPopup_();
      return;
    }

    // シートリスト取得
    const syncData = await chrome.storage.sync.get(['spreadsheets']);
    const spreadsheets = syncData.spreadsheets || [];

    // ポップアップ生成
    multiExportPopup = document.createElement('div');
    Object.assign(multiExportPopup.style, {
      position: 'absolute',
      bottom: '100%',
      right: '0',
      marginBottom: '6px',
      backgroundColor: 'white',
      border: '1px solid #ddd',
      borderRadius: '8px',
      boxShadow: '0 4px 16px rgba(0,0,0,0.15)',
      zIndex: '2147483647',
      minWidth: '260px',
      fontFamily: 'sans-serif',
      fontSize: '13px',
      color: '#333',
      overflow: 'hidden'
    });

    // タイトル行
    const popupTitle = document.createElement('div');
    popupTitle.textContent = '送信先を選択';
    Object.assign(popupTitle.style, {
      padding: '10px 14px',
      fontWeight: 'bold',
      borderBottom: '1px solid #eee',
      backgroundColor: '#f5f5f5'
    });
    multiExportPopup.appendChild(popupTitle);

    if (spreadsheets.length === 0) {
      const emptyMsg = document.createElement('div');
      emptyMsg.textContent = 'スプレッドシートが登録されていません';
      Object.assign(emptyMsg.style, {
        padding: '12px 14px',
        color: '#888'
      });
      multiExportPopup.appendChild(emptyMsg);
    } else {
      // シートリスト
      const listDiv = document.createElement('div');
      Object.assign(listDiv.style, { borderBottom: '1px solid #eee' });

      spreadsheets.forEach((sheet) => {
        const row = document.createElement('div');
        Object.assign(row.style, {
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '8px 14px',
          cursor: 'pointer',
          borderBottom: '1px solid #f0f0f0'
        });
        row.addEventListener('mouseenter', () => { row.style.backgroundColor = '#f5f9ff'; });
        row.addEventListener('mouseleave', () => { row.style.backgroundColor = ''; });

        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.dataset.sheetId = sheet.id;
        cb.style.flexShrink = '0';
        cb.addEventListener('click', (ev) => { ev.stopPropagation(); });

        const nameSpan = document.createElement('span');
        nameSpan.textContent = sheet.name || sheet.id;
        Object.assign(nameSpan.style, { flex: '1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' });

        const arrowBtn = document.createElement('button');
        arrowBtn.textContent = '→';
        Object.assign(arrowBtn.style, {
          padding: '2px 8px',
          backgroundColor: '#2196F3',
          color: 'white',
          border: 'none',
          borderRadius: '4px',
          cursor: 'pointer',
          flexShrink: '0',
          fontSize: '12px'
        });

        // → ボタンで即送信
        arrowBtn.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          closeMultiExportPopup_();
          await exportToSingleTarget_(sheet);
        });

        // 行クリックで即送信（チェックボックス・→ボタン以外）
        nameSpan.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          closeMultiExportPopup_();
          await exportToSingleTarget_(sheet);
        });

        row.appendChild(cb);
        row.appendChild(nameSpan);
        row.appendChild(arrowBtn);
        listDiv.appendChild(row);
      });

      multiExportPopup.appendChild(listDiv);

      // 一括送信ボタン
      const bulkRow = document.createElement('div');
      Object.assign(bulkRow.style, { padding: '8px 14px', textAlign: 'right' });

      const bulkBtn = document.createElement('button');
      bulkBtn.textContent = 'チェックして一括送信';
      Object.assign(bulkBtn.style, {
        padding: '6px 12px',
        backgroundColor: '#4CAF50',
        color: 'white',
        border: 'none',
        borderRadius: '6px',
        cursor: 'pointer',
        fontSize: '12px',
        fontWeight: 'bold'
      });

      bulkBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const checked = Array.from(multiExportPopup.querySelectorAll('input[type=checkbox]:checked'));
        if (checked.length === 0) return;
        const targets = checked.map(cb => spreadsheets.find(s => s.id === cb.dataset.sheetId)).filter(Boolean);
        closeMultiExportPopup_();
        await exportToMultipleTargets_(targets);
      });

      bulkRow.appendChild(bulkBtn);
      multiExportPopup.appendChild(bulkRow);
    }

    bottomRow.appendChild(multiExportPopup);

    // ポップアップ内クリックはバブリングを止める
    multiExportPopup.addEventListener('click', (ev) => { ev.stopPropagation(); });
  });

  // 外側クリックでポップアップを閉じる
  document.addEventListener('click', () => { closeMultiExportPopup_(); });

  // PayPayフリマ: 商品データの照合で数秒待つことがあるので、待ちの間に押し直しても2回送らないよう、
  // 送信系（直接送信・選択送信の1件／複数）は共通で1つずつにする。他のサイトは今までどおり
  const _ppSendOnce = _makeSendOnce(() => {
    if (!_shippingPopupOpen || document.getElementById('unified-scraper-shipping-modal')) return false;
    _shippingPopupOpen = false; // 小窓が外から消えていた: 待ち状態を解除し、次からは通常どおり1つずつにする
    return true;
  }, () => showNotification('前の送信を処理中です', '今の操作は受け付けていません。前の送信の結果が表示されてから、必要ならもう一度押してください。', 'info', colors));
  const _sendOnce = (fn) => _isPayPaySite ? _ppSendOnce(fn) : fn();

  // 単一シート送信（exportToSpreadsheet が内部で成否通知を出す）
  function exportToSingleTarget_(target) { return _sendOnce(() => _exportToSingleTargetNow(target)); }
  async function _exportToSingleTargetNow(target) {
    if (!(await _mercariGuardData())) return;
    const data0 = extractedData; // スナップショット
    const data = await _prepareShippingForSend(data0); // 送料が別払いで金額不明なら入力ポップアップ（やめる=null）
    if (!data) return;
    if (!_mercariStillCurrent(data0)) return;
    await exportToSpreadsheet(data, _siteForData(data), colors, target);
  }

  // 複数シート一括送信（各シートの成否通知は exportToSpreadsheet 側が出す）
  function exportToMultipleTargets_(targets) { return _sendOnce(() => _exportToMultipleTargetsNow(targets)); }
  async function _exportToMultipleTargetsNow(targets) {
    if (!(await _mercariGuardData())) return;
    const data0 = extractedData; // スナップショット（ループ中に差し替わっても同じ商品だけを送る）
    // 送料が別払いで金額不明なら入力ポップアップ（ループ前に1回だけ。やめる=何も送らない）
    const data = await _prepareShippingForSend(data0);
    if (!data) return;
    if (!_mercariStillCurrent(data0)) return;
    for (const target of targets) {
      // 各送信(GAS往復)の前に、手元のデータがまだ現在ページの商品か確認
      if (!_mercariStillCurrent(data)) return;
      await exportToSpreadsheet(data, _siteForData(data), colors, target);
    }
  }

  // エクスポートボタンクリック（直接エクスポート）
  exportButton.addEventListener('click', (e) => {
    e.preventDefault();
    _sendOnce(_directExport);
  });
  async function _directExport() {
    if (!(await _mercariGuardData())) return; // メルカリ: 現在のページの商品データか確認
    const data = extractedData; // スナップショット

    // メルカリ: 出品日時が未取得なら再スキャンして補完（多タブ背景ロード対策）
    _mercariRefillDates(data);
    // メルカリ: 評価件数が未取得なら再スキャンして補完（多タブ背景ロード対策）
    await _mercariRefillSellerRating(data);
    // メルカリ: 説明文が未取得なら再スキャンして補完（多タブ背景ロード対策）
    _mercariRefillDescription(data);
    // メルカリ: 画像が未取得なら再スキャンして補完（多タブ背景ロード対策）
    _mercariRefillImages(data);

    if (!_mercariStillCurrent(data)) return;

    // データ未取得チェック
    const originalText = exportButton.innerHTML;
    const missingFields = _getMissingFields(data, true);

    if (missingFields.length > 0) {
      const proceed = confirm(
        `⚠️ 以下のデータが取得できていません:\n\n` +
        missingFields.map(f => `・${f}`).join('\n') +
        `\n\nページをリロードすると取得できる場合があります。\n` +
        `このままエクスポートしますか？`
      );
      if (!proceed) {
        exportButton.disabled = false;
        exportButton.innerHTML = originalText;
        exportButton.style.cursor = 'pointer';
        exportButton.style.backgroundColor = '#2196F3';
        return;
      }
    }

    // ボタンを無効化して処理中表示
    exportButton.disabled = true;
    exportButton.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="10" cy="10" r="8" stroke="white" stroke-width="2" fill="none" opacity="0.25"/>
        <path d="M10 2 A 8 8 0 0 1 18 10" stroke="white" stroke-width="2" fill="none" stroke-linecap="round">
          <animateTransform attributeName="transform" type="rotate" from="0 10 10" to="360 10 10" dur="1s" repeatCount="indefinite"/>
        </path>
      </svg>
      エクスポート中...
    `;
    exportButton.style.cursor = 'wait';
    exportButton.style.backgroundColor = '#1976D2';

    try {
      // データをエクスポート（モーダル表示なし）
      if (!_mercariStillCurrent(data)) return; // confirm() 等の後に別商品へ移っていないか最終確認（finally でボタンは復帰）
      // 送料が別払いで金額不明なら入力ポップアップ（やめる=何も送らない）。入力額を足した新データで送る
      const sendData = await _prepareShippingForSend(data);
      if (!sendData) return;
      if (!_mercariStillCurrent(data)) return; // ポップアップの入力待ちの間に別商品へ移っていないか
      await exportToSpreadsheet(sendData, _siteForData(sendData), colors);
    } catch (error) {
      console.error('Direct export error:', error);
      showNotification(
        'エラー',
        'エクスポートに失敗しました: ' + (error.message || '不明なエラー'),
        'error',
        colors
      );
    } finally {
      // ボタンを元に戻す
      exportButton.disabled = false;
      exportButton.innerHTML = originalText;
      exportButton.style.cursor = 'pointer';
      exportButton.style.backgroundColor = '#2196F3';
    }
  }

  // インライン配置（楽天用）
  if (currentSite === 'rakuten' && settings.buttonPosition === 'inline') {
    _log('🎯 楽天インライン配置モード');
    const priceSelectors = [
      'span[class*="price"]',
      'div[class*="price"]',
      '.price2',
      '[itemprop="price"]',
      '.item_price',
      '.rakutenprice'
    ];

    let priceElement = null;
    for (const selector of priceSelectors) {
      priceElement = document.querySelector(selector);
      if (priceElement) break;
    }

    if (priceElement) {
      _log('✅ 価格要素の隣に配置');
      buttonContainer.style.position = 'relative';
      buttonContainer.style.marginTop = '15px';
      buttonContainer.style.display = 'flex';
      button.style.cursor = 'pointer';
      buttonContainer.style.top = '';
      buttonContainer.style.bottom = '';
      buttonContainer.style.right = '';
      priceElement.parentElement.insertBefore(buttonContainer, priceElement.nextSibling);
    } else {
      _log('⚠️ 価格要素が見つからないため、body に追加');
      document.body.appendChild(buttonContainer);
    }
  } else {
    _log('✅ ボタンコンテナを body に追加');
    document.body.appendChild(buttonContainer);
  }

  _log('🎉 ボタン配置完了！');
  if (_isPayPaySite) _ppSyncVisibility();

  // v1.6.6: 直接送信の受け口（GAS）ウォームアップ。コールドスタート（45〜60秒）対策。
  // 全サイト共通でデータ抽出・ボタン作成完了時に一度だけキックする（background-direct.js 側で 10 分デデュープ）。
  try {
    chrome.runtime.sendMessage({ action: 'warmupWebhook' }).catch(() => {});
  } catch (_) {}

  // プレビューモーダル表示関数
  async function showPreviewModal(data, site, colors, settings) {
    // メルカリ: モーダルを開いた時点の商品IDを固定（画面上の編集可能な値ではなくこちらで送信前に照合する）
    const originalItemId = data && data.url;
    _log('🎨 モーダル表示開始');
    _log('📦 データ:', data);
    _log('🖼️ 画像URL:', data.imageUrl);

    const existingModal = document.getElementById('unified-scraper-modal');
    if (existingModal) {
      existingModal.remove();
    }

    // キーワード検出
    // alertKeywords（オプション画面の「除外キーワード」）を赤ハイライト用に使用
    // popupKeywords（オプション画面の「注目キーワード」）を黄色ハイライト用に使用
    const excludeKeywords = Array.isArray(settings.alertKeywords) ? settings.alertKeywords.filter(k => k.trim()) : (typeof settings.alertKeywords === 'string' && settings.alertKeywords ? settings.alertKeywords.split('\n').filter(k => k.trim()) : []);
    const attentionKeywords = Array.isArray(settings.popupKeywords) ? settings.popupKeywords.filter(k => k.trim()) : (typeof settings.popupKeywords === 'string' && settings.popupKeywords ? settings.popupKeywords.split('\n').filter(k => k.trim()) : []);

    // タイトルと説明文の両方でキーワード検出
    const title = data.title || data.name || '';
    const description = site === 'amazon' ? data.details : data.description;
    const titleDetection = detectKeywords(title, excludeKeywords, attentionKeywords);
    const descDetection = detectKeywords(description, excludeKeywords, attentionKeywords);

    // 両方の検出結果をマージ
    const keywordDetection = {
      excludeMatches: [...new Set([...titleDetection.excludeMatches, ...descDetection.excludeMatches])],
      alertMatches: [...new Set([...titleDetection.alertMatches, ...descDetection.alertMatches])],
      hasExclude: titleDetection.hasExclude || descDetection.hasExclude,
      hasAlert: titleDetection.hasAlert || descDetection.hasAlert
    };

    // 検出されたキーワードをカンマ区切りで保存（AI列に出力）
    const detectedKeywords = [...keywordDetection.excludeMatches, ...keywordDetection.alertMatches].join(', ');
    data.keywords = detectedKeywords;

    // フリマサイトのアラート判定
    const furimaAlerts = [];
    if (site === 'mercari' || site === 'mercari_shop' || site === 'yahuoku' || site === 'paypayfurima' || site === 'rakuma') {
      _log('🔍 アラート判定開始');
      _log('設定値:', {
        alertBadRate: settings.alertBadRate,
        alertLowReviewCount: settings.alertLowReviewCount,
        alertDaysFromListing: settings.alertDaysFromListing,
        alertDaysFromUpdate: settings.alertDaysFromUpdate
      });
      _log('商品データ:', {
        badRate: data.badRate,
        reviewCount: data.reviewCount,
        listedElapsedDays: data.listedElapsedDays,
        updatedElapsedDays: data.updatedElapsedDays
      });

      // 悪い評価率のアラート
      if (settings.alertBadRate && data.badRate) {
        const badRate = parseFloat(data.badRate);
        if (!isNaN(badRate) && badRate >= settings.alertBadRate) {
          furimaAlerts.push({
            type: 'warning',
            title: '⚠️ 悪い評価率が高い',
            message: `悪い評価率: ${badRate}%（設定値: ${settings.alertBadRate}%以上）`
          });
        }
      }

      // 評価件数のアラート
      if (settings.alertLowReviewCount && data.reviewCount) {
        const reviewCount = parseInt(data.reviewCount);
        if (!isNaN(reviewCount) && reviewCount <= settings.alertLowReviewCount) {
          furimaAlerts.push({
            type: 'warning',
            title: '⚠️ 評価件数が少ない',
            message: `評価件数: ${reviewCount}件（設定値: ${settings.alertLowReviewCount}件以下）`
          });
        }
      } else if (!data.reviewCount || data.reviewCount === '') {
        // 評価件数が取得できなかった場合
        furimaAlerts.push({
          type: 'warning',
          title: '⚠️ 評価件数が取得できませんでした',
          message: '出品者の評価件数を取得できませんでした。手動で確認してください'
        });
      }

      // 出品経過日数のアラート
      if (data.platform !== 'yahuoku' && settings.alertDaysFromListing && data.listedElapsedDays) { // ヤフオクは残り日数のため除外
        const elapsedDays = parseFloat(data.listedElapsedDays);
        if (!isNaN(elapsedDays) && elapsedDays >= settings.alertDaysFromListing) {
          furimaAlerts.push({
            type: 'info',
            title: '📅 出品から時間が経過',
            message: `出品からの経過日数: ${Math.floor(elapsedDays)}日（設定値: ${settings.alertDaysFromListing}日以上）`
          });
        }
      }

      // 更新経過日数のアラート
      if (settings.alertDaysFromUpdate && data.updatedElapsedDays) {
        const elapsedDays = parseFloat(data.updatedElapsedDays);
        if (!isNaN(elapsedDays) && elapsedDays >= settings.alertDaysFromUpdate) {
          furimaAlerts.push({
            type: 'info',
            title: '🔄 更新から時間が経過',
            message: `更新からの経過日数: ${Math.floor(elapsedDays)}日（設定値: ${settings.alertDaysFromUpdate}日以上）`
          });
        }
      }

      // 発送日数のアラート（4日以上）
      if (settings.alertHandlingDays && data.handlingDays) {
        const handlingDaysText = data.handlingDays.toString();
        const rangeMatch = handlingDaysText.match(/(\d+)[〜～~](\d+)/);
        const singleMatch = handlingDaysText.match(/(\d+)/);

        let maxDays = 0;
        if (rangeMatch) {
          maxDays = parseInt(rangeMatch[2]);
        } else if (singleMatch) {
          maxDays = parseInt(singleMatch[1]);
        }

        if (maxDays >= 8) {
          furimaAlerts.push({
            type: 'error',
            title: '🚨 発送日数がとても長い',
            message: `発送までの日数: ${handlingDaysText}（8日以上）`
          });
        } else if (maxDays >= 4) {
          furimaAlerts.push({
            type: 'warning',
            title: '📦 発送日数が長い',
            message: `発送までの日数: ${handlingDaysText}`
          });
        }
      }
    }

    _log('🔔 フリマアラート判定結果:', furimaAlerts);

    const overlay = document.createElement('div');
    overlay.id = 'unified-scraper-modal';
    overlay.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      background-color: rgba(0, 0, 0, 0.5);
      z-index: 10000;
      display: flex;
      align-items: center;
      justify-content: center;
      animation: fadeIn 0.2s;
    `;

    const modal = document.createElement('div');
    modal.style.cssText = `
      background-color: white;
      border-radius: 12px;
      padding: 30px;
      max-width: 800px;
      width: 90%;
      max-height: 90vh;
      overflow-y: auto;
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.3);
      animation: slideUp 0.3s;
    `;

    let modalContent = '';

    if (site === 'amazon') {
      // 画像ギャラリー
      const imageUrls = data.imageUrl ? _splitImageUrls(data.imageUrl) : [];

      modalContent = `
        <h2 style="margin: 0 0 20px 0; color: #333; font-size: 20px; border-bottom: 2px solid ${colors.primary}; padding-bottom: 10px;">
          商品情報の確認・編集
        </h2>

        ${imageUrls.length > 0 ? `
        <div style="margin-bottom: 20px;">
          <div style="position: relative; text-align: center; background: #f5f5f5; border-radius: 8px; padding: 20px;">
            <img id="gallery-image" src="${imageUrls[0]}" alt="商品画像" style="max-width: 400px; max-height: 400px; border: 1px solid #ddd; border-radius: 8px; object-fit: contain;">
            ${imageUrls.length > 1 ? `
              <button id="gallery-prev" style="position: absolute; left: 10px; top: 50%; transform: translateY(-50%); background: rgba(0,0,0,0.5); color: white; border: none; border-radius: 50%; width: 40px; height: 40px; font-size: 20px; cursor: pointer;">‹</button>
              <button id="gallery-next" style="position: absolute; right: 10px; top: 50%; transform: translateY(-50%); background: rgba(0,0,0,0.5); color: white; border: none; border-radius: 50%; width: 40px; height: 40px; font-size: 20px; cursor: pointer;">›</button>
              <div style="font-size: 12px; color: #666; margin-top: 10px;">
                <span id="gallery-counter">1</span> / ${imageUrls.length}
              </div>
            ` : ''}
          </div>
        </div>
        ` : ''}

        <div style="margin-bottom: 20px;">
          <label style="display: block; font-weight: bold; margin-bottom: 8px; color: #555;">
            プラットフォーム
          </label>
          <input type="text" id="preview-platform" value="${data.supplier}" readonly
            style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 4px; background-color: #f5f5f5; font-size: 14px;">
        </div>

        <div style="margin-bottom: 20px;">
          <label style="display: block; font-weight: bold; margin-bottom: 8px; color: #555;">
            ASIN
          </label>
          <input type="text" id="preview-asin" value="${data.asin}" readonly
            style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 4px; background-color: #f5f5f5; font-size: 14px;">
        </div>

        <div style="margin-bottom: 20px;">
          <label style="display: block; font-weight: bold; margin-bottom: 8px; color: #555;">
            🔸 価格<span style="color: ${colors.primary}; font-size: 12px; margin-left: 8px;">※要確認</span>
          </label>
          <input type="text" id="preview-price" value="${data.price}"
            style="width: 100%; padding: 10px; border: 2px solid #ff9800; border-radius: 4px; font-size: 16px; font-weight: bold;">
          <div style="font-size: 12px; color: #666; margin-top: 5px;">
            抽出された価格が正しいか確認してください。誤っている場合は修正できます。
          </div>
        </div>

        <div style="margin-bottom: 20px;">
          <label style="display: block; font-weight: bold; margin-bottom: 8px; color: #555;">
            商品名
          </label>
          ${titleDetection.hasExclude || titleDetection.hasAlert ? `
            <div id="title-preview" style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 14px; background: white; margin-bottom: 10px; line-height: 1.6;">${highlightKeywords(data.title || '', excludeKeywords, attentionKeywords)}</div>
          ` : ''}
          <textarea id="preview-name" rows="2"
            style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 14px; resize: vertical;">${data.title}</textarea>
        </div>

        <div style="margin-bottom: 20px;">
          <label style="display: block; font-weight: bold; margin-bottom: 8px; color: #555;">
            🔸 商品詳細<span style="color: ${colors.primary}; font-size: 12px; margin-left: 8px;">※要確認</span>
          </label>
          ${keywordDetection.hasExclude || keywordDetection.hasAlert ? `
            <div style="margin-bottom: 10px; padding: 12px; border-radius: 6px; background: #f5f5f5; border-left: 4px solid ${keywordDetection.hasExclude ? '#ff5252' : '#ffeb3b'};">
              ${keywordDetection.hasExclude ? `
                <div style="margin-bottom: ${keywordDetection.hasAlert ? '8px' : '0'};">
                  <strong style="color: #ff5252;">🚨 除外キーワード検出</strong>
                  <div style="font-size: 12px; color: #666; margin-top: 4px;">
                    ${keywordDetection.excludeMatches.map(kw => `<span style="background: #ff5252; color: white; padding: 2px 6px; border-radius: 3px; margin-right: 4px; display: inline-block; margin-bottom: 4px;">${kw}</span>`).join('')}
                  </div>
                </div>
              ` : ''}
              ${keywordDetection.hasAlert ? `
                <div>
                  <strong style="color: #f57c00;">⚠️ 注目キーワード検出</strong>
                  <div style="font-size: 12px; color: #666; margin-top: 4px;">
                    ${keywordDetection.alertMatches.map(kw => `<span style="background: #ffeb3b; color: #000; padding: 2px 6px; border-radius: 3px; margin-right: 4px; display: inline-block; margin-bottom: 4px;">${kw}</span>`).join('')}
                  </div>
                </div>
              ` : ''}
            </div>
          ` : ''}
          <div id="description-preview" style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 14px; background: white; max-height: 200px; overflow-y: auto; white-space: pre-wrap; word-wrap: break-word; line-height: 1.6; margin-bottom: 10px;">${highlightKeywords(data.details || '', excludeKeywords, attentionKeywords)}</div>
          <textarea id="preview-description" rows="8"
            style="width: 100%; padding: 10px; border: 2px solid #ff9800; border-radius: 4px; font-size: 14px; resize: vertical;">${data.details}</textarea>
          <div style="font-size: 12px; color: #666; margin-top: 5px;">
            不要な情報や重複した内容があれば削除してください。
          </div>
        </div>

        <div style="margin-bottom: 30px;">
          <label style="display: block; font-weight: bold; margin-bottom: 8px; color: #555;">
            出品者
          </label>
          <input type="text" id="preview-seller" value="${data.sellerId}"
            style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 14px;">
        </div>
      `;
    } else if (site === 'mercari' || site === 'mercari_shop' || site === 'yahuoku' || site === 'paypayfurima' || site === 'rakuma') {
      // フリマサイト（38フィールド表示）
      _log('🏪 フリマサイトモーダル表示');

      // 画像ギャラリー（配列または文字列に対応）
      const imageUrls = Array.isArray(data.imageUrl)
        ? data.imageUrl.filter(url => url)
        : data.imageUrl
          ? _splitImageUrls(data.imageUrl)
          : [];

      const imageCount = imageUrls.length;

      modalContent = `
        <h2 style="margin: 0 0 20px 0; color: #333; font-size: 20px; border-bottom: 2px solid ${colors.primary}; padding-bottom: 10px;">
          🏪 フリマ商品情報の確認（38フィールド）
        </h2>

        ${furimaAlerts.length > 0 ? `
        <div style="margin-bottom: 20px; padding: 18px; border-radius: 8px; background: #ffebee; border: 3px solid #f44336; box-shadow: 0 4px 12px rgba(244, 67, 54, 0.3);">
          <h3 style="margin: 0 0 15px 0; color: #c62828; font-size: 18px; font-weight: 700; display: flex; align-items: center; gap: 8px;">
            <span style="font-size: 24px;">🚨</span>
            <span>アラート通知</span>
          </h3>
          ${furimaAlerts.map(alert => `
            <div style="padding: 12px; margin-bottom: 10px; border-radius: 6px; background: white; border-left: 4px solid #f44336; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
              <div style="font-weight: 700; color: #d32f2f; margin-bottom: 6px; font-size: 15px;">${alert.title}</div>
              <div style="font-size: 14px; color: #333; font-weight: 500;">${alert.message}</div>
            </div>
          `).join('')}
        </div>
        ` : ''}

        ${imageUrls.length > 0 ? `
        <div style="margin-bottom: 20px;">
          <div style="position: relative; text-align: center; background: #f5f5f5; border-radius: 8px; padding: 20px;">
            <img id="gallery-image" src="${imageUrls[0]}" alt="商品画像" style="max-width: 400px; max-height: 400px; border: 1px solid #ddd; border-radius: 8px; object-fit: contain;">
            ${imageUrls.length > 1 ? `
              <button id="gallery-prev" style="position: absolute; left: 10px; top: 50%; transform: translateY(-50%); background: rgba(0,0,0,0.5); color: white; border: none; border-radius: 50%; width: 40px; height: 40px; font-size: 20px; cursor: pointer;">‹</button>
              <button id="gallery-next" style="position: absolute; right: 10px; top: 50%; transform: translateY(-50%); background: rgba(0,0,0,0.5); color: white; border: none; border-radius: 50%; width: 40px; height: 40px; font-size: 20px; cursor: pointer;">›</button>
              <div style="font-size: 12px; color: #666; margin-top: 10px;">
                <span id="gallery-counter">1</span> / ${imageUrls.length}枚（最大20枚）
              </div>
            ` : ''}
          </div>
        </div>
        ` : ''}

        <!-- 基本情報セクション -->
        <div style="background: #f8f9fa; padding: 15px; border-radius: 8px; margin-bottom: 20px;">
          <h3 style="margin: 0 0 15px 0; color: #333; font-size: 16px; font-weight: 600;">📦 基本情報（1-6列）</h3>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px;">
            <div>
              <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">1. プラットフォーム</label>
              <input type="text" id="preview-platform" value="${data.platform || ''}" readonly style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; background: #fff; font-size: 13px;">
            </div>
            <div>
              <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">3. 価格</label>
              <input type="text" id="preview-price" value="${data.price || ''}" style="width: 100%; padding: 8px; border: 2px solid #ff9800; border-radius: 4px; font-size: 13px; font-weight: bold;">
            </div>
          </div>

          <div style="margin-bottom: 10px;">
            <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">2. 商品URL</label>
            <input type="text" id="preview-url" value="${data.url || ''}" readonly style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; background: #f5f5f5; font-size: 13px;">
          </div>

          <div style="margin-bottom: 10px;">
            <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">4. 商品名</label>
            ${titleDetection.hasExclude || titleDetection.hasAlert ? `
              <div id="title-preview" style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; font-size: 13px; background: white; margin-bottom: 8px; line-height: 1.5;">${highlightKeywords(data.name || '', excludeKeywords, attentionKeywords)}</div>
            ` : ''}
            <textarea id="preview-name" rows="2" style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; font-size: 13px; resize: vertical;">${data.name || ''}</textarea>
          </div>

          <div style="margin-bottom: 10px;">
            <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">5. 説明</label>
            ${keywordDetection.hasExclude || keywordDetection.hasAlert ? `
              <div style="margin-bottom: 8px; padding: 10px; border-radius: 4px; background: #f5f5f5; border-left: 4px solid ${keywordDetection.hasExclude ? '#ff5252' : '#ffeb3b'};">
                ${keywordDetection.hasExclude ? `
                  <div style="margin-bottom: 6px;">
                    <strong style="color: #ff5252;">🚨 除外キーワード検出</strong>
                    <div style="font-size: 12px; color: #666; margin-top: 4px;">
                      ${keywordDetection.excludeMatches.map(kw => `<span style="background: #ff5252; color: white; padding: 2px 6px; border-radius: 3px; margin-right: 4px; display: inline-block; margin-bottom: 4px;">${kw}</span>`).join('')}
                    </div>
                  </div>
                ` : ''}
                ${keywordDetection.hasAlert ? `
                  <div>
                    <strong style="color: #f57c00;">⚠️ 注目キーワード検出</strong>
                    <div style="font-size: 12px; color: #666; margin-top: 4px;">
                      ${keywordDetection.alertMatches.map(kw => `<span style="background: #ffeb3b; color: #000; padding: 2px 6px; border-radius: 3px; margin-right: 4px; display: inline-block; margin-bottom: 4px;">${kw}</span>`).join('')}
                    </div>
                  </div>
                ` : ''}
              </div>
            ` : ''}
            <div id="description-preview" style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; font-size: 13px; background: white; max-height: 150px; overflow-y: auto; white-space: pre-wrap; word-wrap: break-word; line-height: 1.5;">${highlightKeywords(data.description || '', excludeKeywords, attentionKeywords)}</div>
            <textarea id="preview-description" rows="4" style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; font-size: 13px; resize: vertical; margin-top: 8px;">${data.description || ''}</textarea>
          </div>

          <div>
            <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">6. 出品者</label>
            <input type="text" id="preview-seller" value="${data.seller || ''}" style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; font-size: 13px;">
          </div>
        </div>

        <!-- 画像情報セクション -->
        <div style="background: #e8f5e9; padding: 15px; border-radius: 8px; margin-bottom: 20px;">
          <h3 style="margin: 0 0 10px 0; color: #333; font-size: 16px; font-weight: 600;">🖼️ 画像情報（7-26列）</h3>
          <div style="font-size: 13px; color: #555;">
            画像枚数: <strong>${imageCount}</strong>枚 / 20枚<br>
            <span style="font-size: 12px; color: #666;">※ギャラリーで確認できます</span>
          </div>
        </div>

        <!-- フリマ固有情報セクション -->
        <div style="background: #fff3e0; padding: 15px; border-radius: 8px; margin-bottom: 20px;">
          <h3 style="margin: 0 0 15px 0; color: #333; font-size: 16px; font-weight: 600;">📋 フリマ固有情報（27-38列）</h3>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px;">
            <div>
              <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">27. 評価件数</label>
              <input type="text" value="${data.reviewCount || '-'}" readonly style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; background: ${settings.alertLowReviewCount && data.reviewCount && parseInt(data.reviewCount) <= settings.alertLowReviewCount ? '#ffcdd2' : '#f5f5f5'}; font-size: 13px; font-weight: ${settings.alertLowReviewCount && data.reviewCount && parseInt(data.reviewCount) <= settings.alertLowReviewCount ? 'bold' : 'normal'};">
            </div>
            <div>
              <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">28. 悪い評価率</label>
              <input type="text" value="${data.badRate || '-'}" readonly style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; background: ${settings.alertBadRate && data.badRate && parseFloat(data.badRate) >= settings.alertBadRate ? '#ffcdd2' : '#f5f5f5'}; font-size: 13px; font-weight: ${settings.alertBadRate && data.badRate && parseFloat(data.badRate) >= settings.alertBadRate ? 'bold' : 'normal'};">
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px;">
            <div>
              <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">29. 出品日時</label>
              <input type="text" value="${data.listedFmt || '-'}" readonly style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; background: #f5f5f5; font-size: 13px;">
            </div>
            <div>
              <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">30. 更新日時</label>
              <input type="text" value="${data.updatedFmt || '-'}" readonly style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; background: #f5f5f5; font-size: 13px;">
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; margin-bottom: 10px;">
            <div>
              <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">31. 発送日数</label>
              <input type="text" value="${data.handlingDays || '-'}" readonly style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; background: #f5f5f5; font-size: 13px;">
            </div>
            <div>
              <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">32. 出品経過日数</label>
              <input type="text" value="${data.listedElapsedDays || '-'}" readonly style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; background: ${data.platform !== 'yahuoku' && settings.alertDaysFromListing && data.listedElapsedDays && parseFloat(data.listedElapsedDays) >= settings.alertDaysFromListing ? '#ffcdd2' : '#f5f5f5'}; font-size: 13px; font-weight: ${data.platform !== 'yahuoku' && settings.alertDaysFromListing && data.listedElapsedDays && parseFloat(data.listedElapsedDays) >= settings.alertDaysFromListing ? 'bold' : 'normal'};">
            </div>
            <div>
              <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">33. 更新経過日数</label>
              <input type="text" value="${data.updatedElapsedDays || '-'}" readonly style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; background: ${settings.alertDaysFromUpdate && data.updatedElapsedDays && parseFloat(data.updatedElapsedDays) >= settings.alertDaysFromUpdate ? '#ffcdd2' : '#f5f5f5'}; font-size: 13px; font-weight: ${settings.alertDaysFromUpdate && data.updatedElapsedDays && parseFloat(data.updatedElapsedDays) >= settings.alertDaysFromUpdate ? 'bold' : 'normal'};">
            </div>
          </div>

          <div style="margin-bottom: 10px;">
            <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">34. 検知キーワード</label>
            <input type="text" value="${data.keywords || '-'}" readonly style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; background: #f5f5f5; font-size: 13px;">
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px;">
            <div>
              <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">35. 商品の状態</label>
              <input type="text" value="${data.condition || '-'}" readonly style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; background: #f5f5f5; font-size: 13px;">
            </div>
            <div>
              <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">36. 配送料の負担</label>
              <input type="text" value="${data.shippingPayer || '-'}" readonly style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; background: #f5f5f5; font-size: 13px;">
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
            <div>
              <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">37. 配送方法</label>
              <input type="text" value="${data.shippingMethod || '-'}" readonly style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; background: #f5f5f5; font-size: 13px;">
            </div>
            <div>
              <label style="display: block; font-size: 12px; color: #666; margin-bottom: 4px;">38. 発送元の地域</label>
              <input type="text" value="${data.shipFrom || '-'}" readonly style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; background: #f5f5f5; font-size: 13px;">
            </div>
          </div>
        </div>
      `;
    } else {
      // eBay, 楽天, Yahoo!ショッピング, ハードオフ
      const priceLabel = (site === 'rakuten' || site === 'yahooshopping' || site === 'hardoff') ? '価格（送料込み）' : '価格';
      const priceType = (site === 'rakuten' || site === 'yahooshopping') ? 'number' : 'number';
      const priceStep = (site === 'rakuten' || site === 'hardoff') ? '' : 'step="0.01"';
      // ハードオフは送料込みの total をプレビューに表示する
      const priceValue = (site === 'hardoff' && Number.isFinite(Number(data.total))) ? Number(data.total) : data.price;

      // 画像ギャラリー（配列または文字列に対応）
      const imageUrls = Array.isArray(data.imageUrl)
        ? data.imageUrl.filter(url => url)
        : data.imageUrl
          ? _splitImageUrls(data.imageUrl)
          : [];

      modalContent = `
        <h2 style="margin: 0 0 20px 0; color: #333; font-size: 20px; border-bottom: 2px solid ${colors.primary}; padding-bottom: 10px;">
          商品情報の確認・編集
        </h2>

        ${imageUrls.length > 0 ? `
        <div style="margin-bottom: 20px;">
          <div style="position: relative; text-align: center; background: #f5f5f5; border-radius: 8px; padding: 20px;">
            <img id="gallery-image" src="${imageUrls[0]}" alt="商品画像" style="max-width: 400px; max-height: 400px; border: 1px solid #ddd; border-radius: 8px; object-fit: contain;">
            ${imageUrls.length > 1 ? `
              <button id="gallery-prev" style="position: absolute; left: 10px; top: 50%; transform: translateY(-50%); background: rgba(0,0,0,0.5); color: white; border: none; border-radius: 50%; width: 40px; height: 40px; font-size: 20px; cursor: pointer;">‹</button>
              <button id="gallery-next" style="position: absolute; right: 10px; top: 50%; transform: translateY(-50%); background: rgba(0,0,0,0.5); color: white; border: none; border-radius: 50%; width: 40px; height: 40px; font-size: 20px; cursor: pointer;">›</button>
              <div style="font-size: 12px; color: #666; margin-top: 10px;">
                <span id="gallery-counter">1</span> / ${imageUrls.length}
              </div>
            ` : ''}
          </div>
        </div>
        ` : ''}

        <div style="margin-bottom: 20px;">
          <label style="display: block; font-weight: bold; margin-bottom: 8px; color: #555;">
            プラットフォーム
          </label>
          <input type="text" id="preview-platform" value="${data.platform}" readonly
            style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 4px; background-color: #f5f5f5; font-size: 14px;">
        </div>

        <div style="margin-bottom: 20px;">
          <label style="display: block; font-weight: bold; margin-bottom: 8px; color: #555;">
            商品URL
          </label>
          <input type="text" id="preview-url" value="${data.url}" readonly
            style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 4px; background-color: #f5f5f5; font-size: 14px;">
        </div>

        <div style="margin-bottom: 20px;">
          <label style="display: block; font-weight: bold; margin-bottom: 8px; color: #555;">
            🔸 ${priceLabel}<span style="color: ${colors.primary}; font-size: 12px; margin-left: 8px;">※要確認</span>
          </label>
          <input type="${priceType}" id="preview-price" value="${priceValue}" ${priceStep}
            style="width: 100%; padding: 10px; border: 2px solid #ff9800; border-radius: 4px; font-size: 16px; font-weight: bold;">
          <div style="font-size: 12px; color: #666; margin-top: 5px;">
            抽出された価格が正しいか確認してください。誤っている場合は修正できます。
          </div>
        </div>

        <div style="margin-bottom: 20px;">
          <label style="display: block; font-weight: bold; margin-bottom: 8px; color: #555;">
            商品名
          </label>
          ${titleDetection.hasExclude || titleDetection.hasAlert ? `
            <div id="title-preview" style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 14px; background: white; margin-bottom: 10px; line-height: 1.6;">${highlightKeywords(data.name || '', excludeKeywords, attentionKeywords)}</div>
          ` : ''}
          <textarea id="preview-name" rows="2"
            style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 14px; resize: vertical;">${data.name}</textarea>
        </div>

        <div style="margin-bottom: 20px;">
          <label style="display: block; font-weight: bold; margin-bottom: 8px; color: #555;">
            🔸 商品詳細<span style="color: ${colors.primary}; font-size: 12px; margin-left: 8px;">※要確認</span>
          </label>
          ${keywordDetection.hasExclude || keywordDetection.hasAlert ? `
            <div style="margin-bottom: 10px; padding: 12px; border-radius: 6px; background: #f5f5f5; border-left: 4px solid ${keywordDetection.hasExclude ? '#ff5252' : '#ffeb3b'};">
              ${keywordDetection.hasExclude ? `
                <div style="margin-bottom: ${keywordDetection.hasAlert ? '8px' : '0'};">
                  <strong style="color: #ff5252;">🚨 除外キーワード検出</strong>
                  <div style="font-size: 12px; color: #666; margin-top: 4px;">
                    ${keywordDetection.excludeMatches.map(kw => `<span style="background: #ff5252; color: white; padding: 2px 6px; border-radius: 3px; margin-right: 4px; display: inline-block; margin-bottom: 4px;">${kw}</span>`).join('')}
                  </div>
                </div>
              ` : ''}
              ${keywordDetection.hasAlert ? `
                <div>
                  <strong style="color: #f57c00;">⚠️ 注目キーワード検出</strong>
                  <div style="font-size: 12px; color: #666; margin-top: 4px;">
                    ${keywordDetection.alertMatches.map(kw => `<span style="background: #ffeb3b; color: #000; padding: 2px 6px; border-radius: 3px; margin-right: 4px; display: inline-block; margin-bottom: 4px;">${kw}</span>`).join('')}
                  </div>
                </div>
              ` : ''}
            </div>
          ` : ''}
          <div id="description-preview" style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 14px; background: white; max-height: 200px; overflow-y: auto; white-space: pre-wrap; word-wrap: break-word; line-height: 1.6; margin-bottom: 10px;">${highlightKeywords(data.description || '', excludeKeywords, attentionKeywords)}</div>
          <textarea id="preview-description" rows="8"
            style="width: 100%; padding: 10px; border: 2px solid #ff9800; border-radius: 4px; font-size: 14px; resize: vertical;">${data.description}</textarea>
          <div style="font-size: 12px; color: #666; margin-top: 5px;">
            ${(site === 'rakuten' || site === 'yahooshopping' || site === 'hardoff') ? '不要な検索タグや重複した情報があれば削除してください。' : '不要な情報や重複した内容があれば削除してください。'}
          </div>
        </div>

        <div style="margin-bottom: 30px;">
          <label style="display: block; font-weight: bold; margin-bottom: 8px; color: #555;">
            出品者
          </label>
          <input type="text" id="preview-seller" value="${data.seller}"
            style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 14px;">
        </div>
      `;
    }

    // スプレッドシート選択ドロップダウンを追加
    modalContent += `
      <div id="sheet-selector-container" style="margin-top: 20px; display: none;">
        <label style="display: block; font-weight: 600; margin-bottom: 8px; color: #555;">
          📊 出力先スプレッドシート:
        </label>
        <select id="sheet-selector" style="width: 100%; padding: 10px; border: 2px solid #4CAF50; border-radius: 6px; font-size: 14px; background: white; cursor: pointer;">
          <option value="">読み込み中...</option>
        </select>
      </div>

      <div style="display: flex; gap: 10px; flex-wrap: wrap; margin-top: 20px;">
        <button id="modal-copy" style="flex: 1; min-width: 150px; padding: 12px 20px; background: linear-gradient(135deg, ${colors.primary} 0%, ${colors.hover} 100%); color: white; border: none; border-radius: 6px; font-size: 14px; font-weight: 600; cursor: pointer; transition: all 0.2s; box-shadow: 0 2px 8px rgba(0,0,0,0.1);">
          📋 クリップボードにコピー
        </button>
        <button id="modal-export" style="flex: 1; min-width: 150px; padding: 12px 20px; background: linear-gradient(135deg, #4CAF50 0%, #45a049 100%); color: white; border: none; border-radius: 6px; font-size: 14px; font-weight: 600; cursor: pointer; transition: all 0.2s; box-shadow: 0 2px 8px rgba(0,0,0,0.1);">
          📊 スプレッドシートに追加
        </button>
        <button id="modal-cancel" style="flex: 1; min-width: 150px; padding: 12px 20px; background: #f5f5f5; color: #666; border: none; border-radius: 6px; font-size: 14px; font-weight: 600; cursor: pointer; transition: all 0.2s;">
          閉じる
        </button>
      </div>
    `;

    modal.innerHTML = modalContent;
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    // 画像ギャラリー機能を初期化（配列または文字列に対応）
    const imageUrls = Array.isArray(data.imageUrl)
      ? data.imageUrl.filter(url => url)
      : data.imageUrl
        ? _splitImageUrls(data.imageUrl)
        : [];
    if (imageUrls.length > 1) {
      let currentImageIndex = 0;
      const galleryImage = document.getElementById('gallery-image');
      const galleryCounter = document.getElementById('gallery-counter');
      const prevBtn = document.getElementById('gallery-prev');
      const nextBtn = document.getElementById('gallery-next');

      const updateGallery = () => {
        galleryImage.src = imageUrls[currentImageIndex];
        galleryCounter.textContent = currentImageIndex + 1;
      };

      prevBtn.addEventListener('click', () => {
        currentImageIndex = (currentImageIndex - 1 + imageUrls.length) % imageUrls.length;
        updateGallery();
      });

      nextBtn.addEventListener('click', () => {
        currentImageIndex = (currentImageIndex + 1) % imageUrls.length;
        updateGallery();
      });

      // キーボード操作対応
      const keyHandler = (e) => {
        if (e.key === 'ArrowLeft') {
          currentImageIndex = (currentImageIndex - 1 + imageUrls.length) % imageUrls.length;
          updateGallery();
        } else if (e.key === 'ArrowRight') {
          currentImageIndex = (currentImageIndex + 1) % imageUrls.length;
          updateGallery();
        }
      };
      document.addEventListener('keydown', keyHandler);

      // モーダルを閉じるときにイベントリスナーを削除
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
          document.removeEventListener('keydown', keyHandler);
        }
      });
    }

    // スプレッドシート選択ドロップダウンを初期化
    await initSheetSelector();

    // キャンセルボタン
    document.getElementById('modal-cancel').addEventListener('click', () => {
      overlay.remove();
    });

    // コピーボタン
    document.getElementById('modal-copy').addEventListener('click', async () => {
      let editedData;

      if (site === 'amazon') {
        editedData = {
          supplier: document.getElementById('preview-platform').value,
          asin: document.getElementById('preview-asin').value,
          price: document.getElementById('preview-price').value,
          title: document.getElementById('preview-name').value,
          details: document.getElementById('preview-description').value,
          sellerId: document.getElementById('preview-seller').value,
          imageUrl: data.imageUrl // 元のデータから画像URLを保持
        };
      } else {
        const previewPriceRaw = document.getElementById('preview-price').value;
        const previewPriceInt = parseInt(previewPriceRaw, 10) || 0;
        const previewPriceFloat = parseFloat(previewPriceRaw) || 0;
        // ハードオフ：プレビューには合計値が表示されているので、編集値は total。price は total - shipping で逆算（内部整合性を保つ）
        const hardoffShippingForEdit = Number(data.shipping) || 0;
        const hardoffPriceFromTotal = Math.max(0, previewPriceInt - hardoffShippingForEdit);
        editedData = {
          platform: document.getElementById('preview-platform').value,
          url: document.getElementById('preview-url').value,
          price: site === 'hardoff'
            ? hardoffPriceFromTotal
            : ((site === 'rakuten') ? previewPriceInt : previewPriceFloat),
          name: document.getElementById('preview-name').value,
          description: document.getElementById('preview-description').value,
          seller: document.getElementById('preview-seller').value,
          imageUrl: data.imageUrl // 元のデータから画像URLを保持
        };

        if (site === 'hardoff') {
          editedData.shipping = hardoffShippingForEdit;
          editedData.shippingSource = data.shippingSource || 'default';
          editedData.total = previewPriceInt;
        }

        // フリマサイトの追加フィールドを保持
        if (site === 'mercari' || site === 'mercari_shop' || site === 'yahuoku' || site === 'paypayfurima' || site === 'rakuma') {
          editedData.reviewCount = data.reviewCount || '';
          editedData.badRate = data.badRate || '';
          editedData.listedFmt = data.listedFmt || '';
          editedData.updatedFmt = data.updatedFmt || '';
          editedData.handlingDays = data.handlingDays || '';
          editedData.listedElapsedDays = data.listedElapsedDays || '';
          editedData.updatedElapsedDays = data.updatedElapsedDays || '';
          editedData.keywords = data.keywords || '';
          editedData.condition = data.condition || '';
          editedData.shippingPayer = data.shippingPayer || '';
          editedData.shippingMethod = data.shippingMethod || '';
          editedData.shipFrom = data.shipFrom || '';
          if (site === 'yahuoku') { editedData.noBuyNow = !!data.noBuyNow; editedData.shippingUnreadable = !!data.shippingUnreadable; }
        }

        // 楽天の場合アラートチェック
        if (site === 'rakuten') {
          const alerts = checkRakutenAlerts(editedData, settings);
          if (alerts.length > 0) {
            const alertMessage = alerts.join('\n');
            if (!confirm(`⚠️ 警告が検出されました:\n\n${alertMessage}\n\nそれでもコピーしますか？`)) {
              return;
            }
          }
        }
      }

      if (!_mercariModalCheck(originalItemId, editedData)) return;
      await copyToClipboard(editedData, site, colors, settings);
      overlay.remove();
    });

    // エクスポートボタン
    const exportBtn = document.getElementById('modal-export');
    if (exportBtn) {
      exportBtn.addEventListener('click', async () => {
        // ボタンを一時的に無効化
        exportBtn.disabled = true;
        const originalText = exportBtn.textContent;
        exportBtn.textContent = '送信中...';
        exportBtn.style.cursor = 'wait';

        // 編集された値を取得
        let editedData;
        if (site === 'amazon') {
          editedData = {
            supplier: document.getElementById('preview-platform').value,
            asin: document.getElementById('preview-asin').value,
            price: document.getElementById('preview-price').value,
            title: document.getElementById('preview-name').value,
            details: document.getElementById('preview-description').value,
            sellerId: document.getElementById('preview-seller').value,
            imageUrl: data.imageUrl // 元のデータから画像URLを保持
          };
        } else {
          const previewPriceRaw = document.getElementById('preview-price').value;
          const previewPriceInt = parseInt(previewPriceRaw, 10) || 0;
          const previewPriceFloat = parseFloat(previewPriceRaw) || 0;
          // ハードオフ：プレビューには合計値が表示されているので、編集値は total。price は total - shipping で逆算（内部整合性を保つ）
          const hardoffShippingForEdit = Number(data.shipping) || 0;
          const hardoffPriceFromTotal = Math.max(0, previewPriceInt - hardoffShippingForEdit);
          editedData = {
            platform: document.getElementById('preview-platform').value,
            url: document.getElementById('preview-url').value,
            price: site === 'hardoff'
              ? hardoffPriceFromTotal
              : ((site === 'rakuten') ? previewPriceInt : previewPriceFloat),
            name: document.getElementById('preview-name').value,
            description: document.getElementById('preview-description').value,
            seller: document.getElementById('preview-seller').value,
            imageUrl: data.imageUrl // 元のデータから画像URLを保持
          };

          if (site === 'hardoff') {
            editedData.shipping = hardoffShippingForEdit;
            editedData.shippingSource = data.shippingSource || 'default';
            editedData.total = previewPriceInt;
          }

          // フリマサイトの追加フィールドを保持
          if (site === 'mercari' || site === 'mercari_shop' || site === 'yahuoku' || site === 'paypayfurima' || site === 'rakuma') {
            editedData.reviewCount = data.reviewCount || '';
            editedData.badRate = data.badRate || '';
            editedData.listedFmt = data.listedFmt || '';
            editedData.updatedFmt = data.updatedFmt || '';
            editedData.handlingDays = data.handlingDays || '';
            editedData.listedElapsedDays = data.listedElapsedDays || '';
            editedData.updatedElapsedDays = data.updatedElapsedDays || '';
            editedData.keywords = data.keywords || '';
            editedData.condition = data.condition || '';
            editedData.shippingPayer = data.shippingPayer || '';
            editedData.shippingMethod = data.shippingMethod || '';
            editedData.shipFrom = data.shipFrom || '';
            // ヤフオク: 送料が読めない商品も、内容確認で価格を直して送る場合は送信を通す
            if (site === 'yahuoku') { editedData.noBuyNow = !!data.noBuyNow; editedData.shippingUnreadable = false; }
          }
        }

        try {
          if (!_mercariModalCheck(originalItemId, editedData)) return;
          await exportToSpreadsheet(editedData, site, colors);
        } catch (error) {
          console.error('Export error:', error);
        } finally {
          // ボタンを再度有効化
          exportBtn.disabled = false;
          exportBtn.textContent = originalText;
          exportBtn.style.cursor = 'pointer';
        }
      });

      // ホバーエフェクト
      exportBtn.addEventListener('mouseenter', () => {
        if (!exportBtn.disabled) {
          exportBtn.style.transform = 'translateY(-2px)';
          exportBtn.style.boxShadow = '0 4px 12px rgba(76, 175, 80, 0.4)';
        }
      });

      exportBtn.addEventListener('mouseleave', () => {
        exportBtn.style.transform = 'translateY(0)';
        exportBtn.style.boxShadow = '0 2px 8px rgba(0,0,0,0.1)';
      });
    }

    // オーバーレイクリックで閉じる
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        overlay.remove();
      }
    });

    // ESCキーで閉じる
    const escHandler = (e) => {
      if (e.key === 'Escape') {
        overlay.remove();
        document.removeEventListener('keydown', escHandler);
      }
    };
    document.addEventListener('keydown', escHandler);
  }

  async function copyToClipboard(data, site, colors, settings) {
    // メルカリ: コピー直前の最終確認（呼び出し側はエラーとして扱う）
    if (!_mercariDataMatchesPage(data)) {
      throw new Error('商品データが現在のページと一致しません。ページを再読み込みしてください。');
    }
    _log('📋 クリップボードコピー開始');
    _log('📊 data.imageUrl:', data.imageUrl);
    _log('⚙️ settings.enableImageInClipboard:', settings.enableImageInClipboard);
    _log('⚙️ settings.imageOutputCount:', settings.imageOutputCount);

    let tsvData;

    // フリマサイト（39フィールド: 基本6 + ページURL1 + 画像20 + フリマ12）
    if (site === 'mercari' || site === 'mercari_shop' || site === 'yahuoku' || site === 'paypayfurima' || site === 'rakuma') {
      _log('🏪 フリマサイト: クリップボードコピー');

      const row = [
        data.platform || '',    // 1. プラットフォーム (A列)
        data.url || '',         // 2. 商品ID (B列)
        data.price || '',       // 3. 価格 (C列)
        data.name || '',        // 4. 商品名 (D列)
        data.description || '', // 5. 説明 (E列)
        data.seller || ''       // 6. 出品者 (F列)
      ];

      // enableImageInClipboard設定で出力範囲を制御
      if (settings.enableImageInClipboard) {
        // 有効時: A〜AM列（全フィールド出力）
        _log('✅ 全フィールド出力モード（A〜AM列）');

        // 7. ページURL (G列)
        row.push(window.location.href);

        // 8-27. 画像20フィールド (H〜AA列)
        const imageUrls = Array.isArray(data.imageUrl) ? data.imageUrl :
                          typeof data.imageUrl === 'string' ? _splitImageUrls(data.imageUrl) : [];

        for (let i = 0; i < 20; i++) {
          const url = imageUrls[i] || '';
          if (url) {
            row.push(`=IMAGE("${url}")`);
          } else {
            row.push(''); // 画像がない場合は空文字
          }
        }

        // 28-39. フリマ固有フィールド（12フィールド）(AB〜AM列)
        row.push(data.reviewCount || '');        // 28. 評価件数
        row.push(data.badRate || '');            // 29. 悪い評価率
        row.push(data.listedFmt || '');          // 30. 出品日時
        row.push(data.updatedFmt || '');         // 31. 更新日時
        row.push(data.handlingDays || '');       // 32. 発送までの日数
        row.push(data.listedElapsedDays || '');  // 33. 出品からの経過日数
        row.push(data.updatedElapsedDays || ''); // 34. 更新からの経過日数
        row.push(data.keywords || '');           // 35. 検知キーワード
        row.push(data.condition || '');          // 36. 商品の状態
        row.push(data.shippingPayer || '');      // 37. 配送料の負担
        row.push(data.shippingMethod || '');     // 38. 配送方法
        row.push(data.shipFrom || '');           // 39. 発送元の地域

        _log('📊 フリマサイト全フィールド出力:', row.length, 'フィールド（A〜AM列）');
      } else {
        // 無効時: A〜F列のみ（基本6フィールドのみ）
        _log('❌ 基本フィールドのみ出力（A〜F列）');
        _log('📊 フリマサイト基本フィールドのみ:', row.length, 'フィールド（A〜F列）');
      }

      tsvData = row.map(field => field.toString().replace(/\t/g, ' ').replace(/\n/g, ' ')).join('\t');

    } else if (site === 'amazon') {
      // Amazon（7フィールド + 画像: 基本6 + ページURL1 + 画像）
      _log('📦 Amazon: クリップボードコピー');
      const row = [
        data.supplier || '',  // 1. プラットフォーム (A列)
        data.asin || '',      // 2. ASIN (B列)
        data.price || '',     // 3. 価格 (C列)
        data.title || '',     // 4. 商品名 (D列)
        data.details || '',   // 5. 説明 (E列)
        data.sellerId || ''   // 6. 販売者 (F列)
      ];

      // enableImageInClipboard設定で出力範囲を制御
      if (settings.enableImageInClipboard) {
        // 有効時: 基本6 + ページURL + 画像
        _log('✅ 全フィールド出力モード');

        // 7. ページURL (G列)
        row.push(window.location.href);

        // 8以降: 画像
        if (data.imageUrl) {
          const imageUrls = _splitImageUrls(data.imageUrl);
          const maxImages = _getMaxImageCount(imageUrls, settings.imageOutputCount);
          const imageFormulas = imageUrls.slice(0, maxImages).map(url => `=IMAGE("${url}")`);
          _log('🖼️ IMAGE()関数を追加（タブ区切り）:', imageFormulas.length + '枚');
          row.push(...imageFormulas);
        }
      } else {
        // 無効時: A〜F列のみ（基本6フィールドのみ）
        _log('❌ 基本フィールドのみ出力（A〜F列）');
      }

      _log('📊 Amazon出力フィールド数:', row.length);
      tsvData = row.map(field => field.toString().replace(/\t/g, ' ').replace(/\n/g, ' ')).join('\t');

    } else {
      // eBay, 楽天, Yahoo!ショッピング, ハードオフ（7フィールド + 画像: 基本6 + ページURL1 + 画像）
      _log('🛒 eBay/楽天/Yahoo!ショッピング/ハードオフ: クリップボードコピー');
      // ハードオフは送料込みの total を price として出力する
      const priceForClipboard = (site === 'hardoff' && Number.isFinite(Number(data.total)))
        ? Number(data.total)
        : data.price;
      const row = [
        data.platform,        // 1. プラットフォーム (A列)
        data.url,             // 2. URL (B列)
        priceForClipboard,    // 3. 価格 (C列)
        data.name,            // 4. 商品名 (D列)
        data.description,     // 5. 説明 (E列)
        data.seller           // 6. 販売者 (F列)
      ];

      // enableImageInClipboard設定で出力範囲を制御
      if (settings.enableImageInClipboard) {
        // 有効時: 基本6 + ページURL + 画像
        _log('✅ 全フィールド出力モード');

        // 7. ページURL (G列)
        row.push(window.location.href);

        // 8以降: 画像
        if (data.imageUrl) {
          const imageUrls = _splitImageUrls(data.imageUrl);
          const maxImages = _getMaxImageCount(imageUrls, settings.imageOutputCount);
          const imageFormulas = imageUrls.slice(0, maxImages).map(url => `=IMAGE("${url}")`);
          _log('🖼️ IMAGE()関数を追加（タブ区切り）:', imageFormulas.length + '枚');
          row.push(...imageFormulas);
        }
      } else {
        // 無効時: A〜F列のみ（基本6フィールドのみ）
        _log('❌ 基本フィールドのみ出力（A〜F列）');
      }

      _log('📊 eBay/楽天出力フィールド数:', row.length);
      tsvData = row.map(field => field.toString().replace(/\t/g, ' ').replace(/\n/g, ' ')).join('\t');
    }

    _log('📝 最終的なTSVデータ:', tsvData);
    await navigator.clipboard.writeText(tsvData);

    const displayName = site === 'amazon' ? data.title : data.name;
    // ハードオフは送料込みの total を価格として通知に表示する
    const hardoffShownPrice = (site === 'hardoff' && Number.isFinite(Number(data.total))) ? Number(data.total) : data.price;
    let displayPrice;
    if (site === 'hardoff') {
      displayPrice = `${(Number(hardoffShownPrice) || 0).toLocaleString()}円`;
    } else if (site === 'rakuten') {
      displayPrice = `${data.price}円`;
    } else if (site === 'amazon') {
      displayPrice = data.price;
    } else {
      displayPrice = `$${data.price}`;
    }
    const extraInfo = site === 'amazon' ? `\nASIN: ${data.asin}` : '';

    showNotification(
      'コピー完了',
      `商品情報をクリップボードにコピーしました\n\n商品名: ${displayName.substring(0, 50)}${displayName.length > 50 ? '...' : ''}\n価格: ${displayPrice}${extraInfo}`,
      'success',
      colors
    );

    // 楽天のポップアップキーワードチェック
    if (site === 'rakuten') {
      checkRakutenPopupKeywords(data, settings, colors);
    }
  }

  // XSS対策: innerHTML に差し込む前に HTML 特殊文字をエスケープする。
  // showNotification は GAS 応答文字列（directSendResult の error/message）等、
  // 拡張の外から来た文字列も表示するため、シンク側で必ずエスケープする。
  // white-space: pre-wrap で表示しているのでテキストのままでも改行は保持される。
  function _escHtml(s) {
    if (s == null) return '';
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showNotification(title, message, type = 'info', colors) {
    const notification = document.createElement('div');
    notification.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      z-index: 10001;
      max-width: 350px;
      padding: 20px;
      background-color: ${type === 'error' ? '#ffebee' : type === 'success' ? '#e8f5e9' : '#e3f2fd'};
      color: ${type === 'error' ? '#c62828' : type === 'success' ? '#2e7d32' : '#1976d2'};
      border-left: 4px solid ${type === 'error' ? '#c62828' : type === 'success' ? '#2e7d32' : '#1976d2'};
      border-radius: 4px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      animation: slideIn 0.3s ease-out;
    `;

    notification.innerHTML = `
      <div style="font-weight: bold; font-size: 16px; margin-bottom: 8px;">${_escHtml(title)}</div>
      <div style="font-size: 14px; line-height: 1.5; white-space: pre-wrap;">${_escHtml(message)}</div>
    `;

    document.body.appendChild(notification);

    setTimeout(() => {
      notification.style.animation = 'slideOut 0.3s ease-in';
      setTimeout(() => notification.remove(), 300);
    }, 5000);
  }

  // スタイルシート
  const style = document.createElement('style');
  style.textContent = `
    @keyframes fadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    @keyframes slideUp {
      from {
        transform: translateY(50px);
        opacity: 0;
      }
      to {
        transform: translateY(0);
        opacity: 1;
      }
    }
    @keyframes slideIn {
      from {
        transform: translateX(400px);
        opacity: 0;
      }
      to {
        transform: translateX(0);
        opacity: 1;
      }
    }
    @keyframes slideOut {
      from {
        transform: translateX(0);
        opacity: 1;
      }
      to {
        transform: translateX(400px);
        opacity: 0;
      }
    }
    #modal-cancel:hover {
      background-color: #e0e0e0;
    }
    #modal-copy:hover {
      background-color: ${colors.hover};
    }
  `;
  document.head.appendChild(style);

  // 楽天用アラートチェック
  function checkRakutenAlerts(data, settings) {
    const alerts = [];

    const alertKw = Array.isArray(settings.alertKeywords) ? settings.alertKeywords : (typeof settings.alertKeywords === 'string' ? settings.alertKeywords : '');
    const alertKwStr = Array.isArray(alertKw) ? alertKw.join('\n') : alertKw;
    if (alertKwStr && alertKwStr.trim() !== '') {
      const keywords = alertKwStr.split('\n').filter(k => k.trim() !== '');
      const fullText = (data.name + ' ' + data.description).toLowerCase();

      for (const keyword of keywords) {
        if (fullText.includes(keyword.trim().toLowerCase())) {
          alerts.push(`🚨 除外キーワード検出: "${keyword.trim()}"`);
        }
      }
    }

    return alerts;
  }

  // 楽天用ポップアップキーワードチェック
  function checkRakutenPopupKeywords(data, settings, colors) {
    const popupKw = Array.isArray(settings.popupKeywords) ? settings.popupKeywords : (typeof settings.popupKeywords === 'string' ? settings.popupKeywords : '');
    const popupKwStr = Array.isArray(popupKw) ? popupKw.join('\n') : popupKw;
    if (popupKwStr && popupKwStr.trim() !== '') {
      const keywords = popupKwStr.split('\n').filter(k => k.trim() !== '');
      const fullText = (data.name + ' ' + data.description).toLowerCase();
      const matchedKeywords = [];

      for (const keyword of keywords) {
        if (fullText.includes(keyword.trim().toLowerCase())) {
          matchedKeywords.push(keyword.trim());
        }
      }

      if (matchedKeywords.length > 0) {
        showNotification(
          '注目キーワード検出',
          `✨ 以下のキーワードが見つかりました:\n${matchedKeywords.join(', ')}`,
          'success',
          colors
        );
      }
    }
  }

  // テキストにキーワードハイライトを適用する関数
  function highlightKeywords(text, excludeKeywords, alertKeywords) {
    if (!text) return '';

    let highlightedText = text;

    // 除外キーワード（赤ハイライト）
    if (excludeKeywords && Array.isArray(excludeKeywords)) {
      excludeKeywords.forEach(keyword => {
        if (keyword.trim()) {
          const regex = new RegExp(`(${keyword.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
          highlightedText = highlightedText.replace(regex, '<mark style="background-color: #ff5252; color: white; padding: 2px 4px; border-radius: 3px; font-weight: bold;">$1</mark>');
        }
      });
    }

    // 注目キーワード（黄色ハイライト）
    if (alertKeywords && Array.isArray(alertKeywords)) {
      alertKeywords.forEach(keyword => {
        if (keyword.trim()) {
          const regex = new RegExp(`(${keyword.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
          highlightedText = highlightedText.replace(regex, '<mark style="background-color: #ffeb3b; color: #000; padding: 2px 4px; border-radius: 3px; font-weight: bold;">$1</mark>');
        }
      });
    }

    return highlightedText;
  }

  // キーワード検出とカウント
  function detectKeywords(text, excludeKeywords, alertKeywords) {
    const result = {
      excludeMatches: [],
      alertMatches: [],
      hasExclude: false,
      hasAlert: false
    };

    if (!text) return result;

    const lowerText = text.toLowerCase();

    // 除外キーワード検出
    if (excludeKeywords && Array.isArray(excludeKeywords)) {
      excludeKeywords.forEach(keyword => {
        if (keyword.trim() && lowerText.includes(keyword.trim().toLowerCase())) {
          result.excludeMatches.push(keyword.trim());
        }
      });
      result.hasExclude = result.excludeMatches.length > 0;
    }

    // 注目キーワード検出
    if (alertKeywords && Array.isArray(alertKeywords)) {
      alertKeywords.forEach(keyword => {
        if (keyword.trim() && lowerText.includes(keyword.trim().toLowerCase())) {
          result.alertMatches.push(keyword.trim());
        }
      });
      result.hasAlert = result.alertMatches.length > 0;
    }

    return result;
  }

  // ヘルパー関数
  function getTextBySelectors(selectors) {
    for (const selector of selectors) {
      try {
        const element = document.querySelector(selector);
        if (element && element.innerText && element.innerText.trim() !== '') {
          return element.innerText.trim();
        }
      } catch (e) {
        continue;
      }
    }
    return '';
  }

  function extractNumber(text) {
    if (!text) return 0;
    text = String(text);

    // 価格らしいパターンを優先的に抽出
    if (text.includes('$') || text.includes('US') || text.includes('USD')) {
      const cleaned = text.replace(/[$,¥円税込US USD\s]/g, '').replace(/（[^）]*）/g, '');
      const match = cleaned.match(/\d+\.?\d*/);
      if (match) {
        return parseFloat(match[0]);
      }
    }

    if (text.includes('円') || text.includes('¥')) {
      const cleaned = text.replace(/[,円税込￥\s]/g, '').replace(/（[^）]*）/g, '');
      const match = cleaned.match(/\d+/);
      if (match) {
        return parseInt(match[0], 10);
      }
    }

    const commaMatch = text.match(/(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?)/);
    if (commaMatch) {
      return parseFloat(commaMatch[1].replace(/,/g, ''));
    }

    const decimalMatch = text.match(/\d+\.\d{1,2}/);
    if (decimalMatch) {
      return parseFloat(decimalMatch[0]);
    }

    const intMatch = text.match(/\d+/);
    if (intMatch) {
      const num = parseInt(intMatch[0], 10);
      if (num >= 0.01 && num <= 10000000) {
        return num;
      }
    }

    return 0;
  }

  // ======================================
  // eBay専用の抽出関数
  // ======================================
  function extractEbayProductInfo() {
    try {
      const hostname = window.location.hostname;
      let platform = 'ebay';
      const url = window.location.href;

      // 商品名抽出
      const nameSelectors = [
        'h1.x-item-title__mainTitle',
        'h1[itemprop="name"]',
        '.it-ttl',
        'h1.product-title',
        'h1'
      ];
      let name = getTextBySelectors(nameSelectors);

      if (!name || name.trim() === '') {
        const title = document.title;
        name = title.split('|')[0].split('-')[0].split(':')[0].trim();
      }

      name = name.replace(/【[^】]*】/g, '').replace(/[\[\]]/g, '').trim();

      // 価格抽出
      let price = 0;
      let priceText = '';

      _log('=== 価格抽出開始 ===');

      const prioritySelectors = [
        'meta[itemprop="price"]',
        '.x-price-primary .ux-textspans--BOLD',
        '.x-price-primary span[class*="ux-textspans"]',
        'div[class*="x-price-primary"] span.ux-textspans',
        '.x-price-primary .ux-textspans',
        '.x-price-section .x-price-primary',
        '[data-testid="x-price-primary"] span',
        '[data-testid="x-price-primary"]',
        'span[itemprop="price"]',
        '[itemprop="price"]',
        '.x-price-primary',
        '.x-price-approx__price .ux-textspans',
        '.x-price-approx__price',
        '.notranslate'
      ];

      for (const selector of prioritySelectors) {
        const elements = document.querySelectorAll(selector);

        if (elements.length > 0) {
          _log(`セレクタ "${selector}" で ${elements.length} 個の要素を発見`);

          for (const element of elements) {
            if (element.tagName === 'META') {
              priceText = element.getAttribute('content');
            } else {
              priceText = element.innerText?.trim();
            }

            if (priceText) {
              _log(`  -> テキスト: "${priceText}"`);
              const num = extractNumber(priceText);

              if (num >= 0.01 && num <= 10000000) {
                price = num;
                _log(`✅ 有効な価格を検出: $${price} (セレクタ: ${selector})`);
                break;
              } else if (num > 0) {
                _log(`  -> 価格として無効: ${num} (範囲: 0.01〜10,000,000)`);
              }
            }
          }

          if (price > 0) break;
        }
      }

      if (price === 0) {
        _log('⚠️ 優先セレクタで価格が見つかりませんでした');
        _log('HTMLから"US $"を含む全要素を検索します...');

        const allElements = document.querySelectorAll('*');
        for (const el of allElements) {
          const text = el.innerText?.trim();
          if (text && (text.startsWith('US $') || text.startsWith('$')) && text.length < 50) {
            _log(`  候補: "${text}" (タグ: ${el.tagName}, クラス: ${el.className})`);
            const num = extractNumber(text);
            if (num >= 0.01 && num <= 10000000) {
              price = num;
              priceText = text;
              _log(`✅ フォールバックで価格を検出: $${price}`);
              break;
            }
          }
        }
      }

      if (price === 0) {
        _log('価格が見つからないため、フォールバック検索を開始...');

        const allPriceElements = document.querySelectorAll(
          'span[class*="price"], div[class*="price"], span[class*="Price"], div[class*="Price"], span.ux-textspans'
        );

        _log('価格候補要素の数:', allPriceElements.length);

        let candidates = [];

        allPriceElements.forEach(el => {
          const text = el.innerText?.trim();
          if (!text) return;

          const num = extractNumber(text);
          if (num === 0) return;

          if (num < 0.01 || num > 10000000) return;

          const fontSize = parseFloat(window.getComputedStyle(el).fontSize);
          const classList = el.className.toLowerCase();
          const parentClass = el.parentElement?.className.toLowerCase() || '';

          let priority = 0;

          if (classList.includes('price') || parentClass.includes('price')) priority += 10;
          if (classList.includes('x-price') || parentClass.includes('x-price')) priority += 20;
          if (fontSize >= 20) priority += fontSize / 10;
          if (text.includes('$') || text.includes('US') || text.includes('USD')) priority += 5;
          if (classList.includes('textspans') || classList.includes('ux-textspans')) priority += 8;

          const hasMainPriceParent = el.closest('.x-price-primary, .x-price-section, [data-testid="x-price-primary"]');
          if (hasMainPriceParent) priority += 25;

          candidates.push({
            element: el,
            num: num,
            priority: priority,
            fontSize: fontSize,
            text: text,
            selector: `${el.tagName}.${el.className.split(' ')[0]}`
          });
        });

        _log('有効な価格候補の数:', candidates.length);

        if (candidates.length > 0) {
          _log('価格候補トップ5:');
          candidates.sort((a, b) => b.priority - a.priority);
          candidates.slice(0, 5).forEach((c, i) => {
            _log(`  ${i + 1}. $${c.num} (優先度: ${c.priority.toFixed(1)}, フォント: ${c.fontSize}px, テキスト: "${c.text.substring(0, 30)}")`);
          });

          const bestCandidate = candidates[0];
          price = bestCandidate.num;
          priceText = bestCandidate.text;

          _log('✅ 選択された価格:', {
            text: bestCandidate.text,
            num: bestCandidate.num,
            priority: bestCandidate.priority,
            fontSize: bestCandidate.fontSize,
            selector: bestCandidate.selector
          });
        } else {
          _log('❌ 有効な価格候補が見つかりませんでした');
        }
      }

      _log('送料は計算に含めません（商品価格のみ）');

      // 商品詳細抽出
      const descriptionSelectors = [
        '[itemprop="description"]',
        '.x-item-description',
        '#desc_div',
        '.ux-layout-section__item--description'
      ];

      let description = '';
      let longestDesc = '';
      descriptionSelectors.forEach(selector => {
        const el = document.querySelector(selector);
        if (el) {
          const text = el.innerText?.trim() || '';
          if (text.length > longestDesc.length && text.length < 5000) {
            longestDesc = text;
          }
        }
      });

      description = longestDesc;

      // Seller Notes取得
      let sellerNotes = '';

      const allLabels = document.querySelectorAll('.ux-labels-values__labels, dt');
      allLabels.forEach(label => {
        const labelText = label.innerText?.trim().toLowerCase();
        if (labelText && labelText.includes('seller note')) {
          const valueElem = label.nextElementSibling;
          if (valueElem) {
            let fullText = '';

            const walker = document.createTreeWalker(
              valueElem,
              NodeFilter.SHOW_TEXT,
              null,
              false
            );

            let node;
            while (node = walker.nextNode()) {
              const text = node.textContent.trim();
              if (text && text !== 'Read more' && text !== '...') {
                fullText += text + ' ';
              }
            }

            if (fullText.trim()) {
              sellerNotes = fullText.trim();
            } else {
              sellerNotes = valueElem.innerText.trim();
            }
          }
        }
      });

      // Item specifics取得
      let itemSpecifics = '';

      _log('=== Item specifics 抽出開始 ===');

      const excludeLabels = [
        'shipping',
        'delivery',
        'returns',
        'payments',
        'seller notes',
        'located in',
        'estimated between',
        'see details'
      ];

      _log('Item specificsセクションを検索中...');
      const possibleSelectors = [
        'div[class*="ux-layout-section--itemDetails"]',
        'div.ux-layout-section__item[data-testid="ux-layout-section-evo__item--itemDetails"]',
        '.ux-layout-section--itemDetails',
        'div[class*="itemDetails"]',
        'section[class*="itemDetails"]'
      ];

      let specificsSections = [];
      for (const selector of possibleSelectors) {
        const elem = document.querySelector(selector);
        if (elem) {
          _log(`✓ セレクタ "${selector}" でセクションを発見`);
          specificsSections.push(elem);
          break;
        } else {
          _log(`✗ セレクタ "${selector}" では見つからず`);
        }
      }

      if (specificsSections.length === 0) {
        _log('フォールバック: "Item specifics"テキストで検索...');
        const allSections = document.querySelectorAll('div, section');
        for (const section of allSections) {
          const heading = section.querySelector('h3, h2');
          if (heading && heading.innerText.includes('Item specifics')) {
            _log('✓ "Item specifics"見出しでセクションを発見');
            specificsSections.push(section);
            break;
          }
        }
      }

      _log('Item specificsセクション候補数:', specificsSections.length);

      for (const specificsSection of specificsSections) {
        const specRows = specificsSection.querySelectorAll('.ux-labels-values');
        _log('見つかった .ux-labels-values の数:', specRows.length);

        specRows.forEach(row => {
          const label = row.querySelector('.ux-labels-values__labels, dt');
          const value = row.querySelector('.ux-labels-values__values, dd');
          if (label && value) {
            const labelText = label.innerText?.trim();
            const valueText = value.innerText?.trim();

            const labelLower = labelText.toLowerCase();
            const shouldExclude = excludeLabels.some(exclude => labelLower.includes(exclude));

            if (labelText && valueText && !shouldExclude) {
              if (valueText.length < 200) {
                itemSpecifics += `${labelText}: ${valueText} | `;
                _log(`  ✓ ${labelText}: ${valueText}`);
              } else {
                _log(`  ✗ スキップ（長すぎる）: ${labelText}`);
              }
            } else if (shouldExclude) {
              _log(`  ✗ スキップ（除外リスト）: ${labelText}`);
            }
          }
        });

        const dlElements = specificsSection.querySelectorAll('dl');
        dlElements.forEach(dl => {
          const dts = dl.querySelectorAll('dt');
          const dds = dl.querySelectorAll('dd');
          for (let i = 0; i < Math.min(dts.length, dds.length); i++) {
            const labelText = dts[i].innerText?.trim();
            const valueText = dds[i].innerText?.trim();

            const labelLower = labelText.toLowerCase();
            const shouldExclude = excludeLabels.some(exclude => labelLower.includes(exclude));

            if (labelText && valueText && !shouldExclude && valueText.length < 200) {
              itemSpecifics += `${labelText}: ${valueText} | `;
              _log(`  ✓ ${labelText}: ${valueText}`);
            }
          }
        });
      }

      _log('Item specifics 抽出結果（文字数）:', itemSpecifics.length);
      if (itemSpecifics) {
        _log('Item specifics プレビュー:', itemSpecifics.substring(0, 200) + '...');
      }

      // 商品の状態を取得
      const conditionSelectors = [
        '.x-item-condition-text',
        '.x-item-condition-value',
        '[itemprop="itemCondition"]'
      ];
      const condition = getTextBySelectors(conditionSelectors);

      // すべての詳細情報を結合
      let allDetails = [
        condition ? `Condition: ${condition}` : '',
        sellerNotes ? `Seller Notes: ${sellerNotes}` : '',
        itemSpecifics ? `Item Specifics: ${itemSpecifics}` : '',
        description ? `Description: ${description}` : ''
      ]
        .filter(text => text && text.trim() !== '')
        .join(' | ');

      allDetails = allDetails
        .replace(/【[^】]*】/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (allDetails.length > 2000) {
        allDetails = allDetails.substring(0, 2000) + '...';
      }

      // 出品者情報抽出
      const sellerSelectors = [
        '.x-sellercard-atf__info__about-seller',
        '.mbg-nw',
        '[data-testid="ux-seller-section__item--seller"] a'
      ];
      let seller = getTextBySelectors(sellerSelectors);

      // 商品画像URL抽出（複数対応）
      let imageUrls = [];

      // eBayの画像ギャラリーから全ての画像を取得（複数のセレクタを試行）
      const carouselSelectors = [
        'img[class*="ux-image-carousel-item"]',
        'button[class*="ux-image-carousel-item"] img',
        '.ux-image-carousel img',
        '.ux-image-filmstrip img',
        'div[class*="ux-image-carousel"] img',
        'ul[class*="ux-image-carousel"] img'
      ];

      for (const selector of carouselSelectors) {
        const carouselImages = document.querySelectorAll(selector);
        _log(`🔍 eBayセレクタ "${selector}" で ${carouselImages.length}枚発見`);

        carouselImages.forEach(img => {
          let url = img.src || img.getAttribute('data-src') || img.getAttribute('data-zoom-src');
          if (url && url.startsWith('http')) {
            // サムネイルを高解像度に変換
            if (url.includes('s-l')) {
              url = url.replace(/s-l\d+/g, 's-l1600');
            }
            if (!imageUrls.includes(url)) {
              _log(`🖼️ eBay画像: ${url}`);
              imageUrls.push(url);
            }
          }
        });

        // 画像が見つかったらループを抜ける
        if (imageUrls.length > 0) break;
      }

      // メイン画像セレクタもチェック
      if (imageUrls.length === 0) {
        const mainSelectors = [
          'img[id*="icImg"]',
          '.vi-image-gallery img',
          'img[itemprop="image"]',
          'img.vi_main_img_pic',
          '#icImg',
          'img[class*="vi-image"]'
        ];

        for (const selector of mainSelectors) {
          const imgElement = document.querySelector(selector);
          if (imgElement) {
            let url = imgElement.src || imgElement.getAttribute('data-src') || imgElement.getAttribute('data-zoom-src');
            if (url && url.startsWith('http')) {
              if (url.includes('s-l')) {
                url = url.replace(/s-l\d+/g, 's-l1600');
              }
              _log(`🖼️ eBayメイン画像: ${url}`);
              imageUrls.push(url);
              break;
            }
          }
        }
      }

      // og:imageもフォールバック
      if (imageUrls.length === 0) {
        const ogImage = document.querySelector('meta[property="og:image"]');
        if (ogImage) {
          const url = ogImage.getAttribute('content');
          if (url) {
            _log(`🖼️ eBay OG画像: ${url}`);
            imageUrls.push(url);
          }
        }
      }

      const imageUrl = imageUrls.join(',');
      _log(`✅ eBay画像URL確定（${imageUrls.length}枚）:`, imageUrl);

      if (!imageUrl) {
        _log('⚠️ eBay画像URLが見つかりませんでした');
      }

      _log('=== eBayスクレイパー デバッグ情報 ===');
      _log('プラットフォーム:', platform);
      _log('商品名:', name);
      _log('価格テキスト:', priceText);
      _log('価格（数値）:', price);
      _log('Seller Notes:', sellerNotes ? sellerNotes.substring(0, 100) + '...' : 'なし');
      _log('Item Specifics（長さ）:', itemSpecifics.length);
      _log('商品詳細（長さ）:', allDetails.length);
      _log('出品者:', seller);
      _log('画像URL:', imageUrl);

      if (!name || name.trim() === '') {
        name = document.title.split('|')[0].split(':')[0].split('【')[0].trim();
        if (!name) {
          return { error: '商品名が取得できませんでした。' };
        }
      }

      if (!price || price === 0) {
        return {
          error: '価格が取得できませんでした。\n\n取得できたデータ:\n商品名: ' + name
        };
      }

      _log('✅ 抽出成功');
      return {
        platform: platform,
        url: url,
        price: price,
        name: name,
        description: allDetails || '商品詳細なし',
        seller: seller || '出品者情報なし',
        imageUrl: imageUrl || ''
      };

    } catch (error) {
      console.error('抽出エラー:', error);
      return { error: 'データの抽出に失敗しました: ' + error.message };
    }
  }

  // ======================================
  // 楽天専用の抽出関数
  // ======================================
  function extractRakutenProductInfo(settings) {
    try {
      const hostname = window.location.hostname;
      let platform = 'rakuten';
      if (hostname.includes('books.rakuten.co.jp')) {
        platform = 'rakuten_books';
      } else if (hostname.includes('biccamera.rakuten.co.jp')) {
        platform = 'rakuten_bic';
      }

      const url = window.location.href;

      // 商品名抽出（優先順位付きの多段階フォールバック）
      let name = '';

      // 方法1: 標準的なセレクタ
      const nameSelectors = [
        'h1[itemprop="name"]',
        'h1[class*="item"]',
        'h1[class*="title"]',
        'h1[class*="name"]',
        'h1[class*="product"]',
        'h1.item_name',
        'h1.prod_title',
        'h2.item_name',
        'div.item_name h1',
        '.product_name h1',
        '.itemName'
      ];
      name = getTextBySelectors(nameSelectors);

      // 方法2: より広範囲なh1タグ検索
      if (!name || name.trim() === '' || name.length < 5) {
        const allH1 = document.querySelectorAll('h1');
        for (const h1 of allH1) {
          const text = h1.innerText?.trim() || '';
          // 商品名として妥当な長さ（10〜200文字）
          if (text.length >= 10 && text.length <= 200) {
            // ナビゲーション要素を除外
            if (!text.match(/^(楽天|Rakuten|カテゴリ|ホーム|マイページ|カート|検索|ログイン)/i)) {
              name = text;
              _log('✅ 方法2でh1から商品名を取得:', name.substring(0, 50));
              break;
            }
          }
        }
      }

      // 方法3: meta og:titleから取得
      if (!name || name.trim() === '' || name.length < 5) {
        const ogTitle = document.querySelector('meta[property="og:title"]');
        if (ogTitle) {
          const content = ogTitle.getAttribute('content');
          if (content && content.length >= 10 && content.length <= 200) {
            name = content;
            _log('✅ 方法3でog:titleから商品名を取得:', name.substring(0, 50));
          }
        }
      }

      // 方法4: document.titleから抽出
      if (!name || name.trim() === '' || name.length < 5) {
        const title = document.title;
        // 「商品名 | ショップ名 | 楽天」のような形式を想定
        const parts = title.split(/[|｜:：]/);
        if (parts.length > 0) {
          const candidate = parts[0].trim();
          if (candidate.length >= 10 && candidate.length <= 200) {
            name = candidate;
            _log('✅ 方法4でdocument.titleから商品名を取得:', name.substring(0, 50));
          }
        }
      }

      // 方法5: 最終フォールバック - より柔軟なh2, h3検索
      if (!name || name.trim() === '' || name.length < 5) {
        const headings = document.querySelectorAll('h2, h3');
        for (const heading of headings) {
          const text = heading.innerText?.trim() || '';
          if (text.length >= 15 && text.length <= 200) {
            // 商品詳細エリアに含まれるheadingを優先
            const parent = heading.closest('[class*="item"], [class*="product"], [id*="item"], [id*="product"]');
            if (parent) {
              name = text;
              _log('✅ 方法5でh2/h3から商品名を取得:', name.substring(0, 50));
              break;
            }
          }
        }
      }

      // クリーンアップ
      name = name.replace(/【[^】]*】/g, '').replace(/\[[^\]]*\]/g, '').trim();

      // 最終チェック
      if (!name || name.length < 5) {
        console.error('❌ 楽天の商品名を取得できませんでした');
        name = '商品名を取得できませんでした';
      }

      // 価格抽出
      let price = 0;
      let priceText = '';

      const prioritySelectors = [
        'span[itemprop="price"]',
        'span.price2',
        '.item_price',
        'meta[itemprop="price"]',
        '[data-price]'
      ];

      for (const selector of prioritySelectors) {
        const element = document.querySelector(selector);
        if (element) {
          if (element.tagName === 'META') {
            priceText = element.getAttribute('content');
          } else if (element.hasAttribute('data-price')) {
            priceText = element.getAttribute('data-price');
          } else {
            priceText = element.innerText?.trim();
          }

          if (priceText) {
            const num = extractNumber(priceText);
            if (num >= 100 && num <= 10000000) {
              price = num;
              break;
            }
          }
        }
      }

      if (price === 0) {
        const allPriceElements = document.querySelectorAll(
          'span[class*="price"], div[class*="price"], p[class*="price"], [class*="Price"]'
        );

        let candidates = [];

        allPriceElements.forEach(el => {
          const text = el.innerText?.trim();
          if (!text) return;

          const num = extractNumber(text);
          if (num === 0) return;

          if (num < 100 || num > 10000000) return;

          const fontSize = parseFloat(window.getComputedStyle(el).fontSize);
          const classList = el.className.toLowerCase();

          let priority = 0;

          if (classList.includes('price')) priority += 10;
          if (fontSize >= 20) priority += fontSize / 10;
          if (text.includes('円') || text.includes('¥')) priority += 5;

          candidates.push({
            element: el,
            num: num,
            priority: priority,
            fontSize: fontSize,
            text: text
          });
        });

        if (candidates.length > 0) {
          candidates.sort((a, b) => b.priority - a.priority);

          const bestCandidate = candidates[0];
          price = bestCandidate.num;
          priceText = bestCandidate.text;
        }
      }

      // 送料抽出と計算
      const pageText = document.body.innerText;
      let shipping = 0;

      if (pageText.includes('送料無料') || pageText.includes('送料込み') || pageText.includes('送料込')) {
        shipping = 0;
      } else if (pageText.includes('送料別') || pageText.includes('別途送料')) {
        const shippingSelectors = [
          'span.shipping_cost',
          '.postage',
          '.delivery_price',
          '[class*="shipping"]',
          '[class*="postage"]',
          '.shippingCost'
        ];
        const shippingText = getTextBySelectors(shippingSelectors);
        if (shippingText) {
          shipping = extractNumber(shippingText);
        }
      }

      price = price + shipping;

      // 商品詳細抽出（より厳密なフィルタリング）
      // 楽天の各ショップで使われる様々なセレクタに対応
      const descriptionSelectors = [
        '[itemprop="description"]',
        '.item_desc',
        '.product_description',
        '.item_caption',
        'div[class*="description"]',
        'div[class*="spec"]',
        'div[id*="description"]',
        // 楽天ショップ特有のセレクタを追加
        '.rakutenLimitedId_ImageMain1-3 + div', // メイン画像の隣の説明
        'div.item-explain',
        'div.itemExplain',
        'div#item-explain',
        'div#itemExplain',
        '.item_info',
        '.itemInfo',
        '#item_info',
        '#itemInfo',
        '.goods_detail',
        '.goodsDetail',
        '.product_detail',
        '.productDetail',
        'div[class*="itemDesc"]',
        'div[class*="item-desc"]',
        'div[class*="goodsDesc"]',
        'div[class*="goods-desc"]',
        // テーブル形式の商品情報
        '.item_spec_table',
        '.spec_table',
        '#spec_table',
        // 商品説明エリア
        '.item_text',
        '.itemText',
        '#item_text',
        '#itemText',
        '.desc_area',
        '.descArea',
        // 商品特徴
        '.item_feature',
        '.itemFeature',
        '#item_feature',
        // 楽天GOLDページ用
        'div[class*="explain"]',
        'div[id*="explain"]',
        'div[class*="detail"]',
        'div[id*="detail"]'
      ];

      // 除外すべき要素（ノイズ）
      const excludeSelectors = [
        '.review', '.reviews', '[class*="review"]',
        '.recommend', '[class*="recommend"]',
        '.ranking', '[class*="ranking"]',
        '.navigation', 'nav', '[class*="nav"]',
        '.breadcrumb', '[class*="breadcrumb"]',
        '.sidebar', '[class*="sidebar"]',
        '.footer', 'footer',
        '.header', 'header',
        '.related', '[class*="related"]',
        '.banner', '[class*="banner"]',
        'script', 'style', 'noscript'
      ];

      let description = '';
      let longestDesc = '';

      descriptionSelectors.forEach(selector => {
        const el = document.querySelector(selector);
        if (el) {
          // 除外要素のクローンを作成して削除
          const clone = el.cloneNode(true);
          excludeSelectors.forEach(excludeSelector => {
            clone.querySelectorAll(excludeSelector).forEach(node => node.remove());
          });

          let text = clone.innerText?.trim() || '';

          // 不要な行を削除
          text = text.split('\n')
            .filter(line => {
              const trimmed = line.trim();
              // 短すぎる行や特定のキーワードを含む行を除外
              if (trimmed.length < 5) return false;
              if (/^(レビュー|口コミ|評価|ランキング|おすすめ|関連商品|カテゴリ|検索|タグ)/i.test(trimmed)) return false;
              if (/^(HOME|TOP|トップ|ホーム|買い物かご|カート|お気に入り)/i.test(trimmed)) return false;
              return true;
            })
            .join(' | ');
          // §18 (v1.4.9) 全プラットフォーム段落統一
          text = text
            .replace(/\r\n/g, ' ').replace(/\r/g, ' ').replace(/\n/g, ' ')
            .replace(/\u2028/g, ' ').replace(/\u2029/g, ' ')
            .replace(/\t/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

          // 適切な長さの説明文を選択（50〜2000文字に緩和）
          if (text.length >= 50 && text.length < 2000 && text.length > longestDesc.length) {
            longestDesc = text;
          }
        }
      });

      description = longestDesc;

      // フォールバック：説明文が取得できなかった場合
      if (!description || description.length < 50) {
        console.warn('⚠️ 標準セレクタで説明文が取得できませんでした。フォールバック実行中...');

        // より広範囲に探索（楽天ショップ特有のパターンを追加）
        const fallbackSelectors = [
          'div.item_explain',
          'div.item-explain',
          'div#item_explain',
          'div#itemExplain',
          '.item_information',
          '.product-details',
          '.product_details',
          'div[id*="item"]',
          'div[id*="product"]',
          'div[class*="detail"]',
          'div[class*="info"]',
          // 楽天ショップ独自のレイアウト用追加セレクタ
          '.goods_info',
          '.goodsInfo',
          '#goods_info',
          '#goodsInfo',
          '.main_content',
          '.mainContent',
          '#main_content',
          '#mainContent',
          '.contents_main',
          '.contentsMain',
          // 商品説明が画像とテキストで構成されている場合
          'div[class*="catch"]',
          'div[class*="point"]',
          'div[class*="feature"]',
          // iframeを使わないショップの商品説明エリア
          'td[class*="item"]',
          'td[class*="desc"]',
          'td[class*="explain"]',
          // center/tableベースの古いレイアウト
          'table[class*="item"] td',
          'table[id*="item"] td',
          // 楽天GOLDページ用
          '#rakutenLimitedId_ImageMain1-3',
          '.rakutenLimitedId_ImageMain1-3'
        ];

        fallbackSelectors.forEach(selector => {
          if (description.length >= 50) return; // 既に取得できた場合はスキップ
          const el = document.querySelector(selector);
          if (el) {
            const clone = el.cloneNode(true);
            excludeSelectors.forEach(excludeSelector => {
              clone.querySelectorAll(excludeSelector).forEach(node => node.remove());
            });
            const text = clone.innerText?.trim() || '';
            if (text.length >= 50 && text.length < 2000) {
              description = text;
              _log('✅ フォールバックで説明文を取得:', selector);
            }
          }
        });
      }

      // 最終フォールバック：テーブル情報から詳細を取得
      if (!description || description.length < 30) {
        console.warn('⚠️ フォールバックでも説明文が不十分です。テーブル情報を優先的に使用します');

        // 「商品詳細」セクションを探す
        const detailSections = document.querySelectorAll('section, div, article');
        for (const section of detailSections) {
          const heading = section.querySelector('h2, h3, h4, h5');
          if (heading && heading.innerText?.match(/商品詳細|商品情報|仕様|スペック|詳細/)) {
            const clone = section.cloneNode(true);
            excludeSelectors.forEach(excludeSelector => {
              clone.querySelectorAll(excludeSelector).forEach(node => node.remove());
            });
            const text = clone.innerText?.trim() || '';
            if (text.length >= 30) {
              description = text;
              _log('✅ 最終フォールバックで商品詳細セクションから取得');
              break;
            }
          }
        }
      }

      // テーブルから仕様情報も取得（重複除去）
      // より広範囲にテーブルを検索（商品情報らしいキーを含むテーブルを優先）
      const productInfoKeys = /品番|型番|駆動|ムーブメント|素材|ケース|ベルト|風防|文字盤|サイズ|重[さ量]|防水|仕様|付属|保証|ブランド|メーカー|原産国|製造国/;

      // まず全てのテーブルを取得
      const allTables = document.querySelectorAll('table');
      let specText = '';
      const specSet = new Set(); // 重複を防ぐ

      // 商品情報らしいテーブルを優先的に処理
      const sortedTables = Array.from(allTables).sort((a, b) => {
        const aText = a.innerText || '';
        const bText = b.innerText || '';
        const aMatch = (aText.match(productInfoKeys) || []).length;
        const bMatch = (bText.match(productInfoKeys) || []).length;
        return bMatch - aMatch; // マッチ数が多い順
      });

      sortedTables.forEach(table => {
        const tableText = table.innerText || '';
        // 商品情報らしいキーワードを含まないテーブルはスキップ
        if (!productInfoKeys.test(tableText)) return;
        // 関連商品・おすすめ商品のテーブルはスキップ
        if (/閲覧した商品|おすすめ|関連商品|ランキング/.test(tableText)) return;

        const rows = table.querySelectorAll('tr');
        rows.forEach(row => {
          const th = row.querySelector('th');
          const td = row.querySelector('td');

          if (th && td) {
            const key = th.innerText?.trim() || '';
            const value = td.innerText?.trim() || '';

            // 有効なキー・バリューペアのみ追加
            if (key && value && key.length < 50 && value.length < 300) {
              // ノイズキーを除外
              if (/閲覧|おすすめ|ランキング|レビュー|評価/.test(key)) return;
              const pair = `${key}: ${value}`;
              // 重複チェック
              if (!specSet.has(pair)) {
                specSet.add(pair);
                specText += pair + ' | ';
              }
            }
          }
        });
      });

      _log('📋 テーブルから取得した仕様情報:', specText.substring(0, 200));

      // 説明文が短い場合のみ、specTextを追加（重複を避ける）
      if (description.length < 300 && specText) {
        specText = specText.slice(0, -3); // 最後の " | " を削除
      } else {
        specText = ''; // 説明文が十分長い場合はspecTextは不要
      }

      let allDetails = [description, specText]
        .filter(text => text && text.trim() !== '')
        .join(' | ');

      // クリーンアップ（より厳密）
      allDetails = allDetails
        .replace(/【[^】]*】/g, '') // 【】内を削除
        .replace(/\[[^\]]*\]/g, '') // []内を削除
        .replace(/\n{3,}/g, '\n\n') // 3行以上の改行を2行に
        .replace(/[\r\n\t]+/g, ' ') // 改行・タブをスペースに
        .replace(/\s+/g, ' ') // 連続スペースを1つに
        .replace(/検索[：:].*/g, '') // 検索キーワード削除
        .replace(/タグ[：:].*/g, '') // タグ削除
        .replace(/関連[キーワード|ワード|商品][：:].*/g, '') // 関連情報削除
        .replace(/[★☆]{3,}/g, '') // 星マーク削除
        .replace(/レビュー数[:：]\d+/g, '') // レビュー数削除
        .replace(/[▼▲►◄]+/g, '') // 矢印記号削除
        .replace(/クリック|タップ|こちら|詳細を見る/gi, '') // ナビゲーション文言削除
        // === 楽天専用ノイズ除去（パターンマッチで直接削除） ===
        // 配送関連
        .replace(/[こちらの]?の?商品は[、,]?代引き[でのは]*出荷[はを]?受け付けておりません[。]?/g, '')
        .replace(/沖縄[、,]?離島[はへ]?[別途]?送料[をが]?[頂ご][きざ]ます[。]?/g, '')
        .replace(/沖縄[、,]?離島[はへ]?[別途]?[追加]?送料[がを]?[かかり発生し]ます[。]?/g, '')
        .replace(/北海道[、,]?沖縄[、,]?離島[はへのへは]*[別途]?送料[^。]{0,30}[。]?/g, '')
        .replace(/送料[無料込別][。、,]?/g, '')
        .replace(/[ご]?注文[^。]{0,20}営業日[^。]{0,20}発送[^。]{0,30}[。]?/g, '')
        // 支払い関連
        .replace(/代[金引]引[換き][はでの]*[^。]{0,30}[。]?/gi, '')
        .replace(/お支払い[方法はについて][^。]{0,50}[。]?/g, '')
        .replace(/クレジットカード[^。]{0,30}[。]?/g, '')
        // ポイント関連
        .replace(/ポイント[0-9０-９]*倍[^。]{0,30}[。]?/g, '')
        .replace(/[楽天]?ポイント[がを]?[^。]{0,30}[還元付与][^。]{0,20}[。]?/g, '')
        // 返品・保証関連
        .replace(/返品[・,、]?交換[はについて][^。]{0,50}[。]?/g, '')
        .replace(/[ご]?注文後[のは]?[キャンセル返品][^。]{0,30}[。]?/g, '')
        // 注意書き（※で始まる）
        .replace(/※[^。]{0,100}[。]?/g, '')
        // ナビゲーション・UI関連
        .replace(/商品についてのお問い合わせ/g, '')
        .replace(/不適切な商品を報告/g, '')
        .replace(/この商品を[お気に入りに]?[登録追加][^。]{0,20}[。]?/g, '')
        // 価格関連の注意書き
        .replace(/店頭価格[：:\s]*[\d,]+円[^。]*[。]?/g, '')
        .replace(/販売価格は[^。]+[。]/g, '')
        .replace(/当サイトの価格は[^。]+[。]/g, '')
        // 関連キーワード（セクションごと削除）
        .replace(/関連キーワード\s*[A-Za-z0-9\s\-\.]+[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF\s]+(?:Present|Gift|Anniversary|Birthday)[\s\S]{0,50}/gi, '')
        .replace(/関連キーワード[^]*?(?=商品状態|$)/g, '') // 関連キーワード以降を削除（商品状態があればそこまで）
        // 撮影・画像・モニター関連の注意書き
        .replace(/色[、,]?素材感に注意して撮影[^。]+[。]?/g, '')
        .replace(/デジカメの特性[^。]+[。]?/g, '')
        .replace(/ご覧になられている機器[^。]+[。]?/g, '')
        .replace(/実際の[色商品][^。]*異なる[^。]+[。]?/g, '')
        .replace(/お客様のモニター[^。]+[。]?/g, '')
        .replace(/実物を[蛍光灯自然光]+[^。]+色味[^。]+[。]?/g, '')
        .replace(/ご理解の上[ご購入お買い求め][^。]+[。]?/g, '')
        // 類似商品・新着商品・再販商品（セクションごと削除）
        .replace(/類似商品は[＼\\]?[^]+$/g, '') // 類似商品以降を全て削除
        .replace(/新着商品は\d{4}\/\d{1,2}\/\d{1,2}[^]+$/g, '') // 新着商品以降を全て削除
        .replace(/再販商品は\d{4}\/\d{1,2}\/\d{1,2}[^]+$/g, '') // 再販商品以降を全て削除
        // ブラックフライデー・セール関連
        .replace(/[＼\\]ブラックフライデー[^／\\]*[／\\]/g, '')
        .replace(/point\d+倍/gi, '')
        // カラーコード・謎の文字列
        .replace(/#[a-fA-F0-9]{6}[,\s]*/g, '')
        .replace(/,\d+,[ア-ン]/g, '') // ",118,オ" のようなパターン
        // 連続スペースを再度整理
        .replace(/\s+/g, ' ')
        .trim();

      // 文字数制限（最大1500文字）
      if (allDetails.length > 1500) {
        allDetails = allDetails.substring(0, 1500) + '...';
      }

      // 最終チェック：内容が薄い場合でもspecTextがあれば許容
      if (allDetails.length < 30) {
        console.warn('⚠️ 楽天の詳細情報が不十分です');
        // specTextがあればそれを使用
        if (specText && specText.length >= 30) {
          allDetails = specText;
          _log('✅ specTextを詳細情報として使用');
        } else {
          allDetails = '詳細情報を取得できませんでした（このショップは情報が少ないページ構造です）';
        }
      }

      // 出品者情報抽出
      const sellerSelectors = [
        'a[href*="/shop/"]',
        'div[class*="shop"] a',
        'div[class*="store"] a',
        '.shop_name a',
        '.store_name',
        '[itemprop="seller"] [itemprop="name"]',
        '.seller_name',
        '.shopName a'
      ];
      let seller = getTextBySelectors(sellerSelectors);

      if (!seller || seller.trim() === '') {
        const shopMatch = url.match(/\/shop\/([^\/]+)\//);
        if (shopMatch) {
          seller = shopMatch[1];
        }
      }

      if (!seller || seller.trim() === '') {
        const itemMatch = url.match(/\/([^\/]+)\/[0-9]/);
        if (itemMatch) {
          seller = itemMatch[1];
        }
      }

      // 商品画像URL抽出（複数対応）
      let imageUrls = [];

      // メイン画像とサムネイル画像を取得
      const mainImageSelectors = [
        'img[itemprop="image"]',
        '.item_image img',
        '.item-img img',
        'img[id*="rakutenLimitedId_ImageMain"]'
      ];

      // 複数の画像を取得（ギャラリーやサムネイル）
      const gallerySelectors = [
        'img[class*="item"]',
        'img[class*="product"]',
        'img[class*="gallery"]',
        'img[class*="thumb"]',
        '.itemImg img',
        '[class*="image"] img'
      ];

      // まずメイン画像を取得
      for (const selector of mainImageSelectors) {
        const imgElement = document.querySelector(selector);
        if (imgElement) {
          const url = imgElement.src || imgElement.getAttribute('data-src');
          if (url && url.startsWith('http') && !imageUrls.includes(url)) {
            _log(`🖼️ 楽天メイン画像: ${url}`);
            imageUrls.push(url);
            break; // メイン画像は1つだけ
          }
        }
      }

      // 次に追加の商品画像を取得
      const allImages = document.querySelectorAll(gallerySelectors.join(','));
      allImages.forEach(img => {
        const url = img.src || img.getAttribute('data-src');
        if (url && url.startsWith('http') && !imageUrls.includes(url)) {
          // 商品画像らしいURLのみ追加（楽天のshop.r10s.jpドメイン等）
          if (url.includes('rakuten') || url.includes('r10s.jp')) {
            // サイズが小さすぎる画像は除外（アイコンなど）
            if (!url.includes('icon') && !url.includes('banner') && !url.includes('logo')) {
              _log(`📷 楽天追加画像: ${url}`);
              imageUrls.push(url);
            }
          }
        }
      });

      // og:imageもフォールバックとして追加
      if (imageUrls.length === 0) {
        const ogImage = document.querySelector('meta[property="og:image"]');
        if (ogImage) {
          const url = ogImage.getAttribute('content');
          if (url) {
            _log(`🖼️ 楽天OG画像: ${url}`);
            imageUrls.push(url);
          }
        }
      }

      const imageUrl = imageUrls.join(','); // カンマ区切りで結合
      _log(`✅ 楽天画像URL確定（${imageUrls.length}枚）:`, imageUrl);

      if (!imageUrl) {
        _log('⚠️ 楽天画像URLが見つかりませんでした');
      }

      _log('=== 楽天スクレイパー デバッグ情報 ===');
      _log('プラットフォーム:', platform);
      _log('商品名:', name);
      _log('価格テキスト:', priceText);
      _log('価格:', price);
      _log('送料:', shipping);
      _log('商品詳細（長さ）:', allDetails.length);
      _log('出品者:', seller);
      _log('画像URL:', imageUrl);

      if (!name || name.trim() === '') {
        name = document.title.split('|')[0].split(':')[0].split('【')[0].trim();
        if (!name) {
          return { error: '商品名が取得できませんでした。' };
        }
      }

      if (!price || price === 0) {
        return {
          error: '価格が取得できませんでした。\n\n取得できたデータ:\n商品名: ' + name
        };
      }

      _log('✅ 抽出成功');
      return {
        platform: platform,
        url: url,
        price: price,
        name: name,
        description: allDetails || '商品詳細なし',
        seller: seller || '出品者情報なし',
        imageUrl: imageUrl || ''
      };

    } catch (error) {
      console.error('抽出エラー:', error);
      return { error: 'データの抽出に失敗しました: ' + error.message };
    }
  }

  // ======================================
  // Amazon専用の抽出関数
  // ======================================
  function extractAmazonProductData() {
    let asin, price, title, details, sellerId, imageUrl;

    try {
      asin = extractASIN();
    } catch (e) {
      console.warn('ASIN抽出エラー:', e.message);
      asin = 'N/A';
    }

    try {
      price = extractPrice();
    } catch (e) {
      console.warn('価格抽出エラー:', e.message);
      price = 'N/A';
    }

    try {
      title = extractTitle();
    } catch (e) {
      console.warn('タイトル抽出エラー:', e.message);
      title = 'N/A';
    }

    try {
      details = extractDetails();
    } catch (e) {
      console.warn('詳細抽出エラー:', e.message);
      details = 'N/A';
    }

    try {
      sellerId = extractSellerId();
    } catch (e) {
      console.warn('セラーID抽出エラー:', e.message);
      sellerId = 'N/A';
    }

    try {
      imageUrl = extractAmazonImage();
    } catch (e) {
      console.warn('画像URL抽出エラー:', e.message);
      imageUrl = '';
    }

    return {
      supplier: 'amazon',
      asin: asin || 'N/A',
      price: price || 'N/A',
      title: title || 'N/A',
      details: details || 'N/A',
      sellerId: sellerId || 'N/A',
      imageUrl: imageUrl || ''
    };
  }

  function extractASIN() {
    const urlPatterns = [
      /\/dp\/([A-Z0-9]{10})/,
      /\/gp\/product\/([A-Z0-9]{10})/
    ];
    for (const re of urlPatterns) {
      const m = window.location.pathname.match(re);
      if (m) return m[1];
    }

    const asinMeta = document.querySelector('input[name="ASIN"]');
    if (asinMeta && asinMeta.value) return asinMeta.value;

    const asinFromTables = (() => {
      const containers = [
        '#detailBullets_feature_div',
        '#productDetails_detailBullets_sections1',
        '#productDetails_techSpec_section_1',
        '#productDetails_techSpec_section_2'
      ];
      for (const sel of containers) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const text = el.textContent || '';
        const m = text.match(/ASIN\s*[:：]\s*([A-Z0-9]{10})/i);
        if (m) return m[1];
      }
      return null;
    })();
    if (asinFromTables) return asinFromTables;

    return 'N/A';
  }

  function extractPrice() {
    // 価格抽出のポリシー:
    // ページ全体を querySelector すると、画像検索や広告エリアの価格を先に拾ってしまう
    // ことがある（左上に anan 雑誌の広告が出るケース等）。
    // そのため、商品本体エリア（centerCol / corePrice_feature_div / apex_desktop 等）
    // を優先的に走査する。

    // 1. 商品本体エリア内で最初にヒットした価格を採用
    const productContainers = [
      '#corePriceDisplay_desktop_feature_div',
      '#corePrice_feature_div',
      '#apex_desktop',
      '#dp_corePrice',
      '#centerCol'
    ];
    const innerSelectors = [
      '.priceToPay .a-offscreen',
      '.a-price .a-offscreen',
      '.a-price-whole'
    ];
    for (const containerSel of productContainers) {
      const container = document.querySelector(containerSel);
      if (!container) continue;
      for (const innerSel of innerSelectors) {
        const el = container.querySelector(innerSel);
        if (!el) continue;
        const priceText = el.textContent.trim().replace(/[￥¥,]/g, '');
        const m = priceText.match(/[\d,]+/);
        if (m) return m[0].replace(/,/g, '');
      }
    }

    // 2. 旧仕様の固定 ID（古い Amazon UI、サブセクションでも商品本体特定が可能）
    const fallbackSelectors = [
      '#priceblock_dealprice',
      '#priceblock_ourprice',
      '#priceblock_saleprice',
      '#price_inside_buybox',
      '[data-testid="price-value"]'
    ];
    for (const selector of fallbackSelectors) {
      const priceElement = document.querySelector(selector);
      if (priceElement) {
        const priceText = priceElement.textContent.trim().replace(/[￥¥,]/g, '');
        const priceMatch = priceText.match(/[\d,]+/);
        if (priceMatch) return priceMatch[0].replace(/,/g, '');
      }
    }

    return 'N/A';
  }

  function extractTitle() {
    const titleSelectors = [
      '#productTitle',
      '[data-testid="product-title"]',
      '.product-title'
    ];

    for (const selector of titleSelectors) {
      const titleElement = document.querySelector(selector);
      if (titleElement) {
        return titleElement.textContent.trim();
      }
    }

    return 'N/A';
  }

  function extractDetails() {
    const seen = new Set();
    const out = [];

    const clean = (t) => {
      if (t === null || t === undefined) return '';
      return String(t)
        .replace(/\s+/g, ' ')
        .replace(/\u00A0/g, ' ')
        .trim();
    };

    const isVisible = (el) => {
      if (!el) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') === 0) return false;
      return true;
    };

    const push = (text) => {
      const v = clean(text);
      if (!v) return;
      if (v.includes('詳細はこちら')) return;
      if (v.length > 250) return;
      if (seen.has(v)) return;
      // 共通ノイズフィルタを適用
      if (isNoiseText(v)) return;
      seen.add(v);
      out.push(v);
    };

    const pushKV = (k, v) => {
      const key = clean(k);
      const val = clean(v);
      if (!key || !val) return;
      if (/^ASIN$/i.test(key)) return;
      if (val.length > 200) return;
      push(`${key}: ${val}`);
    };

    // 商品の特徴（bullet points）- 複数のセレクタパターンに対応
    // 通常ページ
    document.querySelectorAll('#feature-bullets ul li, #feature-bullets li .a-list-item')
      .forEach(li => { if (isVisible(li)) push(li.textContent); });

    // バリエーション商品ページ用（「この商品について」セクション）
    document.querySelectorAll('#featurebullets_feature_div li, #featurebullets_feature_div .a-list-item')
      .forEach(li => { if (isVisible(li)) push(li.textContent); });

    // productFacts（展開可能なセクション）
    document.querySelectorAll('#productFactsDesktopExpander li, #productFactsDesktopExpander .a-list-item')
      .forEach(li => { if (isVisible(li)) push(li.textContent); });

    // 「この商品について」の別パターン
    document.querySelectorAll('[data-feature-name="featurebullets"] li')
      .forEach(li => { if (isVisible(li)) push(li.textContent); });

    // a-unordered-list内のbullet points（汎用）
    document.querySelectorAll('#centerCol .a-unordered-list.a-vertical li .a-list-item')
      .forEach(li => {
        // レビューセクション内は除外
        if (li.closest('#customerReviews') || li.closest('#reviews-medley-footer')) return;
        if (isVisible(li)) push(li.textContent);
      });

    // 商品説明（A+コンテンツ、ブランドストーリーなど）
    const descriptionSelectors = [
      '#productDescription',
      '#aplus_feature_div',
      '#aplus',
      '#dpx-aplus-product-description_feature_div',
      '#dpx-aplus-3p-product-description_feature_div',
      '.apm-tablemodule',
      '#brand-snapshot_feature_div',
      '#important-information_feature_div',
      '.a-section.a-spacing-medium.a-spacing-top-small'
    ];

    descriptionSelectors.forEach(sel => {
      const el = document.querySelector(sel);
      if (el && isVisible(el)) {
        const text = clean(el.textContent);
        if (text && text.length > 20 && text.length < 500) {
          push(text);
        }
      }
    });

    document.querySelectorAll('#detailBullets_feature_div li span.a-list-item')
      .forEach(span => {
        if (!isVisible(span)) return;
        const text = clean(span.textContent);
        if (!text) return; // textが空の場合はスキップ
        const m = text.match(/^([^:：]+)[:：]\s*(.+)$/);
        if (m) {
          pushKV(m[1], m[2]);
        }
      });

    document.querySelectorAll('#poExpander table tr, #productOverview_feature_div table tr')
      .forEach(tr => {
        const th = tr.querySelector('th, .po-attribute-name');
        const td = tr.querySelector('td, .po-attribute-value');
        if (isVisible(tr) && th && td) pushKV(th.textContent, td.textContent);
      });

    // 商品仕様テーブル（複数パターン対応）
    const techSpecSelectors = [
      '#productDetails_techSpec_section_1',
      '#productDetails_techSpec_section_2',
      '#technicalSpecifications_section_1',
      '#prodDetails',
      '#productDetails_detailBullets_sections1',
      '#productDetails_feature_div table',
      '#detailBulletsWrapper_feature_div',
      '.a-keyvalue',
      '#tech-specs-desktop',
      '#tech-specs-mobile',
      // バリエーション商品ページ用（登録情報セクション）
      '#productDetails_db_sections',
      '#productDetails_expanderTables_dep498',
      '#poExpander',
      '#productOverview_feature_div',
      '.product-facts-detail',
      '#nic-po-expander-content'
    ];

    techSpecSelectors.forEach(sel => {
        const table = document.querySelector(sel);
        if (!table) return;
        table.querySelectorAll('tr').forEach(row => {
          const heading = row.querySelector('th, td.a-color-secondary, .a-span3, .a-text-bold');
          const value = row.querySelector('td, td.a-color-base, .a-span9');
          if (isVisible(row) && heading && value && value !== heading) {
            pushKV(heading.textContent, value.textContent);
          }
        });
      });

    // 「登録情報」の別フォーマット（dl/dt/dd形式）
    document.querySelectorAll('#productDetails_feature_div dl, #detailBullets dl, .product-facts dl').forEach(dl => {
      const dts = dl.querySelectorAll('dt');
      const dds = dl.querySelectorAll('dd');
      dts.forEach((dt, i) => {
        if (dds[i] && isVisible(dt)) {
          pushKV(dt.textContent, dds[i].textContent);
        }
      });
    });

    // span.a-text-bold + span 形式の仕様情報
    document.querySelectorAll('#productDetails_feature_div .a-row, #poExpander .a-row').forEach(row => {
      const label = row.querySelector('.a-text-bold, .a-color-secondary');
      const value = row.querySelector('.a-text-bold + span, .po-break-word');
      if (label && value && isVisible(row)) {
        pushKV(label.textContent, value.textContent);
      }
    });

    // 追加の商品情報（よく一緒に見られている情報など以外）
    const additionalInfoSelectors = [
      '#variation_size_name .selection',
      '#variation_color_name .selection',
      '.a-size-base.a-color-secondary'
    ];

    additionalInfoSelectors.forEach(sel => {
      document.querySelectorAll(sel).forEach(el => {
        if (isVisible(el)) {
          const text = clean(el.textContent);
          if (text && text.length > 5 && text.length < 100) {
            push(text);
          }
        }
      });
    });

    // フォールバック: セレクタで十分な情報が取れなかった場合、スコアリング方式で取得
    if (out.length < 3) {
      _log('⚠️ セレクタベースで十分な情報が取れませんでした。スコアリング方式を試行...');

      const scoredBlocks = [];

      // 商品説明らしいキーワード（スコア加算）
      const productKeywords = [
        'サイズ', '素材', 'カラー', '色', '仕様', '対応', '付属', 'セット',
        '重量', '重さ', 'cm', 'mm', 'kg', 'g', '幅', '高さ', '長さ', '厚さ',
        'ブランド', 'メーカー', '型番', '品番', '材質', '原産国', '生産国',
        '容量', '電池', '防水', '保証', 'ギフト', 'プレゼント',
        'ウール', 'コットン', 'ポリエステル', 'レザー', 'ステンレス',
        '日本製', '海外製', '並行輸入', '正規品'
      ];

      // ノイズキーワード（スコア減算）
      const noiseKeywords = [
        'カート', 'ログイン', 'レビュー', '評価', 'ランキング', 'おすすめ',
        '関連商品', 'この商品を見た', 'よく一緒に購入', 'スポンサー',
        'Amazon', 'プライム', '配送', '届け', '在庫', '残り',
        '販売元', '出品者', 'マーケットプレイス', 'ギフト設定',
        'シェア', 'ツイート', 'ウィッシュリスト', 'お気に入り'
      ];

      // ページ内のテキストブロックを収集（リスト項目と段落）
      const candidateSelectors = [
        '#centerCol li',
        '#centerCol p',
        '#centerCol div',
        '#dpx-product-details li',
        '#dpx-product-details p',
        'div[data-feature-name] li',
        'div[data-feature-name] p'
      ];

      const seenTexts = new Set();

      candidateSelectors.forEach(sel => {
        document.querySelectorAll(sel).forEach(el => {
          // レビューセクションを除外
          if (el.closest('#customerReviews') ||
              el.closest('#reviews-medley-footer') ||
              el.closest('#sp_detail') ||
              el.closest('#nav-main') ||
              el.closest('footer') ||
              el.closest('header')) return;

          if (!isVisible(el)) return;

          const text = clean(el.textContent);
          if (!text || text.length < 15 || text.length > 300) return;
          if (seenTexts.has(text)) return;
          seenTexts.add(text);

          // 共通ノイズフィルタを適用
          if (isNoiseText(text)) return;

          // スコアリング
          let score = 0;

          // テキスト長スコア（50-150文字が理想）
          if (text.length >= 30 && text.length <= 200) score += 10;
          if (text.length >= 50 && text.length <= 150) score += 5;

          // 商品キーワードスコア
          productKeywords.forEach(kw => {
            if (text.includes(kw)) score += 3;
          });

          // ノイズキーワードスコア（減点）
          noiseKeywords.forEach(kw => {
            if (text.includes(kw)) score -= 5;
          });

          // 箇条書き的なパターンにボーナス（「:」や「：」を含む）
          if (/[:：]/.test(text)) score += 5;

          // 数値+単位を含むとボーナス
          if (/\d+\s*(cm|mm|kg|g|ml|L|%|個|枚|本)/.test(text)) score += 5;

          if (score > 0) {
            scoredBlocks.push({ text, score });
          }
        });
      });

      // スコア順にソートして上位を採用
      scoredBlocks.sort((a, b) => b.score - a.score);
      const topBlocks = scoredBlocks.slice(0, 10);

      topBlocks.forEach(block => {
        if (!seen.has(block.text)) {
          seen.add(block.text);
          out.push(block.text);
          _log(`✅ スコアリングで採用 (score: ${block.score}):`, block.text.substring(0, 50));
        }
      });
    }

    return out.slice(0, 30).join(' | ');
  }

  function extractSellerId() {
    const sellerTextSelectors = [
      '#merchant-info a',
      '[data-testid="byline-info-desktop"] a',
      'a[href*="seller="]',
      'a[href*="/stores/"]',
      '#bylineInfo a'
    ];

    for (const selector of sellerTextSelectors) {
      const sellerElement = document.querySelector(selector);
      if (sellerElement && sellerElement.textContent.trim()) {
        let sellerName = sellerElement.textContent.trim();

        if (sellerName.includes('のストアを表示')) {
          sellerName = sellerName.replace('のストアを表示', '').trim();
        }
        if (sellerName.includes('にアクセス')) {
          sellerName = sellerName.replace('にアクセス', '').trim();
        }

        return sellerName || null;
      }
    }

    const sellerLinkSelectors = [
      '[href*="/stores/"]',
      '[href*="/seller/"]',
      'a[href*="seller="]'
    ];

    for (const selector of sellerLinkSelectors) {
      const sellerLink = document.querySelector(selector);
      if (sellerLink) {
        const href = sellerLink.href;

        let match = href.match(/\/stores\/([^\/\?]+)/);
        if (match) {
          try {
            return decodeURIComponent(match[1]);
          } catch (e) {
            return match[1];
          }
        }

        match = href.match(/\/seller\/([^\/\?]+)/);
        if (match) {
          try {
            return decodeURIComponent(match[1]);
          } catch (e) {
            return match[1];
          }
        }

        match = href.match(/seller=([^&]+)/);
        if (match) {
          try {
            return decodeURIComponent(match[1]);
          } catch (e) {
            return match[1];
          }
        }
      }
    }

    const sellerInfo = document.querySelector('#merchant-info');
    if (sellerInfo) {
      const sellerText = sellerInfo.textContent;
      const sellerMatch = sellerText.match(/販売元[:：]\s*(.+?)(?:\s|$)/);
      if (sellerMatch) {
        return sellerMatch[1].trim();
      }
    }

    return 'Amazon.co.jp';
  }

  function extractAmazonImage() {
    // 方針: 「その商品自身のギャラリー」だけを画像の出所にする。
    // ページ全体を対象にするセレクタ（おすすめ商品ウィジェット等を拾う）は使わない。
    const imageUrls = [];

    // 画像IDを完全な形で抽出（小文字・ハイフン・プラスも保持）
    // 例: https://m.media-amazon.com/images/I/71-XNWLGlgL._AC_SL1500_.jpg → 71-XNWLGlgL
    const getImageId = (url) => {
      if (!url) return '';
      const match = String(url).match(/\/images\/I\/([^.\/]+)/);
      return match ? match[1] : '';
    };

    // 出力URLを統一形式に正規化（ホスト違い・/images/W/... 等のパス違いも除去）
    const toNormalizedUrl = (id) => `https://m.media-amazon.com/images/I/${id}._AC_SL1500_.jpg`;

    // data-a-dynamic-image から最大解像度のURLを取得
    const getLargestDynamicUrl = (el) => {
      const dynamicImage = el.getAttribute('data-a-dynamic-image');
      if (!dynamicImage) return '';
      try {
        const imageObj = JSON.parse(dynamicImage);
        const urls = Object.keys(imageObj);
        if (urls.length === 0) return '';
        return urls.reduce((max, url) => {
          const maxSize = imageObj[max] ? imageObj[max][0] * imageObj[max][1] : 0;
          const urlSize = imageObj[url] ? imageObj[url][0] * imageObj[url][1] : 0;
          return urlSize > maxSize ? url : max;
        }, urls[0]);
      } catch (e) {
        _log('⚠️ data-a-dynamic-image パースエラー:', e);
        return '';
      }
    };

    // 1. インラインscriptの colorImages.initial を解析（あれば）
    //    各エントリ: ids = hiRes/large/thumb/main のキー全ての画像ID, best = hiRes || large || thumb のID
    const colorEntries = [];
    const scripts = document.querySelectorAll('script:not([src])');
    for (const s of scripts) {
      const text = s.textContent || '';
      const m = text.match(/'colorImages'\s*:\s*\{\s*'initial'\s*:\s*A\.\$\.parseJSON\('((?:[^'\\]|\\.)*)'\)/);
      if (!m) continue;
      try {
        const arr = JSON.parse(m[1].replace(/\\'/g, "'"));
        arr.forEach((entry) => {
          if (!entry) return;
          const best = getImageId(entry.hiRes) || getImageId(entry.large) || getImageId(entry.thumb);
          if (!best) return;
          const ids = new Set([best]);
          [entry.hiRes, entry.large, entry.thumb].forEach((u) => { const id = getImageId(u); if (id) ids.add(id); });
          if (entry.main && typeof entry.main === 'object') {
            Object.keys(entry.main).forEach((u) => { const id = getImageId(u); if (id) ids.add(id); });
          }
          colorEntries.push({ ids, best });
        });
        _log(`📜 colorImages解析: ${colorEntries.length}件`);
      } catch (e) {
        _log('⚠️ colorImages パースエラー:', e);
      }
      if (colorEntries.length > 0) break;
    }

    // 2. 主: #altImages のサムネイル（動画は除外）→ colorImagesの最良IDに置き換え
    const galleryIds = [];
    const addGalleryId = (id) => {
      if (!id) return;
      if (galleryIds.includes(id)) {
        _log(`⚠️ 重複スキップ: ${id}`);
        return;
      }
      galleryIds.push(id);
    };

    const thumbItems = document.querySelectorAll('#altImages li.imageThumbnail');
    _log(`🔍 Amazonギャラリー候補(#altImages): ${thumbItems.length}個`);
    const domIds = [];
    let domBroken = false; // ID が取れないサムネイル（遅延読み込みのプレースホルダ等）があった
    thumbItems.forEach((li) => {
      if (/video/i.test(li.className)) return;
      const action = li.querySelector('[data-thumb-action]');
      if (action) {
        try {
          const info = JSON.parse(action.getAttribute('data-thumb-action') || '{}');
          if (info && info.type && info.type !== 'image') return;
        } catch (e) {
          // パースできなければ画像として扱う
        }
      }
      const img = li.querySelector('img');
      const id = img ? getImageId(img.getAttribute('src') || img.src) : '';
      if (!id) { domBroken = true; return; }
      domIds.push(id);
    });

    if (domIds.length > 0 && !(domBroken && colorEntries.length > 0)) {
      domIds.forEach((id) => {
        const entry = colorEntries.find((e) => e.ids.has(id));
        addGalleryId(entry ? entry.best : id);
      });
    } else if (colorEntries.length > 0) {
      // #altImages が空 / 遅延読み込みで取れない場合は colorImages を使う
      _log('📜 colorImagesをギャラリーとして使用');
      colorEntries.forEach((e) => addGalleryId(e.best));
    }

    // 3. ギャラリーが空なら #landingImage（書籍は #imgBlkFront）だけを使う
    if (galleryIds.length === 0) {
      for (const sel of ['#landingImage', '#imgBlkFront']) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const id = getImageId(el.getAttribute('data-old-hires') || getLargestDynamicUrl(el));
        if (id) {
          _log(`🖼️ Amazonメイン画像要素(${sel})のみ使用: ${id}`);
          addGalleryId(id);
          break;
        }
      }
    }

    galleryIds.forEach((id) => imageUrls.push(toNormalizedUrl(id)));

    // og:imageもフォールバック（何も取れなかった場合のみ）
    if (imageUrls.length === 0) {
      const ogImage = document.querySelector('meta[property="og:image"]');
      if (ogImage) {
        const url = ogImage.getAttribute('content');
        if (url) {
          _log(`🖼️ Amazon OG画像: ${url}`);
          imageUrls.push(url);
        }
      }
    }

    const result = imageUrls.join(',');
    _log(`✅ Amazon画像URL確定（${imageUrls.length}枚）:`, result);

    if (!result) {
      _log('⚠️ Amazon画像URLが見つかりませんでした');
    }

    return result;
  }

  // Amazon用メッセージリスナー（ポップアップからも使えるように）
  if (currentSite === 'amazon') {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      if (request.action === 'extractData') {
        try {
          const productData = extractAmazonProductData();
          const row = [
            productData.supplier || '',
            productData.asin || '',
            productData.price || '',
            productData.title || '',
            productData.details || '',
            productData.sellerId || ''
          ];
          const tsvData = row.map(field => field.toString().replace(/\t/g, ' ')).join('\t');

          sendResponse({
            success: true,
            data: tsvData
          });
        } catch (error) {
          console.error('Data extraction error:', error);
          sendResponse({
            success: false,
            error: error.message
          });
        }
      }
    });
  }

  // v1.6.6: 直接送信（direct-send）の結果通知リスナー（全サイト共通）
  // background-direct.js が送信完了/失敗/不明状態になった際に tabId 経由で通知してくる。
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request && request.action === 'directSendResult') {
      try {
        const sheetName = request.sheetName || '';
        if (request.status === 'sent') {
          showNotification(
            '送信完了',
            `${sheetName} に追加しました`,
            'success'
          );
        } else if (request.status === 'failed') {
          showNotification(
            '送信失敗',
            request.error || request.message || '送信に失敗しました',
            'error'
          );
        } else if (request.status === 'unknown') {
          showNotification(
            '送信結果不明',
            request.error || request.message || 'シートを確認してください',
            'error'
          );
        }
      } catch (e) {
        console.error('[directSendResult] notification failed:', e?.message || e);
      }
    }

    // v1.6.6: キーボードショートカット（chrome.commands）からの転送。
    // background.js が manifest.json の commands (direct-send / select-send / preview) を
    // 'triggerButton' として送ってくる。ボタンが未生成のページ・disabled時は何もしない。
    if (request && request.action === 'triggerButton') {
      try {
        let targetButton = null;
        if (request.which === 'direct-send') {
          targetButton = (typeof exportButton !== 'undefined') ? exportButton : null;
        } else if (request.which === 'select-send') {
          targetButton = (typeof multiExportBtn !== 'undefined') ? multiExportBtn : null;
        } else if (request.which === 'preview') {
          targetButton = (typeof previewButton !== 'undefined') ? previewButton : null;
        }

        if (_isPayPaySite && !_mercariUrlItemId()) targetButton = null; // 商品ページ以外では何もしない

        if (targetButton && !targetButton.disabled) {
          if (request.which === 'preview' && typeof targetButton._triggerShortcutAction === 'function') {
            Promise.resolve(targetButton._triggerShortcutAction()).catch((e) => console.error("[triggerButton] preview failed:", e?.message || e));
          } else {
            targetButton.click();
          }
        }
      } catch (e) {
        console.error('[triggerButton] failed:', e?.message || e);
      }
    }

    return false;
  });

  // ==========================================
  // Googleスプレッドシートエクスポート機能
  // ==========================================

  /**
   * ドロップダウンを初期化
   */
  async function initSheetSelector() {
    console.log('[initSheetSelector] ▶ START');
    try {
      const syncSettings = await chrome.storage.sync.get(['spreadsheets']);
      const localSettings = await chrome.storage.local.get(['lastUsedSheetId']);
      const spreadsheets = syncSettings.spreadsheets || [];
      console.log('[initSheetSelector] storage spreadsheets count:', spreadsheets.length, spreadsheets);

      const container = document.getElementById('sheet-selector-container');
      const selector = document.getElementById('sheet-selector');
      console.log('[initSheetSelector] container:', container, 'selector:', selector);

      if (!container || !selector) {
        console.error('[initSheetSelector] ❌ container/selector not found in DOM');
        return;
      }

      if (spreadsheets.length === 0) {
        container.style.display = 'none';
        console.log('[initSheetSelector] ▶ END (no spreadsheets, hidden)');
        return;
      }

      container.style.display = 'block';
      selector.innerHTML = spreadsheets.map(sheet =>
        `<option value="${sheet.id}">${sheet.name} (${sheet.sheetName})</option>`
      ).join('');

      if (localSettings.lastUsedSheetId && spreadsheets.some(s => s.id === localSettings.lastUsedSheetId)) {
        selector.value = localSettings.lastUsedSheetId;
      }
      console.log('[initSheetSelector] ✅ END (displayed)');
    } catch (error) {
      console.error('[initSheetSelector] ❌ ERROR:', error?.message || error, error);
    }
  }

  /**
   * AI 翻訳モーダル用の出力先ドロップダウンを初期化
   * 内容確認モーダルとは独立した id (#ai-sheet-selector-container / #ai-sheet-selector) を使う。
   * @param {HTMLElement} content - AI 翻訳モーダルのルート要素（querySelector のスコープ用）
   */
  async function initAiSheetSelector_(content) {
    console.log('[initAiSheetSelector_] ▶ START');
    try {
      const syncSettings = await chrome.storage.sync.get(['spreadsheets']);
      const localSettings = await chrome.storage.local.get(['lastUsedSheetId']);
      const spreadsheets = syncSettings.spreadsheets || [];
      console.log('[initAiSheetSelector_] storage spreadsheets count:', spreadsheets.length, spreadsheets);

      const container = content.querySelector('#ai-sheet-selector-container');
      const selector = content.querySelector('#ai-sheet-selector');
      console.log('[initAiSheetSelector_] container:', container, 'selector:', selector);

      if (!container || !selector) {
        console.error('[initAiSheetSelector_] ❌ container/selector not found in modal DOM');
        return;
      }

      if (spreadsheets.length === 0) {
        container.style.display = 'none';
        console.log('[initAiSheetSelector_] ▶ END (no spreadsheets, hidden)');
        return;
      }

      container.style.display = 'block';
      selector.innerHTML = spreadsheets.map(sheet =>
        `<option value="${sheet.id}">${sheet.name} (${sheet.sheetName})</option>`
      ).join('');

      if (localSettings.lastUsedSheetId && spreadsheets.some(s => s.id === localSettings.lastUsedSheetId)) {
        selector.value = localSettings.lastUsedSheetId;
      }
      console.log('[initAiSheetSelector_] ✅ END (displayed)');
    } catch (error) {
      console.error('[initAiSheetSelector_] ❌ ERROR:', error?.message || error, error);
    }
  }

  /**
   * スプレッドシートへデータをエクスポート
   * @param {Object} data - 商品データオブジェクト
   * @param {string} site - サイト名 ('ebay', 'rakuten', 'amazon')
   * @param {Object} colors - サイトカラー
   */
  async function exportToSpreadsheet(data, site, colors, overrideTarget, opts) {
    // 巡回君（junkaiSend）用: opts.quiet が true のとき通知を出さず、結果を {sent, reason, accepted} で返す。
    // 普段のボタン経由（opts なし）の動作は従来どおり（戻り値は呼び出し側で使っていない）
    const _quiet = !!(opts && opts.quiet);
    const _notify = (...a) => { if (!_quiet) showNotification(...a); };
    // ヤフオク: 送料が読めない商品は送信しない
    if (_yahooSendBlocked(data)) {
      _notify('エラー', _YAHOO_SHIPPING_BLOCK_MSG, 'error', colors);
      return { sent: false, reason: '送料が読めない商品のため送れません' };
    }
    // メルカリ: 送信直前の最終確認（データの商品IDが現在ページと違えば送らない）
    if (!_mercariDataMatchesPage(data)) {
      _notify('エラー', '商品データが現在のページと一致しません。ページを再読み込みしてください。', 'error', colors);
      return { sent: false, reason: '商品データが現在のページと一致しません' };
    }
    try {
      // 同期設定（スプレッドシート、画像枚数）を取得
      const syncSettings = await chrome.storage.sync.get(['spreadsheets', 'imageOutputCount', 'imageBase64Count']);
      const localSettings = await chrome.storage.local.get(['lastUsedSheetId']);
      const spreadsheets = syncSettings.spreadsheets || [];
      const imageOutputCount = _normalizeImageOutputCount(syncSettings.imageOutputCount);
      const imageBase64Count = _normalizeImageBase64Count(syncSettings.imageBase64Count);

      // スプレッドシートが未登録の場合
      if (spreadsheets.length === 0) {
        _notify(
          '設定が必要です',
          'スプレッドシートが登録されていません。拡張機能の設定画面を開いてください。',
          'error',
          colors
        );
        return { sent: false, reason: 'スプレッドシートが登録されていません' };
      }

      // 選択されたスプレッドシートを取得
      let selectedSheet;
      if (overrideTarget) {
        // ポップアップからの選択（overrideTarget を直接使用）
        selectedSheet = overrideTarget;
      } else {
        // モーダル内のセレクタがあればそれを使用、なければ最後に使ったシートIDを使用
        const selector = document.getElementById('sheet-selector');
        const selectedSheetId = selector ? selector.value : localSettings.lastUsedSheetId;

        if (!selectedSheetId) {
          _notify(
            'エラー',
            '出力先スプレッドシートを選択してください。\n最初に「内容確認・コピー」ボタンから出力先を選択してください。',
            'error',
            colors
          );
          return { sent: false, reason: '出力先が選択されていません' };
        }

        selectedSheet = spreadsheets.find(s => s.id === selectedSheetId);
        if (!selectedSheet) {
          _notify(
            'エラー',
            '選択されたスプレッドシートが見つかりません',
            'error',
            colors
          );
          return { sent: false, reason: '選択されたスプレッドシートが見つかりません' };
        }

        // 最後に使ったシートIDを保存（ローカルストレージ）
        await chrome.storage.local.set({ lastUsedSheetId: selectedSheetId });
      }

      // PayPayフリマ: 上の await の間に画面内で移動していたら送らない（G列のページURLが別の商品になるため）
      if (_isPayPaySite && !_mercariDataMatchesPage(data)) {
        _notify('エラー', _MERCARI_MISMATCH_MSG, 'error', colors);
        return { sent: false, reason: '商品データが現在のページと一致しません' };
      }

      // データを配列形式に変換（サイト別に対応）
      let values;
      let topImageUrls = [];

      // フリマサイト（39フィールド: 基本6 + ページURL1 + 画像20 + フリマ12）
      if (site === 'mercari' || site === 'mercari_shop' || site === 'yahuoku' || site === 'paypayfurima' || site === 'rakuma') {
        _log('🏪 フリマサイトエクスポート: 39フィールド');

        // 基本6フィールド + ページURL
        values = [
          data.platform || '',              // 1. プラットフォーム
          data.url || '',                   // 2. 商品URL/ID
          data.price || '',                 // 3. 価格
          data.name || '',                  // 4. 商品名
          data.description || '',           // 5. 説明
          data.seller || '',                // 6. 出品者
          window.location.href              // 7. ページURL（新規追加）
        ];

        // 画像20フィールド（imageOutputCount設定に従う）
        const imageUrls = Array.isArray(data.imageUrl) ? data.imageUrl :
                          typeof data.imageUrl === 'string' ? _splitImageUrls(data.imageUrl) : [];
        // imageOutputCount設定を20枚上限で統一
        const maxImages = _getMaxImageCount(imageUrls, imageOutputCount);
        if (imageOutputCount > 0) {
          const base64N = Math.min(imageBase64Count, maxImages, 10);
          topImageUrls = imageUrls.slice(0, base64N);
        }

        for (let i = 0; i < HARD_IMAGE_CAP; i++) {
          const url = (i < maxImages) ? (imageUrls[i] || '') : '';
          if (url) {
            values.push(`=IMAGE("${url}")`);
          } else {
            values.push(''); // 空文字
          }
        }

        // フリマ固有12フィールド
        values.push(data.reviewCount || '');
        values.push(data.badRate || '');
        values.push(data.listedFmt || '');
        values.push(data.updatedFmt || '');
        values.push(data.handlingDays || '');
        values.push(data.listedElapsedDays || '');
        values.push(data.updatedElapsedDays || '');
        values.push(data.keywords || '');
        values.push(data.condition || '');
        values.push(data.shippingPayer || '');
        values.push(data.shippingMethod || '');
        values.push(data.shipFrom || '');

        _log('📊 フリマサイトエクスポートフィールド数:', values.length);

      } else if (site === 'ebay') {
        // eBay（7フィールド + 画像: 基本6 + ページURL1 + 画像）
        let imageFormulas = [];
        if (data.imageUrl) {
          const imageUrls = _splitImageUrls(data.imageUrl);
          if (imageOutputCount > 0) {
            const maxImages = _getMaxImageCount(imageUrls, imageOutputCount);
            const base64N = Math.min(imageBase64Count, maxImages, 10);
            topImageUrls = imageUrls.slice(0, base64N);
            imageFormulas = imageUrls.slice(0, maxImages).map(url => `=IMAGE("${url}")`);
          }
        }

        values = [
          data.platform || 'ebay',
          data.url || window.location.href,
          data.price || '',
          data.name || '',
          data.description || '',
          data.seller || '',
          window.location.href,  // 7. ページURL（新規追加）
          ...imageFormulas
        ];

      } else if (site === 'rakuten' || site === 'yahooshopping' || site === 'hardoff') {
        // 楽天, Yahoo!ショッピング, ハードオフ（7フィールド + 画像: 基本6 + ページURL1 + 画像）
        let imageFormulas = [];
        if (data.imageUrl) {
          const imageUrls = _splitImageUrls(data.imageUrl);
          if (imageOutputCount > 0) {
            const maxImages = _getMaxImageCount(imageUrls, imageOutputCount);
            const base64N = Math.min(imageBase64Count, maxImages, 10);
            topImageUrls = imageUrls.slice(0, base64N);
            imageFormulas = imageUrls.slice(0, maxImages).map(url => `=IMAGE("${url}")`);
          }
        }

        // ハードオフは送料込みの total を price として出力する
        const priceForOutput = (site === 'hardoff' && Number.isFinite(Number(data.total)))
          ? Number(data.total)
          : (data.price || '');

        values = [
          data.platform || (site === 'rakuten' ? 'rakuten' : site === 'yahooshopping' ? 'yahoo_shopping' : 'hardoff'),
          site === 'hardoff' ? (data.url || '') : (data.url || window.location.href),
          priceForOutput,
          data.name || '',
          data.description || '',
          data.seller || '',
          window.location.href,  // 7. ページURL（新規追加）
          ...imageFormulas
        ];

      } else if (site === 'amazon') {
        // Amazon（7フィールド + 画像: 基本6 + ページURL1 + 画像）
        let imageFormulas = [];
        if (data.imageUrl) {
          const imageUrls = _splitImageUrls(data.imageUrl);
          if (imageOutputCount > 0) {
            const maxImages = _getMaxImageCount(imageUrls, imageOutputCount);
            const base64N = Math.min(imageBase64Count, maxImages, 10);
            topImageUrls = imageUrls.slice(0, base64N);
            imageFormulas = imageUrls.slice(0, maxImages).map(url => `=IMAGE("${url}")`);
          }
        }

        values = [
          data.supplier || 'amazon',
          data.asin || '',
          data.price || '',
          data.title || '',
          data.details || '',
          data.sellerId || '',
          window.location.href,  // 7. ページURL（新規追加）
          ...imageFormulas
        ];

      } else {
        throw new Error('対応していないサイトです');
      }

      // データをクリーンアップ（タブ、改行、セル内改行を完全に削除）
      values = values.map(field => {
        if (typeof field === 'string') {
          // あらゆる種類の改行・タブを半角スペースに置換
          return field
            .replace(/\r\n/g, ' ')     // Windows改行
            .replace(/\r/g, ' ')        // Mac改行
            .replace(/\n/g, ' ')        // Unix改行
            .replace(/\u2028/g, ' ')    // ラインセパレータ
            .replace(/\u2029/g, ' ')    // パラグラフセパレータ
            .replace(/\t/g, ' ')        // タブ
            .replace(/\s+/g, ' ')       // 連続する空白を1つに
            .trim();                    // 前後の空白を削除
        }
        return field;
      });

      _log('📤 エクスポートするデータ:', values);
      _log('📊 エクスポートフィールド数:', values.length);

      // バックグラウンドスクリプトにメッセージを送信
      const response = await chrome.runtime.sendMessage({
        action: 'exportToSheet',
        webhookUrl: selectedSheet.webhookUrl,
        sheetName: selectedSheet.sheetName,
        sourceLabel: (document.title || '').slice(0, 120),
        values: values,
        topImageUrls: topImageUrls,
        imageOutputCount: imageOutputCount,
        // 送料を別の項目で送るとき（巡回君の shippingMode:'separate' のときだけ）。普段の送信には付かない
        ...((opts && Number.isInteger(opts.shippingCost) && opts.shippingCost > 0) ? { shippingCost: opts.shippingCost } : {})
      });

      let _result;
      if (response && response.accepted) {
        _result = { sent: true, accepted: response.id || true };
        // v1.6.6: 直接送信はバックグラウンドで非同期処理される。受付通知のみ表示。
        _notify(
          '送信を受け付けました',
          `「${selectedSheet.name}」の「${selectedSheet.sheetName}」へ裏で送信中です。タブを閉じても送信は続きます。結果は設定画面の「直接送信の履歴」で確認できます。`,
          'success',
          colors
        );
      } else if (response.success) {
        _result = { sent: true, accepted: false };
        // 成功時の通知（後方互換：accepted が無い旧形式応答が来た場合）
        _notify(
          '成功',
          `「${selectedSheet.name}」の「${selectedSheet.sheetName}」に追加しました！`,
          'success',
          colors
        );
      } else {
        _result = { sent: false, reason: '送信に失敗: ' + (response.error || '不明') };
        // エラー時の通知
        _notify(
          'エラー',
          `エクスポートに失敗しました: ${response.error}`,
          'error',
          colors
        );
      }
      return _result;
    } catch (error) {
      console.error('Export error:', error);
      _notify(
        'エラー',
        `エラーが発生しました: ${error.message}`,
        'error',
        colors
      );
      return { sent: false, reason: 'エラー: ' + (error && error.message || error) };
    }
  }

  // エクスポート機能の初期化確認
  console.log('スプレッドシートエクスポート機能が読み込まれました');

  // ==========================================
  // メルカリ 出品日時・更新日時 取得（多タブ背景ロード対策で再取得できるよう関数化）
  // ==========================================
  // 出品日時・更新日時を取得（extractMercariProductData と _mercariRefillDates の両方から使用）
  function _mercariGetListingDates() {
    // 最優先: ページ内データ（page-data-bridge.js 経由。フリマアシスト非依存）。URLの商品IDと一致した場合のみ採用
    const pageItem = _getMercariPageItem();
    if (pageItem && pageItem.created) {
      const ld0 = new Date(pageItem.created * 1000);
      const ud0 = pageItem.updated ? new Date(pageItem.updated * 1000) : null;
      _log('[メルカリ日時] ページ内データから取得:', _formatJST(ld0), ud0 ? _formatJST(ud0) : '');
      return {
        listedFmt: _formatJST(ld0),
        updatedFmt: _formatJST(ud0),
        listedElapsedDays: _elapsedDays(ld0),
        updatedElapsedDays: _elapsedDays(ud0)
      };
    }

    const pick = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return '';
      const t = el.firstChild?.textContent ?? el.textContent ?? '';
      return t.trim();
    };

    let listedAt = pick('span[data-testid="出品日時"]') || pick('span[data-testid="開始日時"]');
    let updatedAt = pick('span[data-testid="更新日時"]') || pick('span[data-testid="終了日時"]');

    if (!listedAt || !updatedAt) {
      const rows = document.querySelectorAll('table tr, .ProductDetail__item, dl');
      Array.from(rows || []).forEach(tr => {
        if (!tr || !tr.querySelector) return;
        if (tr.closest && tr.closest('[data-us-injected]')) return; // とりこみ君が挿入した表示行は読まない
        const th = tr.querySelector('th,dt,.ProductDetail__title');
        const td = tr.querySelector('td,dd,.ProductDetail__desc');
        const key = (th ? th.textContent : '').trim();
        const val = (td ? td.textContent : '').trim();
        if (!listedAt && /出品|開始/.test(key)) listedAt = val;
        if (!updatedAt && /更新|終了/.test(key)) updatedAt = val;
      });
    }

    const parseDate = (str) => {
      if (!str) return null;
      const d = new Date(str);
      if (!isNaN(d)) return d;
      return null;
    };

    const ld = parseDate(listedAt);
    const ud = parseDate(updatedAt);

    return {
      listedFmt: _formatJST(ld),
      updatedFmt: _formatJST(ud),
      listedElapsedDays: _elapsedDays(ld),
      updatedElapsedDays: _elapsedDays(ud)
    };
  }

  // 出品日時・更新日時が未取得のまま抽出が完了した場合に再スキャンして埋める（多タブ背景ロード対策）。
  // 同期・DOM読み取りのみ（ネットワークアクセスなし）。埋まったフィールドがあれば true を返す。
  function _mercariRefillDates(extractedData) {
    if (!extractedData) return false;
    if (currentSite !== 'mercari' && currentSite !== 'mercari_shop') return false;
    if (!_mercariDataMatchesPage(extractedData)) return false; // 現在ページと別の商品のデータには今のDOMの値を書かない
    if (extractedData.listedFmt && extractedData.updatedFmt) return false;

    const dates = _mercariGetListingDates();
    let filled = false;

    if (!extractedData.listedFmt && dates.listedFmt) {
      extractedData.listedFmt = dates.listedFmt;
      extractedData.listedElapsedDays = dates.listedElapsedDays;
      filled = true;
    }
    if (!extractedData.updatedFmt && dates.updatedFmt) {
      extractedData.updatedFmt = dates.updatedFmt;
      extractedData.updatedElapsedDays = dates.updatedElapsedDays;
      filled = true;
    }

    if (filled) {
      _log('🔁 _mercariRefillDates: 出品日時/更新日時を再取得して補完しました', {
        listedFmt: extractedData.listedFmt,
        updatedFmt: extractedData.updatedFmt
      });
    }

    return filled;
  }

  // メルカリ商品写真と確定できるURLかどうかを判定（v1.6.13: 関連商品サムネ・出品者アイコン・
  // 汎用OGP画像などの誤混入対策）。
  // 通常商品ページの商品写真: https://static.mercdn.net/item/detail/...
  // Shops商品ページの商品写真: https://assets.mercari-shops-static.com/-/large/...
  function _isMercariProductImageUrl(url) {
    if (typeof url !== 'string' || !url) return false;
    if (url.startsWith('https://static.mercdn.net/item/detail/')) return true;
    if (url.startsWith('https://assets.mercari-shops-static.com/-/large/')) return true;
    return false;
  }

  // extractedData（またはそれに相当するオブジェクト）が1枚以上の画像URLを持っているか判定。
  // メルカリの imageUrl は長さ20の配列（空文字埋め）で返るため、配列自体のtruthy判定では
  // 常に true になり未取得警告が発火しない。配列内に非空文字列が1つでもあるかで判定する。
  function _hasAnyImageUrl(data) {
    const value = data && data.imageUrl;
    if (Array.isArray(value)) {
      return value.some(u => typeof u === 'string' && u);
    }
    if (typeof value === 'string') {
      return value !== '';
    }
    return false;
  }

  // 画像URL（最大20枚、複数の方法で取得）。extractMercariProductData と _mercariRefillImages の
  // 両方から使用。商品写真と確定できるURLだけ採用（_isMercariProductImageUrl）。
  // 返り値は既存と同じ長さ20の配列（空文字埋め）。
  function _mercariGetImageUrls() {
    const imageUrlArray = new Array(20).fill('');
    let foundCount = 0;

    // 方法1: data-testid="image-0" ~ "image-19" から取得
    for (let i = 0; i < 20; i++) {
      const imgEl = document.querySelector(`[data-testid="image-${i}"] img`) || document.querySelector(`img[data-testid="image-${i}"]`);
      if (imgEl) {
        let url = '';
        const srcset = imgEl.getAttribute('srcset');
        if (srcset) {
          const match = srcset.match(/^([^\s]+)/);
          if (match) url = match[1];
        }
        if (!url) {
          url = imgEl.src || imgEl.getAttribute('src') || imgEl.getAttribute('data-src') || '';
        }
        if (_isMercariProductImageUrl(url)) {
          imageUrlArray[i] = url;
          foundCount++;
        } else if (url) {
          _log('📸 商品写真でないURLを除外:', url);
        }
      }
    }

    // 方法2: カルーセルから取得（data-testidで取得できなかった場合）
    if (foundCount === 0) {
      const carousel = document.querySelector('[data-testid="carousel"]') ||
                       document.querySelector('mer-carousel-item') ||
                       document.querySelector('[class*="imageArea"]') ||
                       document.querySelector('[class*="ItemImage"]') ||
                       document.querySelector('mer-item-thumbnail');

      if (carousel) {
        const images = carousel.querySelectorAll('img');
        _log('📸 カルーセルから画像検索:', images.length, '個');
        images.forEach((img, idx) => {
          if (idx < 20) {
            let url = '';
            const srcset = img.getAttribute('srcset');
            if (srcset) {
              const match = srcset.match(/^([^\s]+)/);
              if (match) url = match[1];
            }
            if (!url) {
              url = img.src || img.getAttribute('src') || img.getAttribute('data-src') || '';
            }
            if (_isMercariProductImageUrl(url)) {
              imageUrlArray[idx] = url;
              foundCount++;
            } else if (url) {
              _log('📸 商品写真でないURLを除外:', url);
            }
          }
        });
      }
    }

    // 方法3: 全picture要素から取得
    if (foundCount === 0) {
      const pictures = document.querySelectorAll('picture img, picture source');
      _log('📸 picture要素から画像検索:', pictures.length, '個');
      pictures.forEach((el, idx) => {
        if (idx < 20) {
          let url = '';
          if (el.tagName === 'SOURCE') {
            url = el.getAttribute('srcset') || '';
            if (url) {
              const match = url.match(/^([^\s]+)/);
              if (match) url = match[1];
            }
          } else {
            const srcset = el.getAttribute('srcset');
            if (srcset) {
              const match = srcset.match(/^([^\s]+)/);
              if (match) url = match[1];
            }
            if (!url) {
              url = el.src || el.getAttribute('src') || '';
            }
          }
          if (_isMercariProductImageUrl(url)) {
            imageUrlArray[idx] = url;
            foundCount++;
          } else if (url) {
            _log('📸 商品写真でないURLを除外:', url);
          }
        }
      });
    }

    // 方法4: og:imageフォールバック
    if (foundCount === 0) {
      const ogImage = document.querySelector('meta[property="og:image"]');
      if (ogImage) {
        const url = ogImage.getAttribute('content');
        _log('📸 og:imageから取得:', url);
        if (_isMercariProductImageUrl(url)) {
          imageUrlArray[0] = url;
          foundCount++;
        } else if (url) {
          _log('📸 商品写真でないURLを除外:', url);
        }
      }
    }

    return imageUrlArray;
  }

  // 画像URLが未取得のまま抽出が完了した場合に再スキャンして埋める（多タブ背景ロード対策）。
  // 同期・DOM読み取りのみ（ネットワークアクセスなし）。埋まったフィールドがあれば true を返す。
  function _mercariRefillImages(extractedData) {
    if (!extractedData) return false;
    if (!_mercariDataMatchesPage(extractedData)) return false; // 現在ページと別の商品のデータには今のDOMの値を書かない
    if (currentSite !== 'mercari' && currentSite !== 'mercari_shop') return false;
    if (_hasAnyImageUrl(extractedData)) return false;

    const imageUrlArray = _mercariGetImageUrls();
    const foundCount = imageUrlArray.filter(u => u).length;
    let filled = false;

    if (foundCount > 0) {
      extractedData.imageUrl = imageUrlArray;
      filled = true;
    }

    if (filled) {
      _log('🔁 _mercariRefillImages: 画像を再取得して補完しました', foundCount);
    }

    return filled;
  }

  // ==========================================
  // メルカリ 出品者評価 取得（多タブ背景ロード対策・visibilitychange再取得で使えるよう関数化。
  // extractMercariProductData と _mercariRefillSellerRating の両方から使用）
  // assistPollMax: フリマアシスト連携のポーリング回数（500ms間隔）。0を渡すとポーリングをスキップする
  // ==========================================
  async function _mercariGetSellerRating({ assistPollMax = 8 } = {}) {
    try {
    _log('[getSellerRating] 評価情報取得開始');

    let good = null;
    let bad = null;
    let normal = null;
    let totalFromSellerLink = null; // seller-linkから取得した合計（フォールバック用）

    // メルカリショップの場合は、ショップ情報セクションから評価数を取得
    const isShop = window.location.pathname.includes('/shops/product/');
    if (isShop) {
      _log('[getSellerRating] メルカリショップモード');

      // 方法0（最優先）: data-testid="shops-information" または "shops-profile-link" から取得
      // 形式: "ショップ名\n\n評価数\n\nメルカリShops"
      const shopsInfoEl = document.querySelector('[data-testid="shops-information"]') ||
                          document.querySelector('[data-testid="shops-profile-link"]');
      if (shopsInfoEl) {
        const shopsText = shopsInfoEl.innerText || '';
        _log('[getSellerRating] shops-information テキスト:', shopsText.substring(0, 100));

        // 改行で分割して評価数を取得（2番目の要素が評価数）
        const lines = shopsText.split('\n').filter(line => line.trim() !== '');
        _log('[getSellerRating] shops-information 行分割:', lines);

        // 2026-12-17 実測: 今は「ショップ名 / 5/5 / 86678 / 優良ショップ」の形。星の行（5/5・4.8/5）を件数と読まないよう飛ばし、
        // 数字だけの行（カンマ可）の最初を評価数にする（以前の「ショップ名 / 評価数 / メルカリShops」の形も同じく読める）
        if (lines.length >= 2) {
          const countLine = lines.slice(1).map(l => l.trim()).find(l => /^\d[\d,]*$/.test(l));
          const reviewCount = countLine ? parseInt(countLine.replace(/,/g, ''), 10) : NaN;
          if (!Number.isNaN(reviewCount) && reviewCount > 0) {
            _log('[getSellerRating] ショップ評価数取得成功:', reviewCount);
            return { reviewCount: String(reviewCount), badRate: '' };
          }
        }
      }

      // 方法1（フォールバック）: ページ全体のテキストから評価数を探す
      const bodyText = document.body.innerText || '';

      // パターン1: 「優良ショップ」の直前にある数字（優良ショップバッジがある場合）
      const excellentShopMatch = bodyText.match(/(?<![\d,\/.])(\d[\d,]*)\s*優良ショップ/); // 6桁以上・カンマ付きでも途中から読まない
      if (excellentShopMatch) {
        const total = parseInt(excellentShopMatch[1].replace(/,/g, ''), 10);
        _log('[getSellerRating] ショップ星評価取得（優良ショップ前）:', total);
        return { reviewCount: String(total), badRate: '' };
      }

      // パターン2: 「メルカリShops」の直前にある数字（優良ショップバッジが無い場合）
      const shopSectionMatch = bodyText.match(/ショップ情報[\s\S]{0,500}メルカリShops/);
      if (shopSectionMatch) {
        const sectionText = shopSectionMatch[0];
        _log('[getSellerRating] ショップ情報セクション:', sectionText.substring(0, 100));

        const shopsMatch = sectionText.match(/(?<![\d,\/.])(\d[\d,]*)\s*メルカリShops/); // 星（5/5）・小数・カンマ付きの途中から読まない
        if (shopsMatch) {
          const total = parseInt(shopsMatch[1].replace(/,/g, ''), 10);
          _log('[getSellerRating] ショップ星評価取得（メルカリShops前）:', total);
          return { reviewCount: String(total), badRate: '' };
        }
      }

      _log('[getSellerRating] ショップ情報セクションが見つかりませんでした');
    }

    // Step 1: seller-linkから合計評価を取得（常に取得可能）
    const sellerLinkEl = document.querySelector('[data-testid="seller-link"]');
    if (sellerLinkEl) {
      let sellerText = sellerLinkEl.innerText || '';
      // とりこみ君自身が挿入した表示（data-us-injected）のテキストは読まない
      sellerLinkEl.querySelectorAll('[data-us-injected]').forEach(n => {
        const t = n.innerText || '';
        if (t) sellerText = sellerText.replace(t, '');
      });
      _log('[getSellerRating] seller-link テキスト:', sellerText.substring(0, 100));

      // 数値を全て抽出（改行や空白で区切られた数値）
      const allNumbers = sellerText.match(/\d+/g);
      _log('[getSellerRating] seller-link 数値一覧:', allNumbers);

      // 改行で分割し、純粋に数字のみの行を探す（セラー名に含まれる数字を避けるため）
      // 3者協議結果: Math.max()フォールバックは誤検出リスクが高いため削除
      const lines = sellerText.split(/\n/).map(line => line.trim()).filter(line => line.length > 0);
      let foundPureNumberLine = false;

      for (const line of lines) {
        // カンマを除去してから数値判定（桁区切り対応: "1,234" → "1234"）
        const normalized = line.replace(/,/g, '');
        if (/^\d+$/.test(normalized) && normalized.length > 0) {
          totalFromSellerLink = parseInt(normalized);
          foundPureNumberLine = true;
          _log('[getSellerRating] seller-link 純粋数値行から合計評価:', totalFromSellerLink);
          break;
        }
      }

      // 純粋数値行が見つからない場合はログ出力して空のまま（フリマアシストに委ねる）
      if (!foundPureNumberLine) {
        console.warn('[getSellerRating] 純粋数値行が見つかりません。innerText:', sellerText.substring(0, 200));
      }

      // 3つ以上の数値がある場合は内訳も取得を試みる
      // totalFromSellerLinkを基準に、それ以降の数値から内訳を探す
      if (allNumbers && allNumbers.length >= 3 && totalFromSellerLink > 0) {
        const nums = allNumbers.map(n => parseInt(n)).filter(n => !Number.isNaN(n));

        // totalFromSellerLinkの位置を見つけ、その後の数値を内訳候補とする
        const totalIndex = nums.indexOf(totalFromSellerLink);
        if (totalIndex !== -1 && nums.length > totalIndex + 2) {
          const goodVal = nums[totalIndex + 1];
          const remaining = nums.slice(totalIndex + 2);

          // 合計 = 良い + 悪い (+ 普通) かどうか検証
          if (remaining.length === 1) {
            const badVal = remaining[0];
            if (Math.abs(totalFromSellerLink - (goodVal + badVal)) <= 1) {
              good = goodVal;
              bad = badVal;
              _log('[getSellerRating] seller-link 解析成功（良い/悪い）:', { total: totalFromSellerLink, good, bad });
            }
          } else if (remaining.length >= 2) {
            const normalVal = remaining[0];
            const badVal = remaining[1];
            if (Math.abs(totalFromSellerLink - (goodVal + normalVal + badVal)) <= 1) {
              good = goodVal;
              normal = normalVal;
              bad = badVal;
              _log('[getSellerRating] seller-link 解析成功（良い/普通/悪い）:', { total: totalFromSellerLink, good, normal, bad });
            } else if (Math.abs(totalFromSellerLink - (goodVal + remaining[0])) <= 1) {
              good = goodVal;
              bad = remaining[0];
              _log('[getSellerRating] seller-link 解析成功（良い/悪い + 余分）:', { total: totalFromSellerLink, good, bad });
            }
          }
        }
      }
    }

    // Step 2-0: ページ内データ（page-data-bridge.js）の評価内訳（フリマアシスト非依存・最優先）
    if (good === null || bad === null) {
      const pageItem = _getMercariPageItem();
      if (pageItem && pageItem.ratings) {
        good = pageItem.ratings.good;
        normal = pageItem.ratings.normal;
        bad = pageItem.ratings.bad;
        _log('[getSellerRating] ページ内データから評価内訳取得:', { good, normal, bad });
      }
    }

    // Step 2: フリマアシスト連携（内訳が未取得の場合のみ）
    if (good === null || bad === null) {
      // フリマアシスト拡張がインストールされているかチェック
      const hasFurimaAssist = document.querySelector('[id*="furima-assist"]');

      if (hasFurimaAssist) {
        // ポーリングで待機（500ms × assistPollMax回）
        _log('[getSellerRating] フリマアシスト検出済み、seller-ratings要素を待機中...');
        const maxAttempts = assistPollMax;
        const interval = 500;

        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          const assistResult = _parseAssistRatings();
          if (assistResult) {
            good = assistResult.good;
            bad = assistResult.bad;
            normal = assistResult.normal;
            _log('[getSellerRating] フリマアシスト取得成功（試行:', attempt + 1, '回目）');
            break;
          }
          if (attempt < maxAttempts - 1) {
            await new Promise(r => setTimeout(r, interval));
          }
        }

        if (good === null && bad === null) {
          _log('[getSellerRating] フリマアシストにseller-ratings要素なし（内訳取得不可）');
        }
      } else {
        _log('[getSellerRating] フリマアシスト未検出、ポーリングスキップ');
      }
    }

    return _calcRatingResult(good, bad, normal, totalFromSellerLink, 'Mercari');
    } catch (e) {
    console.error('[getSellerRating] エラー:', e);
    return { reviewCount: '', badRate: '', ratingChecked: false };
    }
  }

  // 出品者評価（評価件数）が未取得のまま抽出が完了した場合に再スキャンして埋める（多タブ背景ロード対策）。
  // フリマアシスト連携のポーリング（最大4秒）はクリック操作を遅延させないため行わない
  // （reviewCountはseller-link/shops-informationのStep1のみで取得可能なため）。
  async function _mercariRefillSellerRating(extractedData) {
    if (!extractedData) return false;
    if (!_mercariDataMatchesPage(extractedData)) return false; // 現在ページと別の商品のデータには今のDOMの値を書かない
    if (currentSite !== 'mercari' && currentSite !== 'mercari_shop') return false;
    if (extractedData.reviewCount) return false;

    const rating = await _mercariGetSellerRating({ assistPollMax: 0 });
    if (!_mercariDataMatchesPage(extractedData)) return false; // await中に別商品へ遷移していたら書き込まない
    if (rating.ratingChecked) _ratingCheckedMap.set(extractedData, true);
    let filled = false;

    if (!extractedData.reviewCount && rating.reviewCount) {
      extractedData.reviewCount = rating.reviewCount;
      filled = true;
    }
    if (!extractedData.badRate && rating.badRate) {
      extractedData.badRate = rating.badRate;
    }

    if (filled) {
      _log('🔁 _mercariRefillSellerRating: 出品者評価件数を再取得して補完しました', {
        reviewCount: extractedData.reviewCount,
        badRate: extractedData.badRate
      });
    }

    return filled;
  }

  // ==========================================
  // メルカリ 説明文 DOMフォールバック（ld+json に description が無い場合の保険。
  // ハイライト機能（highlightPageElements）で使っているセレクタと同じものを使用し、
  // extractMercariProductData と _mercariRefillDescription の両方から使用）
  // 同期・DOM読み取りのみ（ネットワークアクセスなし）
  // ==========================================
  function _mercariGetDescriptionFromDom() {
    const selectors = [
      '[data-testid="description"]',        // 2026-09-14: 実ページは <p data-testid="description"> のためタグ非依存にする
      'div[data-testid="description"]',
      'pre[data-testid="description"]',
      'div.item-description',
      'pre.item-description__inner',
      'mer-text[class*="description"]',
      'div[class*="ItemDescription"]'
    ];

    for (const selector of selectors) {
      const el = document.querySelector(selector);
      const raw = el ? (el.innerText || el.textContent || '') : '';
      if (raw && raw.trim()) {
        return raw
          .replace(/\r\n/g, ' ')     // Windows改行
          .replace(/\r/g, ' ')        // Mac改行
          .replace(/\n/g, ' ')        // Unix改行
          .replace(/\u2028/g, ' ')    // ラインセパレータ
          .replace(/\u2029/g, ' ')    // パラグラフセパレータ
          .replace(/\t/g, ' ')        // タブ
          .replace(/\s+/g, ' ')       // 連続する空白を1つに
          .trim();                    // 前後の空白を削除
      }
    }

    return '';
  }

  // 説明文が未取得のまま抽出が完了した場合に再スキャンして埋める（多タブ背景ロード対策・
  // ld+jsonにdescriptionが無いページ対策）。埋まった場合 true を返す。
  function _mercariRefillDescription(extractedData) {
    if (!extractedData) return false;
    if (!_mercariDataMatchesPage(extractedData)) return false; // 現在ページと別の商品のデータには今のDOMの値を書かない
    if (currentSite !== 'mercari' && currentSite !== 'mercari_shop') return false;
    if (extractedData.description) return false;

    const description = _mercariGetDescriptionFromDom();
    let filled = false;

    if (description) {
      extractedData.description = description;
      filled = true;
    }

    if (filled) {
      _log('🔁 _mercariRefillDescription: 説明文をDOMから再取得して補完しました', {
        descriptionLength: extractedData.description.length
      });
    }

    return filled;
  }

  // ==========================================
  // メルカリ商品データ抽出
  // ==========================================
  async function extractMercariProductData() {
    _log('=== メルカリデータ抽出開始 ===');

    try {
      // 商品ID（mから始まるコードまたはメルカリショップのID）
      const pageUrl = window.location.href;
      let itemIdMatch = pageUrl.match(/\/item\/([a-zA-Z0-9]+)/);
      if (!itemIdMatch) {
        // メルカリショップのURL: /shops/product/{id}
        itemIdMatch = pageUrl.match(/\/shops\/product\/([a-zA-Z0-9]+)/);
      }
      const itemId = itemIdMatch ? itemIdMatch[1] : '';
      _log('商品ID:', itemId);

      // ld+json を一度だけパースしてキャッシュ（タイトル・説明文で共有）
      let _ldProduct = null;
      try {
        const ldjsonEl = document.querySelector('script[type="application/ld+json"]');
        if (ldjsonEl) {
          const allJson = JSON.parse(ldjsonEl.textContent);
          _ldProduct = allJson['@graph']?.find(item => item['@type'] === 'Product') || allJson['@graph']?.[2] || null;
        }
      } catch (e) { /* パース失敗時はnullのまま */ }

      // メルカリ系サフィックス除去（共通）
      const _cleanMercariSuffix = (str) =>
        str.replace(/\s*(?:by メルカリ|\| メルカリ|- メルカリ)$/, '').trim();

      // タイトル（複数のフォールバックで取得）
      const _getTitle = () => {
        // 1. h1[class*="heading"]（しらべる君でも成功実績あり、最も確実）
        const h1Heading = document.querySelector('h1[class*="heading"]');
        if (h1Heading?.textContent?.trim()) return h1Heading.textContent.trim();
        // 2. data-testid="name"
        const nameEl = document.querySelector('[data-testid="name"]');
        if (nameEl?.textContent?.trim()) return nameEl.textContent.trim();
        // 3. og:title
        const ogTitle = document.querySelector('meta[property="og:title"]')?.content;
        if (ogTitle) {
          const cleaned = _cleanMercariSuffix(ogTitle);
          if (cleaned && cleaned !== 'メルカリ') return cleaned;
        }
        // 4. ld+json の Product.name（キャッシュ済み）
        if (_ldProduct?.name?.trim()) return _ldProduct.name.trim();
        // 5. メインコンテンツ内のh1
        const h1 = document.querySelector('main h1, article h1, [role="main"] h1')
                 || document.querySelector('h1');
        if (h1?.textContent?.trim()) return h1.textContent.trim();
        // 6. titleタグ（従来の方法、最終手段）
        const titleTag = document.querySelector('title')?.textContent || '';
        const cleanedTitle = _cleanMercariSuffix(titleTag);
        if (cleanedTitle && cleanedTitle !== 'メルカリ') return cleanedTitle;
        return '';
      };
      const title = _getTitle().replace(/\t/g, '  ').trim();

      // 価格
      let price = document.querySelector('meta[name="product:price:amount"]')?.content || '';
      if (!price) {
        const priceEl = document.querySelector('[data-testid="price"]') || document.querySelector('[data-testid="product-price"]');
        if (priceEl) {
          price = priceEl.textContent.replace(/[^\d]/g, '');
        }
      }

      // 説明文（ld+json キャッシュを使用）
      let description = '';
      if (_ldProduct?.description) {
        description = _ldProduct.description
          .replace(/\r\n/g, ' ')     // Windows改行
          .replace(/\r/g, ' ')        // Mac改行
          .replace(/\n/g, ' ')        // Unix改行
          .replace(/\u2028/g, ' ')    // ラインセパレータ
          .replace(/\u2029/g, ' ')    // パラグラフセパレータ
          .replace(/\t/g, ' ')        // タブ
          .replace(/\s+/g, ' ')       // 連続する空白を1つに
          .trim();                    // 前後の空白を削除
        _log('📝 説明文をld+jsonから取得しました');
      }
      // ld+jsonにdescriptionが無いページ対策: DOMセレクタから直接取得
      if (!description) {
        description = _mercariGetDescriptionFromDom();
        if (description) {
          _log('📝 説明文をDOMフォールバックから取得しました（ld+json未検出）');
        }
      }

      // 出品者ID（通常のメルカリとメルカリショップ両方に対応）
      let seller = '';

      // 通常のメルカリ: /user/profile/{id}
      let sellerLink = document.querySelector('a[href^="/user/profile/"]');
      if (sellerLink) {
        seller = sellerLink.getAttribute('href')?.split('/').pop() || '';
      }

      // メルカリショップ: /shops/profile/{shop_id} へのリンク
      if (!seller) {
        // パターン1: /shops/profile/{shop_id} へのリンク（最も正確）
        sellerLink = document.querySelector('a[href^="/shops/profile/"]');
        if (sellerLink) {
          const shopPath = sellerLink.getAttribute('href');
          const shopMatch = shopPath?.match(/\/shops\/profile\/([^\/\?]+)/);
          seller = shopMatch ? shopMatch[1] : '';
          _log('✅ メルカリショップID取得 (profile):', seller);
        }
      }

      // メルカリショップ: /shops/{shop_id} へのリンク（予備）
      if (!seller) {
        sellerLink = document.querySelector('a[href^="/shops/"]:not([href*="/product"])');
        if (sellerLink) {
          const shopPath = sellerLink.getAttribute('href');
          const shopMatch = shopPath?.match(/\/shops\/([^\/\?]+)/);
          seller = shopMatch ? shopMatch[1] : '';
          _log('✅ メルカリショップID取得 (shops):', seller);
        }
      }

      // メルカリショップ: data-testidやショップ名からID取得
      if (!seller) {
        // パターン2: ショップ名のリンクやdata-testid
        const shopNameLink = document.querySelector('[data-testid*="shop"] a, [class*="shop"] a[href^="/shops/"]');
        if (shopNameLink) {
          const shopPath = shopNameLink.getAttribute('href');
          const shopMatch = shopPath?.match(/\/shops\/([^\/]+)/);
          seller = shopMatch ? shopMatch[1] : '';
        }
      }

      // メルカリショップ: URLから直接ショップIDを推測（最終手段）
      if (!seller && pageUrl.includes('/shops/product/')) {
        // ショップページへのリンクがない場合、ページ内のすべてのリンクを検索
        const allLinks = document.querySelectorAll('a[href*="/shops/"]');
        for (const link of allLinks) {
          const href = link.getAttribute('href');
          if (href && !href.includes('/product/') && href.match(/\/shops\/([^\/]+)/)) {
            const shopMatch = href.match(/\/shops\/([^\/]+)/);
            seller = shopMatch ? shopMatch[1] : '';
            break;
          }
        }
      }

      // 詳細フィールドを取得（data-testidまたはtableから）
      const pickDetailByLabel = (keys) => {
        for (const k of keys) {
          const el = document.querySelector(`[data-testid="${k}"]`) || document.querySelector(`[data-testid*="${k}"]`);
          if (el) {
            const v = (el.textContent || el.nextElementSibling?.textContent || '').trim();
            if (v) return v;
          }
        }
        const rows = document.querySelectorAll('table tr, .ProductDetail__item, dl');
        for (const tr of Array.from(rows || [])) {
          if (!tr || !tr.querySelector) continue;
          const th = tr.querySelector('th,dt,.ProductDetail__title');
          const td = tr.querySelector('td,dd,.ProductDetail__desc');
          const key = (th ? th.textContent : '').trim();
          const val = (td ? td.textContent : '').trim();
          for (const kk of keys) {
            if (key.includes(kk)) return val;
          }
        }
        return '';
      };

      const condition = pickDetailByLabel(['商品の状態', '商品状態', 'コンディション']);
      const shippingPayer = pickDetailByLabel(['配送料の負担', '送料の負担']);
      const shippingMethod = pickDetailByLabel(['配送方法', '配送の方法']);
      const shipFrom = pickDetailByLabel(['発送元の地域', '発送元']);
      const handlingDays = pickDetailByLabel(['発送までの日数']);

      // 出品日時・更新日時を取得（モジュールレベルの _mercariGetListingDates に集約。
      // 出品日時が未取得のまま抽出完了した際に _mercariRefillDates からも同じロジックで再取得する）
      const dates = _mercariGetListingDates();

      // 出品者の評価情報を取得（モジュールレベルの _mercariGetSellerRating に集約。
      // visibilitychange時の再取得は _mercariRefillSellerRating が同じロジックを使う）
      let rating = await _mercariGetSellerRating();
      // ページ内データで評価内訳が取れている場合（0件の出品者を含む）はDOM描画待ちが不要なのでリトライしない
      const _pageItemNow = _getMercariPageItem();
      const _pageRatingsOk = !!(_pageItemNow && _pageItemNow.ratings);
      if (!rating.reviewCount && !_pageRatingsOk && !window.location.pathname.includes('/shops/product/')) {
        _log('[getSellerRating] 1回目で取得失敗。2秒後にリトライ...');
        await new Promise(r => setTimeout(r, 2000));
        rating = await _mercariGetSellerRating();
        if (rating.reviewCount) {
          _log('[getSellerRating] リトライで取得成功');
        } else {
          _log('[getSellerRating] リトライでも取得失敗');
        }
      }

      // 画像URL（最大20枚、_mercariGetImageUrls に集約。商品写真と確定できるURLだけ採用）
      const imageUrlArray = _mercariGetImageUrls();
      const foundCount = imageUrlArray.filter(u => u).length;

      _log('=== メルカリ抽出結果 ===');
      _log('プラットフォーム: mercari');
      _log('商品ID:', itemId);
      _log('タイトル:', title);
      _log('価格:', price);
      _log('説明:', description.substring(0, 100));
      _log('出品者:', seller);
      _log('画像URL数:', foundCount);
      _log('商品の状態:', condition);
      _log('配送料の負担:', shippingPayer);
      _log('配送方法:', shippingMethod);
      _log('発送元:', shipFrom);
      _log('発送日数:', handlingDays);
      _log('出品日時:', dates.listedFmt);
      _log('更新日時:', dates.updatedFmt);
      _log('評価件数:', rating.reviewCount);
      _log('悪い評価率:', rating.badRate);

      const _mercariData = {
        platform: 'mercari',
        url: itemId, // 商品ID（mから始まるコード）
        price: price,
        name: title,
        description: description,
        seller: seller,
        imageUrl: imageUrlArray, // 配列として返す（20要素）
        condition: condition,
        shippingPayer: shippingPayer,
        shippingMethod: shippingMethod,
        shipFrom: shipFrom,
        handlingDays: handlingDays,
        listedFmt: dates.listedFmt,
        updatedFmt: dates.updatedFmt,
        listedElapsedDays: dates.listedElapsedDays,
        updatedElapsedDays: dates.updatedElapsedDays,
        reviewCount: rating.reviewCount, // 評価件数
        badRate: rating.badRate, // 悪い評価率
        keywords: '' // キーワード検知は別途処理
      };
      _ratingCheckedMap.set(_mercariData, !!rating.ratingChecked);
      return _mercariData;

    } catch (error) {
      console.error('❌ メルカリ抽出エラー:', error);
      return { error: 'データの抽出に失敗しました: ' + error.message };
    }
  }

  // ==========================================
  // ヤフオク商品データ抽出
  // ==========================================
  // ヤフオク: 送料が読めない商品は送信しない（通知文は共通）
  const _YAHOO_SHIPPING_BLOCK_MSG = '送料が読めないため送信できません。送信ボタンを押すと送料の入力画面が出ます（「内容確認」で価格を直して送ることもできます）。';
  function _yahooSendBlocked(data) {
    return !!(data && data.platform === 'yahuoku' && data.shippingUnreadable);
  }

  // ヤフオク: 画面の商品説明（#description 内のシャドウDOM）から全文を読む。読めなければ ''。
  // __NEXT_DATA__ の description は途中で「...」と切れた要約のことがあるため（v1.6.21）。
  function _getYahooFullDescriptionFromDom() {
    const box = document.getElementById('description');
    if (!box) return '';
    const host = Array.from(box.querySelectorAll('*')).find(el => el.shadowRoot);
    const root = host && host.shadowRoot;
    if (!root) return '';
    // 直下に要素に入っていない文字（テキストノード）と <br> が並ぶ作りもあるので childNodes を順に読む
    let out = '';
    for (const node of Array.from(root.childNodes)) {
      if (node.nodeType === 3) { out += node.nodeValue || ''; continue; }
      if (node.nodeType !== 1) continue;
      const tag = (node.tagName || '').toUpperCase();
      if (tag === 'STYLE' || tag === 'SCRIPT' || tag === 'LINK') continue;
      if (tag === 'BR') { out += '\n'; continue; }
      // 2026-11-11: キーワードのハイライト（span/mark）は行内の文字として扱い、改行を足さない
      if ((tag === 'SPAN' || tag === 'MARK')) { out += (node.innerText || node.textContent || ''); continue; }
      out += '\n' + (node.innerText || node.textContent || '') + '\n';
    }
    return out.replace(/\n{3,}/g, '\n\n').trim();
  }

  // ヤフオク: 即決価格と送料から価格を決める（即決あり=即決価格、なし=現在価格）。postageText が null なら送料要素なし
  function _parseYahooPriceAndShipping(itemJson, postageText) {
    const buyNow = Number(itemJson.taxinBidorbuy || itemJson.bidorbuy || 0);
    let base;
    let noBuyNow;
    if (buyNow > 0) {
      base = buyNow;
      noBuyNow = false;
    } else {
      base = Number(itemJson.taxinPrice || itemJson.price || 0);
      noBuyNow = true;
    }
    let shipping = 0;
    let shippingUnreadable = false;
    const text = (postageText == null) ? null : String(postageText).replace(/^\s*送料/, '');
    const amountMatch = (text !== null) ? text.match(/([0-9][0-9,]*)\s*円/) : null;
    if (itemJson.chargeForShipping === 'seller') {
      shipping = 0; // 出品者負担
    } else if (text === null) {
      shippingUnreadable = true; // 送料欄なし
    } else if (amountMatch && text.indexOf('無料') !== -1) {
      shippingUnreadable = true; // 「◯円以上で送料無料」等、金額と無料が混在して判断できない
    } else if (amountMatch) {
      shipping = parseInt(amountMatch[1].replace(/,/g, ''), 10) || 0;
    } else if (/^\s*無料/.test(text)) {
      shipping = 0; // 先頭が「無料」
    } else {
      shippingUnreadable = true;
    }
    return { price: base + shipping, shipping: shipping, noBuyNow: noBuyNow, shippingUnreadable: shippingUnreadable };
  }

  function extractYahooProductData() {
    _log('=== ヤフオクデータ抽出開始 ===');

    try {
      // __NEXT_DATA__ からJSON データを取得
      const dataScript = document.getElementById('__NEXT_DATA__');
      if (!dataScript) {
        console.error('❌ __NEXT_DATA__ が見つかりません');
        return { error: '__NEXT_DATA__ が見つかりませんでした' };
      }

      const jsonData = JSON.parse(dataScript.textContent);
      const itemJson = jsonData.props.pageProps.initialState.item.detail.item;

      _log('📦 itemJson取得成功:', itemJson.auctionId);

      // 商品URL
      const url = window.location.href;

      // 商品ID
      const itemId = itemJson.auctionId;

      // タイトル
      const title = itemJson.title.replace(/\t/g, '  '); // タブを空白に変換

      // 価格（本体価格 + 送料）
      const shippingElement = document.querySelector('div[id="itemPostage"]');
      const _yp = _parseYahooPriceAndShipping(itemJson, shippingElement ? (shippingElement.innerText || '') : null);
      const price = _yp.price;
      const shipping = _yp.shipping;
      const noBuyNow = _yp.noBuyNow;
      const shippingUnreadable = _yp.shippingUnreadable;
      _log('📦 送料:', shipping, '即決なし:', noBuyNow, '送料読めない:', shippingUnreadable);

      // 説明文（description + カテゴリ + コンディション + ブランド）
      // v1.6.21: __NEXT_DATA__ の description は途中で「...」と切れた要約のことがある。
      // 画面の #description 内のシャドウDOMに全文があるので、読めればそちらを優先する。
      const _summaryDesc = String(itemJson.description || ''); // 従来どおり（配列はカンマ区切りの文字列になる）
      let description = _summaryDesc;
      try {
        const _fullDesc = _getYahooFullDescriptionFromDom();
        if (_fullDesc && _fullDesc.length >= _summaryDesc.replace(/\.\.\.\s*$/, '').length) {
          description = _fullDesc;
          _log('📝 説明は画面の全文を使用:', _fullDesc.length, '文字（要約', _summaryDesc.length, '文字）');
        }
      } catch (e) {
        _log('⚠️ 説明の全文取得に失敗（要約を使用）:', e && e.message);
      }

      // カテゴリを追加
      if (itemJson.category && itemJson.category.path) {
        const categoryPath = itemJson.category.path.map(item => item.name).join(' > ');
        description += ` | カテゴリ: ${categoryPath}`;
      }

      // コンディションを追加
      if (itemJson.conditionName) {
        description += ` | コンディション: ${itemJson.conditionName}`;
      }

      // ブランドを追加
      if (itemJson.brand && itemJson.brand.path) {
        const brandPath = itemJson.brand.path.map(item => item.name).join(' > ');
        description += ` | ブランド: ${brandPath}`;
      }

      // §18 (v1.4.9) 全プラットフォーム段落統一
      description = description
        .replace(/\r\n/g, ' ').replace(/\r/g, ' ').replace(/\n/g, ' ')
        .replace(/\u2028/g, ' ').replace(/\u2029/g, ' ')
        .replace(/\t/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      // 出品者ID
      const seller = itemJson.seller?.aucUserId || '';
      const sellerName = itemJson.seller?.displayName || '';

      // 画像URL（最大20枚）
      const imageUrlArray = new Array(20).fill('');
      if (itemJson.img && Array.isArray(itemJson.img)) {
        itemJson.img.forEach((imgObj, idx) => {
          if (idx < 20 && imgObj.image) {
            imageUrlArray[idx] = imgObj.image;
          }
        });
      }

      // 商品の状態
      const condition = itemJson.conditionName || '';

      // 配送料の負担を判定（複数の方法で取得）
      let shippingPayer = '';

      // 方法1: itemJson.shippingFeeから取得
      if (itemJson.shippingFee?.shippingPayer) {
        shippingPayer = itemJson.shippingFee.shippingPayer;
        _log('✅ 配送料の負担（方法1 - shippingFee）:', shippingPayer);
      }

      // 方法1.5: ページ自身のデータ（chargeForShipping: 'seller'=出品者負担 / 'winner'=落札者負担）
      if (!shippingPayer && itemJson.chargeForShipping === 'seller') {
        shippingPayer = '出品者負担';
      } else if (!shippingPayer && itemJson.chargeForShipping === 'winner') {
        shippingPayer = shippingUnreadable ? '落札者負担（送料不明）' : '落札者負担';
      }
      if (shippingPayer) _log('✅ 配送料の負担（方法1.5 - chargeForShipping）:', shippingPayer);

      // 方法2: 送料の有無から判定（送料0円なら出品者負担、それ以外なら落札者負担）。送料が読めない時は使わない
      if (!shippingPayer && shipping !== undefined && !shippingUnreadable) {
        if (shipping === 0) {
          shippingPayer = '出品者負担';
          _log('✅ 配送料の負担（方法2 - 送料0円）:', shippingPayer);
        } else if (shipping > 0) {
          shippingPayer = '落札者負担';
          _log('✅ 配送料の負担（方法2 - 送料あり）:', shippingPayer, '（送料:', shipping, '円）');
        }
      }

      // 方法3: itemJson.isFreeshippingから判定
      if (!shippingPayer && itemJson.isFreeshipping !== undefined) {
        shippingPayer = itemJson.isFreeshipping ? '出品者負担' : '落札者負担';
        _log('✅ 配送料の負担（方法3 - isFreeshipping）:', shippingPayer);
      }

      // 方法4: DOM要素から取得
      if (!shippingPayer) {
        const shippingElement = document.querySelector('span[data-testid="配送料の負担"]') ||
                                document.querySelector('[class*="ShippingFee"]');
        if (shippingElement) {
          const text = shippingElement.textContent.trim();
          if (text.includes('出品者') || text.includes('送料無料')) {
            shippingPayer = '出品者負担';
          } else if (text.includes('落札者') || text.includes('着払い')) {
            shippingPayer = '落札者負担';
          } else {
            shippingPayer = text;
          }
          _log('✅ 配送料の負担（方法4 - DOM要素）:', shippingPayer);
        }
      }

      if (!shippingPayer) {
        _log('⚠️ 配送料の負担を取得できませんでした');
      }

      // 配送方法
      const shippingMethod = itemJson.shipment?.name || itemJson.shipping?.name || '';

      // 発送元の地域
      const shipFrom = itemJson.location?.prefecture || itemJson.seller?.location?.prefecture || '';

      // 発送までの日数
      const handlingDays = itemJson.shipment?.duration || itemJson.shipping?.duration || '';

      // ヤフオク用：終了までの残り日数を計算
      let listedFmt = '';
      let updatedFmt = '';
      let listedElapsedDays = ''; // ヤフオクでは「終了までの残り日数」として使用
      let updatedElapsedDays = ''; // ヤフオクでは使用しない

      _log('📅 ヤフオク - endTime取得:', itemJson.endTime);

      // 終了日時から残り日数を計算
      if (itemJson.endTime) {
        const rawEnd = String(itemJson.endTime).trim();
        let endDate;
        if (/^\d+$/.test(rawEnd)) {
          let timestamp = parseInt(rawEnd, 10);
          _log('📅 endTime変換前:', timestamp);

          // タイムスタンプが秒単位かミリ秒単位かを判定（秒単位なら1000倍）
          if (timestamp < 10000000000) {
            timestamp = timestamp * 1000;
            _log('📅 終了日時を秒→ミリ秒に変換:', timestamp);
          }
          endDate = new Date(timestamp);
        } else {
          // 日付文字列（例: "2026-11-01T21:45:50+09:00" / "2026-11-01 21:45:50"）。
          // 以前は parseInt で先頭の年だけを秒として読み、1970年になっていた。時差なしの表記は JST とみなす
          let iso = rawEnd.replace(' ', 'T');
          if (!/(Z|[+-]\d{2}:?\d{2})$/.test(iso)) iso += '+09:00';
          endDate = new Date(iso);
        }
        _log('📅 endDate:', endDate, 'isValid:', !isNaN(endDate.getTime()));

        if (!isNaN(endDate.getTime())) {
          listedFmt = _formatJST(endDate);

          // 終了までの残り日数を計算（マイナスの場合は終了済み）
          const remainingDays = (endDate - new Date()) / (1000 * 60 * 60 * 24);
          listedElapsedDays = String(remainingDays.toFixed(2));

          _log('📅 オークション終了日:', listedFmt, '残り日数:', listedElapsedDays);
        }
      }

      // 出品者の評価情報を取得
      const getSellerRating = () => {
        _log('[Yahoo getSellerRating] 評価情報取得開始');
        let good = null, bad = null, normal = null;

        // 方法1: フリマアシストから取得
        const assistResult = _parseAssistRatings();
        if (assistResult) {
          ({ good, bad, normal } = assistResult);
          _log('[Yahoo getSellerRating] #furima-assist-seller-ratings経由:', {good, bad, normal});
        }

        // 方法2: itemJsonから評価情報を取得
        if ((good === null || bad === null) && itemJson.seller?.rating) {
          const rating = itemJson.seller.rating;
          if (rating.good != null) good = rating.good;
          if (rating.bad != null) bad = rating.bad;
          if (rating.normal != null) normal = rating.normal;
          // 現行の形: rating.ult.goodPoint / badPoint
          const ult = rating.ult;
          if (ult && ult.goodPoint != null && ult.badPoint != null && (good === null || bad === null)) {
            const g = Number(ult.goodPoint), b = Number(ult.badPoint);
            if (Number.isFinite(g) && Number.isFinite(b)) { good = g; bad = b; }
          }
          _log('[Yahoo getSellerRating] itemJson.seller.rating経由:', {good, bad, normal});
        }

        // 方法3: Rating関連のspan要素から取得
        if (good === null || bad === null) {
          const sellerSection = document.querySelector('[class*="Seller"]');
          const allSpans = document.querySelectorAll('[class*="Rating"] span, [class*="評価"] span');
          const spans = [...allSpans].filter(span => !(sellerSection && sellerSection.contains(span)));

          _log('[Yahoo getSellerRating] span要素検索:', spans.length, '個');
          if (spans.length) {
            const nums = spans
              .map(x => parseInt((x.textContent || '').replace(/[^\d]/g, '')))
              .filter(n => !Number.isNaN(n) && n > 0 && n < 100000);
            _log('[Yahoo getSellerRating] span内の数値:', nums);
            if (nums.length >= 2) {
              good = nums[0];
              bad = nums[1];
              if (nums[2] != null) normal = nums[2];
            }
          }
        }

        // 方法4: テキスト検索
        if (good === null || bad === null) {
          const textResult = _searchRatingText();
          if (textResult) {
            if (textResult.totalOnly) {
              _log('[Yahoo getSellerRating] 評価合計のみ取得:', textResult.totalOnly);
              return { reviewCount: String(textResult.totalOnly), badRate: '' };
            }
            ({ good, bad, normal } = { good: textResult.good ?? good, bad: textResult.bad ?? bad, normal: textResult.normal ?? normal });
            _log('[Yahoo getSellerRating] テキスト検索:', { good, bad, normal });
          }
        }

        return _calcRatingResult(good, bad, normal, 0, 'Yahoo');
      };

      const rating = getSellerRating();

      _log('=== ヤフオク抽出結果 ===');
      _log('プラットフォーム: yahoo');
      _log('商品ID:', itemId);
      _log('タイトル:', title);
      _log('価格:', price, '（本体:', itemJson.taxinPrice || itemJson.price, '+ 送料:', shipping, '）');
      _log('出品者:', seller, '/', sellerName);
      _log('画像URL数:', imageUrlArray.filter(url => url).length);
      _log('商品の状態:', condition);
      _log('配送料の負担:', shippingPayer);
      _log('配送方法:', shippingMethod);
      _log('発送元:', shipFrom);
      _log('発送日数:', handlingDays);
      _log('出品日時:', listedFmt);
      _log('終了日時:', updatedFmt);
      _log('評価件数:', rating.reviewCount);
      _log('悪い評価率:', rating.badRate);

      return {
        platform: 'yahuoku',
        url: itemId, // 商品IDを出力（URLではなく）
        price: String(price),
        name: title,
        description: description,
        seller: seller,
        imageUrl: imageUrlArray, // 配列として返す（20要素）
        condition: condition,
        shippingPayer: shippingPayer,
        shippingMethod: shippingMethod,
        shipFrom: shipFrom,
        handlingDays: handlingDays,
        listedFmt: listedFmt,
        updatedFmt: updatedFmt,
        listedElapsedDays: listedElapsedDays,
        updatedElapsedDays: updatedElapsedDays,
        reviewCount: rating.reviewCount, // 評価件数
        badRate: rating.badRate, // 悪い評価率
        keywords: '', // キーワード検知は別途処理
        noBuyNow: noBuyNow,
        shippingUnreadable: shippingUnreadable
      };

    } catch (error) {
      console.error('❌ ヤフオク抽出エラー:', error);
      return { error: 'データの抽出に失敗しました: ' + error.message };
    }
  }

  // ==========================================
  // PayPayフリマ商品データ抽出
  // ==========================================
  function extractPayPayProductData() {
    _log('=== PayPayフリマデータ抽出開始 ===');

    try {
      // 商品URL
      const url = window.location.href;

      // 商品ID（URLから取得）
      const itemId = location.pathname.split("/").filter(Boolean).pop() || ''; // 末尾の / があっても空にしない

      // ld+jsonから基本データを取得
      // PayPayフリマは ld+json を複数出力する（BreadcrumbList が先・Product が後 等）。
      // 「最初の1つ」ではなく、全 ld+json から @type が Product のものを選ぶ。
      let dataJson = {};
      const ldjsonTags = document.querySelectorAll('script[type="application/ld+json"]');
      for (const tag of ldjsonTags) {
        try {
          const tmpJson = JSON.parse(tag.textContent);
          // 配列なら各要素、そうでなければ単体を候補にする
          const candidates = Array.isArray(tmpJson) ? tmpJson : [tmpJson];
          // @type は文字列のほか配列（例 ["Product","Thing"]）の場合もある
          const product = candidates.find(o => {
            const t = o && o['@type'];
            return Array.isArray(t) ? t.includes('Product') : t === 'Product';
          });
          if (product) {
            dataJson = product;
            _log('📦 ld+json(Product)取得成功');
            break;
          }
        } catch (e) {
          console.warn('⚠️ ld+jsonのパースに失敗しました', e);
        }
      }
      // Product が見つからない場合の保険（旧来動作: 最初の ld+json を使う）
      if (!dataJson || Object.keys(dataJson).length === 0) {
        const firstTag = ldjsonTags[0];
        if (firstTag) {
          try {
            const tmpJson = JSON.parse(firstTag.textContent);
            dataJson = Array.isArray(tmpJson) ? tmpJson[0] : tmpJson;
          } catch (e) { /* 既に警告済み */ }
        }
      }

      // タイトル（ld+json → h1 → og:title の順でフォールバック）
      let title = (dataJson.name || '').replace(/\t/g, '  ');
      if (!title) {
        const h1Text = document.querySelector('h1')?.textContent?.trim() || '';
        if (h1Text) {
          title = h1Text.replace(/\t/g, '  ');
        } else {
          const ogTitle = document.querySelector('meta[property="og:title"]')?.content || '';
          // og:title は末尾に「｜Yahoo!フリマ（旧PayPayフリマ）」が付くため除去
          title = ogTitle.split('｜')[0].trim().replace(/\t/g, '  ');
        }
      }

      // 価格
      const price = String(dataJson.offers?.price || '');

      // 説明文（ld+jsonから）
      let description = (dataJson.description || '')
        .replace(/\r\n/g, ' ')
        .replace(/\r/g, ' ')
        .replace(/\n/g, ' ')
        .replace(/\u2028/g, ' ')
        .replace(/\u2029/g, ' ')
        .replace(/\t/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      // テーブルから詳細情報を取得
      const rows = document.querySelectorAll("table.ItemTable__Component tr");
      _log('📊 テーブル行数:', rows.length);

      // テーブル情報を収集
      let infoFormatted = "";
      const ignoreKeys = [
        "出品日時", "更新日時", "配送の方法", "発送までの日数", "発送元の地域", "商品ID"
      ];

      // 詳細フィールド用の変数
      let condition = '';
      let shippingPayer = '';
      let shippingMethod = '';
      let shipFrom = '';
      let handlingDays = '';
      let listedFmt = '';
      let updatedFmt = '';
      let listedElapsedDays = '';
      let updatedElapsedDays = '';

      rows.forEach(row => {
        if (row.hasAttribute('data-us-injected')) return; // とりこみ君自身が表示用に挿入した行は読まない
        const key = row.querySelector("th span")?.textContent?.trim();
        const valueNode = row.querySelector("td");
        let value = "";

        if (valueNode) {
          // カテゴリのように <a><span>...</span></a> が複数ある場合
          const spanTexts = Array.from(valueNode.querySelectorAll("span, p"))
            .map(el => el.textContent.trim())
            .filter(text => text.length > 0);
          value = spanTexts.join(" > ");
        }
        value = value.replace(/  +/g, '');

        _log('📋 テーブル行:', { key, value });

        if (key && value) {
          if (!ignoreKeys.includes(key)) {
            infoFormatted += `${key}: ${value}; `;
          }

          // フィールドに割り当て（複数のパターンに対応、優先度の高い順に判定）
          if (key === "商品の状態" || key?.includes("状態")) {
            condition = value;
            _log('✅ 商品の状態を設定:', value);
          }

          // 配送料の負担（「配送の方法」より先に判定）
          if (key === "配送料の負担" || key === "送料の負担" || (key?.includes("送料") && key?.includes("負担"))) {
            shippingPayer = value;
            _log('✅ 配送料の負担を設定:', value);
          }

          // 配送方法（配送料の負担と重複しないように判定）
          if ((key === "配送の方法" || key === "配送方法") && !shippingMethod) {
            shippingMethod = value;
            _log('✅ 配送方法を設定:', value);
          }

          if (key === "発送元の地域" || key === "発送元" || key?.includes("発送元")) {
            shipFrom = value;
            _log('✅ 発送元を設定:', value);
          }

          if (key === "発送までの日数" || (key?.includes("発送") && key?.includes("日数"))) {
            handlingDays = value;
            _log('✅ 発送までの日数を設定:', value);
          }

          // 出品日時（"2025/10/01 10:13:50 9時間前 > 9時間前" のような形式）
          if (key === "出品日時") {
            const dateMatch = value.match(/(\d{4}\/\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{1,2}:\d{1,2})/);
            if (dateMatch) {
              const dateStr = dateMatch[1];
              const d = new Date(dateStr.replace(/\//g, '-'));
              if (!isNaN(d)) {
                listedFmt = dateStr;
                listedElapsedDays = _elapsedDays(d);
                _log('📅 出品日時設定:', listedFmt, listedElapsedDays);
              }
            }
          }

          // 更新日時
          if (key === "更新日時") {
            const dateMatch = value.match(/(\d{4}\/\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{1,2}:\d{1,2})/);
            if (dateMatch) {
              const dateStr = dateMatch[1];
              const d = new Date(dateStr.replace(/\//g, '-'));
              if (!isNaN(d)) {
                updatedFmt = dateStr;
                updatedElapsedDays = _elapsedDays(d);
                _log('📅 更新日時設定:', updatedFmt, updatedElapsedDays);
              }
            }
          }
        }
      });

      // 出品日時・更新日時: __NEXT_DATA__（ページ自体が持つJSON。フリマアシスト非依存）を優先。
      // item.id が URL の商品IDと一致した場合のみ採用（SPA遷移後の古いデータ対策）。不一致・失敗時は上のテーブル値（FA経由）を維持
      {
        const pp = _getPayPayPageDates();
        if (pp) {
          if (pp.created) {
            listedFmt = _fmtSlashJST(pp.created);
            listedElapsedDays = _elapsedDays(pp.created);
            _log('📅 出品日時設定（__NEXT_DATA__）:', listedFmt, listedElapsedDays);
          }
          if (pp.updated) {
            updatedFmt = _fmtSlashJST(pp.updated);
            updatedElapsedDays = _elapsedDays(pp.updated);
            _log('📅 更新日時設定（__NEXT_DATA__）:', updatedFmt, updatedElapsedDays);
          }
        }
      }

      infoFormatted = infoFormatted.replace(/[\n\r]+/g, ' ').trim();

      // 説明文にテーブル情報を追加
      if (infoFormatted) {
        description += ' ' + infoFormatted;
      }
      description = description.replace(/\t/g, '  ');

      // 画像URL（最大20枚）
      const imageUrlArray = new Array(20).fill('');
      let imageUrls = [];

      // slick-listから画像を取得
      const slickListNode = document.querySelector("div.slick-list");
      if (slickListNode) {
        imageUrls = Array.from(slickListNode.querySelectorAll("img"))
          .map(img => img.getAttribute("src"))
          .filter(src => src && src.startsWith('http'));
      }

      // フォールバック: ld+jsonのimageを使用
      if (imageUrls.length === 0) {
        const fallbackImage = dataJson?.image;
        if (fallbackImage) {
          imageUrls = Array.isArray(fallbackImage) ? fallbackImage : [fallbackImage];
        }
      }

      // 配列に格納（最大20枚）
      imageUrls.forEach((url, idx) => {
        if (idx < 20) {
          imageUrlArray[idx] = url;
        }
      });

      // 出品者情報
      const sellerAnchor = document.querySelector('a[href*="/user/"]');
      const seller = sellerAnchor?.getAttribute("href")?.split("/").pop() || "";
      const sellerName = document.querySelector('div[class*="UserInfo__Name"]')?.textContent?.trim() || "";

      // 出品者の評価情報を取得
      const getSellerRating = () => {
        _log('[PayPay getSellerRating] 評価情報取得開始');
        let good = null, bad = null, normal = null;

        // 方法0: 出品者リンク内の「（N）」評価件数を直接取得（reviewCountの上書き用）
        // 出品者名(bababobo2003等)の数字を誤取得しないよう、括弧付きの件数のみを対象にする。
        // 早期returnせず最後に件数だけ上書きし、方法1のgood/bad(badRate算出)は温存する
        let reviewCountOverride = null;
        if (sellerAnchor) {
          const countEl = [...sellerAnchor.querySelectorAll('span, div')]
            .find(el => /^[（(]\s*[\d,]+\s*[）)]$/.test((el.textContent || '').trim()));
          if (countEl) {
            const m = (countEl.textContent || '').match(/([\d,]+)/);
            const n = m ? parseInt(m[1].replace(/,/g, ''), 10) : NaN;
            if (!Number.isNaN(n)) {
              reviewCountOverride = String(n);
              _log('[PayPay getSellerRating] 出品者リンク内（N）から評価件数取得:', n);
            }
          }
        }

        // 方法1: フリマアシストから取得
        // フリマアシストの表示は商品IDを照合できず前の商品のままのことがあるので、画面内の移動後はID一致の評価があれば使わない
        const hasIdRating = _ppNavigated && (() => {
          if (_getPayPayBridgeItem()?.rating) return true;
          try {
            const it = JSON.parse(document.getElementById('__NEXT_DATA__').textContent)?.props?.initialState?.itemsState?.items?.item;
            return it?.id === _paypayItemId(location.pathname) && it.seller?.rating?.total != null && it.seller.rating.goodRatio != null;
          } catch (e) { return false; }
        })();
        const assistResult = hasIdRating ? null : _parseAssistRatings();
        if (assistResult) {
          ({ good, bad, normal } = assistResult);
          _log('[PayPay getSellerRating] #furima-assist-seller-ratings経由:', {good, bad, normal});
        }

        // 方法1.5: ページ自身のデータ（__NEXT_DATA__ の seller.rating = {total, goodRatio}）。
        // 商品ページには良い/悪いの内訳がないため、悪い評価率は 100 − 良い評価の割合（整数%）で近似する。
        // item.id が URL の商品IDと一致した場合だけ採用（画面内遷移後の古いデータ対策）
        if (good === null || bad === null) {
          try {
            const nextEl = document.getElementById('__NEXT_DATA__');
            const nextItem = nextEl ? JSON.parse(nextEl.textContent)?.props?.initialState?.itemsState?.items?.item : null;
            const urlIdM = location.pathname.match(/\/item\/([0-9a-zA-Z]+)/);
            let pr = (nextItem && urlIdM && nextItem.id === urlIdM[1]) ? nextItem.seller?.rating : null;
            if (!pr || pr.total == null || pr.goodRatio == null) pr = _getPayPayBridgeItem()?.rating; // 画面内の移動後（ID一致のみ）
            if (pr && pr.total != null && pr.goodRatio != null) {
              const total = Number(pr.total), ratio = Number(pr.goodRatio);
              if (Number.isFinite(total) && Number.isFinite(ratio) && total >= 0 && ratio >= 0 && ratio <= 100) {
                const res = {
                  reviewCount: reviewCountOverride !== null ? reviewCountOverride : String(total),
                  badRate: total > 0 ? (100 - ratio).toFixed(2) + '%' : ''
                };
                _log('[PayPay getSellerRating] __NEXT_DATA__ seller.rating経由:', { total, goodRatio: ratio, res });
                return res;
              }
            }
          } catch (e) { /* 取れなければ従来の方法へ */ }
        }

        // 方法2: Rating関連のspan要素から取得
        if (good === null || bad === null) {
          const sellerSection = document.querySelector('[class*="UserInfo"]') ||
                                document.querySelector('[class*="Seller"]');
          const allSpans = document.querySelectorAll('[class*="Rating"] span, [class*="評価"] span, [class*="rating"] span');
          const spans = [...allSpans].filter(span => !(sellerSection && sellerSection.contains(span)));

          _log('[PayPay getSellerRating] span要素検索:', spans.length, '個（出品者セクション除外後）');
          if (spans.length) {
            const nums = spans
              .map(x => parseInt((x.textContent || '').replace(/[^\d]/g, '')))
              .filter(n => !Number.isNaN(n) && n > 0 && n < 100000);
            _log('[PayPay getSellerRating] span内の数値:', nums);
            if (nums.length >= 2) {
              good = nums[0];
              bad = nums[1];
              if (nums[2] != null) normal = nums[2];
            }
          }
        }

        // 方法3: テキスト検索
        if (good === null || bad === null) {
          const textResult = _searchRatingText();
          if (textResult) {
            if (textResult.totalOnly) {
              _log('[PayPay getSellerRating] 評価合計のみ取得:', textResult.totalOnly);
              return { reviewCount: reviewCountOverride !== null ? reviewCountOverride : String(textResult.totalOnly), badRate: '' };
            }
            ({ good, bad, normal } = { good: textResult.good ?? good, bad: textResult.bad ?? bad, normal: textResult.normal ?? normal });
            _log('[PayPay getSellerRating] テキスト検索:', { good, bad, normal });
          }
        }

        const result = _calcRatingResult(good, bad, normal, 0, 'PayPay');
        // 方法0で確実な件数が取れていれば、reviewCountだけ上書き（badRateは通常経路の算出を維持）
        if (reviewCountOverride !== null) result.reviewCount = reviewCountOverride;
        return result;
      };

      const rating = getSellerRating();

      _log('=== PayPayフリマ抽出結果 ===');
      _log('プラットフォーム: paypay');
      _log('商品ID:', itemId);
      _log('タイトル:', title);
      _log('価格:', price);
      _log('出品者:', seller, '/', sellerName);
      _log('画像URL数:', imageUrlArray.filter(url => url).length);
      _log('商品の状態:', condition);
      _log('配送料の負担:', shippingPayer);
      _log('配送方法:', shippingMethod);
      _log('発送元:', shipFrom);
      _log('発送日数:', handlingDays);
      _log('評価件数:', rating.reviewCount);
      _log('悪い評価率:', rating.badRate);

      return {
        platform: 'paypayfurima',
        url: itemId, // 商品IDを出力（URLではなく）
        price: price,
        name: title,
        description: description,
        seller: seller,
        imageUrl: imageUrlArray, // 配列として返す（20要素）
        condition: condition,
        shippingPayer: shippingPayer,
        shippingMethod: shippingMethod,
        shipFrom: shipFrom,
        handlingDays: handlingDays,
        listedFmt: listedFmt,
        updatedFmt: updatedFmt,
        listedElapsedDays: listedElapsedDays,
        updatedElapsedDays: updatedElapsedDays,
        reviewCount: rating.reviewCount, // 評価件数
        badRate: rating.badRate, // 悪い評価率
        keywords: '' // キーワード検知は別途処理
      };

    } catch (error) {
      console.error('❌ PayPayフリマ抽出エラー:', error);
      return { error: 'データの抽出に失敗しました: ' + error.message };
    }
  }

  // ==========================================
  // ラクマ商品データ抽出
  // ==========================================
  function extractFrilProductData() {
    _log('=== ラクマデータ抽出開始 ===');

    try {
      // 商品ID（URLの最後の部分、複数の形式に対応）
      let itemId = location.pathname.split("/").filter(p => p).pop(); // 空要素を除外

      // URLパラメータからも取得を試みる（フォールバック）
      if (!itemId || itemId.length < 5) {
        const match = location.pathname.match(/\/item\/([a-zA-Z0-9]+)/);
        if (match) itemId = match[1];
      }

      _log('📦 商品ID:', itemId);
      _log('📦 現在のURL:', location.href);

      // ld+jsonから基本データを取得
      let itemJson = {};
      const ldjson = document.querySelector('script[type="application/ld+json"]');

      if (ldjson) {
        try {
          itemJson = JSON.parse(ldjson.textContent);
          _log('📦 ld+json取得成功:', itemJson);
        } catch (e) {
          console.warn('⚠️ ld+jsonのパースに失敗しました', e);
        }
      }

      // タイトル（ld+jsonまたはDOMから取得）
      let title = (itemJson.name || '').replace(/\t/g, '  ');
      if (!title) {
        // DOMから取得（フォールバック）
        const titleElem = document.querySelector('h1.item-name, h1[class*="item"], h1[class*="title"], h1');
        title = (titleElem?.textContent || '').trim().replace(/\t/g, '  ');
        _log('📦 タイトル（DOM）:', title);
      }

      // 価格（ld+jsonまたはDOMから取得）
      let price = String(itemJson.offers?.price || '');
      if (!price) {
        // DOMから取得（フォールバック）
        const priceElem = document.querySelector('.item-price, [class*="price"]');
        if (priceElem) {
          price = priceElem.textContent.replace(/[^\d]/g, '');
          _log('📦 価格（DOM）:', price);
        }
      }

      // 説明文
      let description = (itemJson.description || '')
        .replace(/\r\n/g, ' ')
        .replace(/\r/g, ' ')
        .replace(/\n/g, ' ')
        .replace(/\u2028/g, ' ')
        .replace(/\u2029/g, ' ')
        .replace(/\t/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      // 出品日時・更新日時をld+jsonから取得（方法1）
      let listedFmt = '';
      let listedElapsedDays = '';
      let updatedFmt = '';
      let updatedElapsedDays = '';

      // ld+jsonからdatePublished, dateModifiedを取得
      if (itemJson.datePublished) {
        const d = new Date(itemJson.datePublished);
        if (!isNaN(d)) {
          listedFmt = _formatJST(d);
          listedElapsedDays = _elapsedDays(d);
          _log('📅 出品日時設定（ld+json）:', listedFmt, listedElapsedDays);
        }
      }

      if (itemJson.dateModified) {
        const d = new Date(itemJson.dateModified);
        if (!isNaN(d)) {
          updatedFmt = _formatJST(d);
          updatedElapsedDays = _elapsedDays(d);
          _log('📅 更新日時設定（ld+json）:', updatedFmt, updatedElapsedDays);
        }
      }

      // DOMから直接日時を取得（方法2 - ld+jsonで取れなかった場合）
      if (!listedFmt || !updatedFmt) {
        _log('🔍 DOMから日時を探索開始...');

        // 方法2-1: data-*属性から取得
        const createdAtElem = document.querySelector('[data-created-at], [data-listing-date]');
        if (createdAtElem && !listedFmt) {
          const dateStr = createdAtElem.getAttribute('data-created-at') || createdAtElem.getAttribute('data-listing-date');
          if (dateStr) {
            const d = new Date(dateStr);
            if (!isNaN(d)) {
              listedFmt = _formatJST(d);
              listedElapsedDays = _elapsedDays(d);
              _log('📅 出品日時設定（data-*）:', listedFmt);
            }
          }
        }

        // 方法2-2: 全てのテキストから日時パターンを探す
        if (!listedFmt || !updatedFmt) {
          const allText = document.body.innerText;

          // 「出品日時: 2025/10/28 10:27:08」のようなパターンを探す
          const listedMatch = allText.match(/出品日時[：:\s]*(\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}\s+\d{1,2}:\d{1,2}:\d{1,2})/);
          if (listedMatch && !listedFmt) {
            const dateStr = listedMatch[1].replace(/\//g, '-');
            const d = new Date(dateStr);
            if (!isNaN(d)) {
              listedFmt = _formatJST(d);
              listedElapsedDays = _elapsedDays(d);
              _log('📅 出品日時設定（テキストパターン）:', listedFmt);
            }
          }

          // 「更新日時: 2025/10/28 20:19:10」のようなパターンを探す
          const updatedMatch = allText.match(/更新日時[：:\s]*(\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}\s+\d{1,2}:\d{1,2}:\d{1,2})/);
          if (updatedMatch && !updatedFmt) {
            const dateStr = updatedMatch[1].replace(/\//g, '-');
            const d = new Date(dateStr);
            if (!isNaN(d)) {
              updatedFmt = _formatJST(d);
              updatedElapsedDays = _elapsedDays(d);
              _log('📅 更新日時設定（テキストパターン）:', updatedFmt);
            }
          }
        }
      }

      // 商品の詳細情報をテーブルから取得
      const infoRows = document.querySelectorAll('.item__details tr');
      let allInfoFormatted = '';
      _log('📊 詳細テーブル行数:', infoRows.length);

      // 詳細フィールド用の変数
      let condition = '';
      let shippingPayer = '';
      let shippingMethod = '';
      let shipFrom = '';
      let handlingDays = '';

      infoRows.forEach(row => {
        if (row.hasAttribute('data-us-injected')) return; // とりこみ君自身が表示用に挿入した行は読まない
        const key = row.querySelector('th')?.textContent?.trim();
        const value = row.querySelector('td')?.textContent?.trim().replace(/  +/g, '');
        _log('📋 詳細行:', { key, value });

        if (key && value) {
          allInfoFormatted += `${key}: ${value}; `;

          _log('🔍 キー比較:', {
            key,
            includes出品: key?.includes('出品'),
            includes更新: key?.includes('更新'),
            value
          });

          // フィールドに割り当て
          if (key === '商品の状態' || key?.includes('状態')) {
            condition = value;
            _log('✅ 商品の状態を設定:', value);
          }
          if (key === '配送料の負担' || key === '送料の負担' || key?.includes('送料')) {
            shippingPayer = value;
            _log('✅ 配送料の負担を設定:', value);
          }
          if (key === '配送方法' || key === '配送の方法') {
            shippingMethod = value;
            _log('✅ 配送方法を設定:', value);
          }
          if (key === '発送元の地域' || key === '発送元') {
            shipFrom = value;
            _log('✅ 発送元を設定:', value);
          }
          if (key === '発送日の目安' || key?.includes('発送') && key?.includes('日')) {
            handlingDays = value;
            _log('✅ 発送日数を設定:', value);
          }

          // 出品日時（方法3 - テーブルから取得、まだ設定されていない場合のみ）
          if (!listedFmt && key?.includes('出品')) {
            // 「10時間前」などの相対時間を含むテキストから絶対日時を抽出
            const dateMatch = value.match(/(\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}\s+\d{1,2}:\d{1,2}:\d{1,2})/);
            if (dateMatch) {
              const dateStr = dateMatch[1].replace(/\//g, '-');
              const d = new Date(dateStr);
              if (!isNaN(d)) {
                listedFmt = _formatJST(d);
                listedElapsedDays = _elapsedDays(d);
                _log('📅 出品日時設定（テーブル）:', listedFmt, listedElapsedDays);
              }
            } else {
              // 相対時間のみの場合はパース試行
              const d = new Date(value);
              if (!isNaN(d)) {
                listedFmt = _formatJST(d);
                listedElapsedDays = _elapsedDays(d);
                _log('📅 出品日時設定（テーブル・直接パース）:', listedFmt, listedElapsedDays);
              }
            }
          }

          // 更新日時（方法3 - テーブルから取得、まだ設定されていない場合のみ）
          if (!updatedFmt && key?.includes('更新')) {
            // 「14分前」などの相対時間を含むテキストから絶対日時を抽出
            const dateMatch = value.match(/(\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}\s+\d{1,2}:\d{1,2}:\d{1,2})/);
            if (dateMatch) {
              const dateStr = dateMatch[1].replace(/\//g, '-');
              const d = new Date(dateStr);
              if (!isNaN(d)) {
                updatedFmt = _formatJST(d);
                updatedElapsedDays = _elapsedDays(d);
                _log('📅 更新日時設定（テーブル）:', updatedFmt, updatedElapsedDays);
              }
            } else {
              // 相対時間のみの場合はパース試行
              const d = new Date(value);
              if (!isNaN(d)) {
                updatedFmt = _formatJST(d);
                updatedElapsedDays = _elapsedDays(d);
                _log('📅 更新日時設定（テーブル・直接パース）:', updatedFmt, updatedElapsedDays);
              }
            }
          }
        }
      });

      // 出品日時が取れていない場合（フリマアシスト無し）: ページ内の計測JSONにある
      // "elapsed_time_from_exhibit"（出品からの経過時間・整数）から概算する（_getFrilEstimatedListedDate）。更新日時は取得不可のため空のまま。
      if (!listedFmt) {
        const est = _getFrilEstimatedListedDate();
        if (est) {
          listedFmt = _formatJST(est);
          listedElapsedDays = _elapsedDays(est);
          _log('📅 出品日時設定（経過時間からの概算）:', listedFmt, listedElapsedDays);
        }
      }

      // 説明文にテーブル情報を追加
      if (allInfoFormatted) {
        description += ' ' + allInfoFormatted.replace(/\t/g, '  ');
      }

      // 出品者ID
      let seller = '';
      const shopLink = document.querySelector('a.shop_link');
      if (shopLink) {
        const href = shopLink.getAttribute('href');
        const match = href?.match(/\/shop\/([a-z0-9]+)/i);
        seller = match ? match[1] : '';
      }
      const sellerName = document.querySelector('p.header-shopinfo__user-name')?.textContent?.trim() || '';

      // 画像URL（最大20枚、#photoFrameから取得）
      const imageUrlArray = new Array(20).fill('');
      let foundCount = 0;

      const photoFrame = document.querySelector('#photoFrame');
      if (photoFrame) {
        const images = photoFrame.querySelectorAll('img');
        _log('📸 #photoFrameから画像検索:', images.length, '個');
        images.forEach((img, idx) => {
          if (idx < 20) {
            const url = img.getAttribute('src') || img.src || '';
            if (url && url.startsWith('http')) {
              imageUrlArray[idx] = url;
              foundCount++;
            }
          }
        });
      }

      // og:imageフォールバック
      if (foundCount === 0) {
        const ogImage = document.querySelector('meta[property="og:image"]');
        if (ogImage) {
          const url = ogImage.getAttribute('content');
          _log('📸 og:imageから取得:', url);
          if (url && url.startsWith('http')) {
            imageUrlArray[0] = url;
            foundCount++;
          }
        }
      }

      // 出品者の評価情報を取得
      const getSellerRating = () => {
        _log('[Rakuma getSellerRating] 評価情報取得開始');
        let good = null, bad = null, normal = null;

        // 方法0: ラクマ標準の「取引の評価」ブロック（.review-list 内の sun/cloud/rain アイコン＋隣の<span>）。フリマアシスト非依存。
        // ページ内に1つだけ（本商品の出品者ヘッダー内）。フリマアシストが挿入した .flea-assist-ratings 内は除外
        const readNativeCount = (cls) => {
          const icon = Array.from(document.querySelectorAll('.review-list .' + cls)).find(el => !el.closest('.flea-assist-ratings'));
          if (!icon) return null;
          const sp = icon.parentElement?.querySelector('span');
          const n = parseInt((sp?.textContent || '').replace(/[^\d]/g, ''), 10);
          return Number.isNaN(n) ? null : n;
        };
        const nGood = readNativeCount('icon_review_sun');
        const nNormal = readNativeCount('icon_review_cloud');
        const nBad = readNativeCount('icon_review_rain');
        if (nGood !== null && nNormal !== null && nBad !== null) {
          good = nGood; normal = nNormal; bad = nBad;
          _log('[Rakuma getSellerRating] 標準の取引の評価ブロック経由:', {good, bad, normal});
        }

        // 方法1: フリマアシストから取得
        if (good === null || bad === null) {
          const assistResult = _parseAssistRatings();
          if (assistResult) {
            ({ good, bad, normal } = assistResult);
            _log('[Rakuma getSellerRating] #furima-assist-seller-ratings経由:', {good, bad, normal});
          }
        }

        // 方法2: .flea-assist-ratingsから取得
        if (good === null || bad === null) {
          const sun = document.querySelector('.flea-assist-ratings .icon_review_sun');
          const cloud = document.querySelector('.flea-assist-ratings .icon_review_cloud');
          const rain = document.querySelector('.flea-assist-ratings .icon_review_rain');

          if (sun && sun.nextSibling && sun.nextSibling.nodeType === 3) {
            good = parseInt(sun.nextSibling.textContent.trim());
          }
          if (cloud && cloud.nextSibling && cloud.nextSibling.nodeType === 3) {
            normal = parseInt(cloud.nextSibling.textContent.trim());
          }
          if (rain && rain.nextSibling && rain.nextSibling.nodeType === 3) {
            bad = parseInt(rain.nextSibling.textContent.trim());
          }
          _log('[Rakuma getSellerRating] .flea-assist-ratings経由:', {good, bad, normal});
        }

        // 方法3: テキスト検索
        if (good === null || bad === null) {
          const textResult = _searchRatingText();
          if (textResult) {
            if (textResult.totalOnly) {
              _log('[Rakuma getSellerRating] 評価合計のみ取得:', textResult.totalOnly);
              return { reviewCount: String(textResult.totalOnly), badRate: '' };
            }
            ({ good, bad, normal } = { good: textResult.good ?? good, bad: textResult.bad ?? bad, normal: textResult.normal ?? normal });
            _log('[Rakuma getSellerRating] テキスト検索:', { good, bad, normal });
          }
        }

        return _calcRatingResult(good, bad, normal, 0, 'Rakuma');
      };

      const rating = getSellerRating();

      // 最低限の検証（商品IDは必須）
      if (!itemId) {
        console.error('❌ 商品IDが取得できませんでした');
        return { error: 'ラクマの商品IDを取得できませんでした' };
      }

      _log('=== ラクマ抽出結果 ===');
      _log('プラットフォーム: rakuma');
      _log('商品ID:', itemId);
      _log('タイトル:', title);
      _log('価格:', price);
      _log('出品者:', seller, '/', sellerName);
      _log('画像URL数:', foundCount);
      _log('商品の状態:', condition);
      _log('配送料の負担:', shippingPayer);
      _log('配送方法:', shippingMethod);
      _log('発送元:', shipFrom);
      _log('発送日数:', handlingDays);
      _log('出品日時:', listedFmt);
      _log('更新日時:', updatedFmt);
      _log('評価件数:', rating.reviewCount);
      _log('悪い評価率:', rating.badRate);

      return {
        platform: 'rakuma',
        url: itemId, // 商品IDを出力（URLではなく）
        price: price,
        name: title,
        description: description,
        seller: seller,
        imageUrl: imageUrlArray, // 配列として返す（20要素）
        condition: condition,
        shippingPayer: shippingPayer,
        shippingMethod: shippingMethod,
        shipFrom: shipFrom,
        handlingDays: handlingDays,
        listedFmt: listedFmt,
        updatedFmt: updatedFmt,
        listedElapsedDays: listedElapsedDays,
        updatedElapsedDays: updatedElapsedDays,
        reviewCount: rating.reviewCount, // 評価件数
        badRate: rating.badRate, // 悪い評価率
        keywords: '' // キーワード検知は別途処理
      };

    } catch (error) {
      console.error('❌ ラクマ抽出エラー:', error);
      return { error: 'データの抽出に失敗しました: ' + error.message };
    }
  }

  // ==========================================
  // ハードオフ商品データ抽出
  // ==========================================
  function extractHardoffProductData() {
    _log('=== Hardoffデータ抽出開始 ===');

    try {
      const pageUrl = window.location.href;
      const productId = (window.location.pathname.match(/\/product\/(\d+)\/?/) || [])[1] || '';

      const jsonLdObjects = Array.from(document.querySelectorAll('script[type="application/ld+json"]'))
        .flatMap(el => {
          try {
            const parsed = JSON.parse(el.textContent);
            if (Array.isArray(parsed)) {
              return parsed;
            }
            if (parsed && Array.isArray(parsed['@graph'])) {
              return [parsed, ...parsed['@graph']];
            }
            return parsed ? [parsed] : [];
          } catch (e) {
            return [];
          }
        })
        .filter(Boolean);

      const productJsonLd = jsonLdObjects.find(obj => {
        const type = obj?.['@type'];
        return type === 'Product' || (Array.isArray(type) && type.includes('Product'));
      }) || null;

      const ogTitle = document.querySelector('meta[property="og:title"]')?.content?.trim() || '';
      const ogTitleParts = ogTitle.split('|').map(part => part.trim()).filter(Boolean);

      let name = getTextBySelectors([
        '.product-detail-name > h1',
        '.product-detail-name h1',
        '.product-detail-info h1'
      ]) || (typeof productJsonLd?.name === 'string' ? productJsonLd.name.trim() : '');

      if (!name) {
        name = ogTitleParts[1] || '';
      }

      const priceText = getTextBySelectors([
        '.product-detail-price__main'
      ]);

      let price = extractNumber(priceText);

      if (!price) {
        for (const script of Array.from(document.scripts)) {
          const scriptText = script.textContent || '';
          if (!scriptText.includes('view_item')) continue;

          const viewItemMatch = scriptText.match(/gtag\((['"])event\1,\s*(['"])view_item\2,\s*\{[\s\S]*?\bvalue["']?\s*:\s*(\d+)/);
          if (viewItemMatch?.[3]) {
            price = parseInt(viewItemMatch[3], 10);
            _log('✅ view_itemから価格を取得:', price);
            break;
          }
        }
      }

      const detailRows = Array.from(document.querySelectorAll('#panel1 tr'))
        .map(row => {
          const th = row.querySelector('th')?.innerText?.replace(/\s+/g, ' ').trim() || '';
          const td = row.querySelector('td')?.innerText?.replace(/\s+/g, ' ').trim() || '';
          return { th, td };
        })
        .filter(row => row.th && row.td);

      const findDetailValues = (label) => detailRows
        .filter(row => row.th.includes(label))
        .map(row => row.td)
        .filter(Boolean);

      const uniqueValues = (values) => values.filter((value, index, array) => value && array.indexOf(value) === index);

      const brand = (typeof productJsonLd?.brand?.name === 'string' ? productJsonLd.brand.name.trim() : '')
        || (typeof productJsonLd?.brand === 'string' ? productJsonLd.brand.trim() : '')
        || getTextBySelectors(['.product-detail-cate-name'])
        || ogTitleParts[0]
        || '';

      const modelText = findDetailValues('型番')[0]
        || (getTextBySelectors(['.product-detail-num']).match(/型番[：:]\s*(.+)$/)?.[1] || '').trim();

      const itemConditionUrl = productJsonLd?.offers?.itemCondition || '';
      const condition = /UsedCondition/.test(itemConditionUrl) ? '中古' : '';

      const rankAlt = document.querySelector('.product-detail-price__rank img')?.alt?.trim() || '';
      const rank = (rankAlt.match(/[A-Z]\s*RANK/i)?.[0] || rankAlt).replace(/\s+/g, ' ').trim();

      const storeSummary = getTextBySelectors([
        '.product-detail-postage-store__all'
      ]);
      const storeAddress = getTextBySelectors([
        '.product-detail-store__address'
      ]);

      let seller = getTextBySelectors([
        '.product-detail-store__name'
      ]) || (typeof productJsonLd?.offers?.seller?.name === 'string' ? productJsonLd.offers.seller.name.trim() : '');

      if (!seller && storeSummary) {
        seller = storeSummary.split('/').map(part => part.trim()).filter(Boolean)[0] || '';
      }

      let prefecture = '';
      if (storeSummary.includes('/')) {
        prefecture = storeSummary.split('/').map(part => part.trim()).filter(Boolean)[1] || '';
      }
      if (!prefecture && storeAddress) {
        prefecture = storeAddress.match(/(東京都|北海道|(?:京都|大阪)府|.{2,3}県)/)?.[1] || '';
      }

      const featureNotes = uniqueValues(findDetailValues('特徴・備考'));
      const captionNotes = uniqueValues(
        Array.from(document.querySelectorAll('.product-detail-images-main__text'))
          .map(el => el.innerText?.replace(/\s+/g, ' ').trim() || '')
          .filter(Boolean)
      );

      const otherDetailLines = detailRows
        .filter(row => !row.th.includes('特徴・備考') && !row.th.includes('型番'))
        .map(row => `${row.th}: ${row.td}`);

      const descriptionLines = [];
      const descriptionSet = new Set();
      const addDescriptionLine = (line) => {
        if (!line) return;
        const normalized = line.trim();
        if (!normalized || descriptionSet.has(normalized)) return;
        descriptionSet.add(normalized);
        descriptionLines.push(normalized);
      };

      addDescriptionLine(brand ? `ブランド: ${brand}` : '');
      addDescriptionLine(modelText ? `型番: ${modelText}` : '');
      addDescriptionLine(condition ? `状態: ${condition}` : '');
      addDescriptionLine(rank ? `ランク: ${rank}` : '');
      addDescriptionLine(seller && prefecture ? `店舗: ${seller} / ${prefecture}` : seller ? `店舗: ${seller}` : '');
      addDescriptionLine(featureNotes.length ? `特徴・備考: ${featureNotes.join(' / ')}` : '');
      addDescriptionLine(captionNotes.length ? `画像キャプション: ${captionNotes.join(' / ')}` : '');
      otherDetailLines.forEach(addDescriptionLine);

      const imageUrls = [];
      const imageUrlSet = new Set();
      const normalizeImageUrl = (candidate) => {
        if (typeof candidate !== 'string') return '';
        const trimmed = candidate.trim();
        if (!trimmed) return '';

        try {
          return new URL(trimmed, pageUrl).toString().replace(/,/g, '%2C');
        } catch (e) {
          return '';
        }
      };
      const addImageUrl = (candidate) => {
        const normalizedUrl = normalizeImageUrl(candidate);
        if (!/^https?:/i.test(normalizedUrl) || imageUrlSet.has(normalizedUrl)) return;

        imageUrlSet.add(normalizedUrl);
        imageUrls.push(normalizedUrl);
      };

      Array.from(document.querySelectorAll('.product-detail-images-main__image img, .product-detail-images-wrapper img'))
        .forEach(img => {
          [
            img.currentSrc,
            img.src,
            img.getAttribute('src'),
            img.getAttribute('data-src'),
            img.getAttribute('data-original')
          ].forEach(addImageUrl);
        });

      const jsonLdImagesRaw = Array.isArray(productJsonLd?.image)
        ? productJsonLd.image
        : (productJsonLd?.image ? [productJsonLd.image] : []);
      jsonLdImagesRaw.forEach(image => {
        if (typeof image === 'string') {
          addImageUrl(image);
          return;
        }
        if (image && typeof image === 'object') {
          addImageUrl(image.url || image.contentUrl || '');
        }
      });
      addImageUrl(document.querySelector('meta[property="og:image"]')?.content || '');

      const imageUrl = imageUrls.join(',');
      // §18 (v1.4.9) 全プラットフォーム段落統一
      const description = descriptionLines.join(' | ')
        .replace(/\r\n/g, ' ').replace(/\r/g, ' ').replace(/\n/g, ' ')
        .replace(/\u2028/g, ' ').replace(/\u2029/g, ' ')
        .replace(/\t/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      _log('=== Hardoff抽出結果 ===');
      _log('商品名:', name);
      _log('価格:', price);
      _log('出品者:', seller);
      _log('説明行数:', descriptionLines.length);
      _log('画像URL数:', imageUrls.length);

      if (!name || name.trim() === '') {
        return { error: '商品名が取得できませんでした。' };
      }
      if (!price || price === 0) {
        return {
          error: '価格が取得できませんでした。\n\n取得できたデータ:\n商品名: ' + name
        };
      }

      // ハードオフ送料の決定: ページ表示があればそちら、なければ設定値
      const shippingInfo = readHardoffShippingFromPage(settings);

      return {
        platform: 'hardoff',
        url: productId,
        price: price,
        name: name,
        description: description || '商品詳細なし',
        seller: seller || '出品者情報なし',
        imageUrl: imageUrl || '',
        shipping: shippingInfo.shipping,
        shippingSource: shippingInfo.source,
        total: price + shippingInfo.shipping
      };
    } catch (error) {
      console.error('❌ Hardoff抽出エラー:', error);
      return { error: 'データの抽出に失敗しました: ' + error.message };
    }
  }

  // ==========================================
  // AI 翻訳呼び出し（background.js 経由で OpenAI Responses API へ）
  // ==========================================
  async function callAiTranslate(data, settings, site) {
    // プロンプト取得（ユーザーカスタム > 公式）
    const commonPrompt = (settings.aiPromptOverride_common || '').trim()
      || await fetchOfficialPrompt('common');
    const platformPrompt = ((settings && settings['aiPromptOverride_' + site]) || '').trim()
      || await fetchOfficialPrompt(site);

    if (!commonPrompt || !platformPrompt) {
      throw new Error('プロンプトの取得に失敗しました');
    }

    // モデル決定
    const model = (settings.aiModel === 'custom')
      ? (settings.aiCustomModel || 'gpt-6-luna')
      : (settings.aiModel || 'gpt-6-luna');

    // 画像 URL（設定された枚数まで）
    const allImageUrls = (() => {
      if (Array.isArray(data.imageUrl)) return data.imageUrl.filter(u => typeof u === 'string' && u);
      if (typeof data.imageUrl === 'string' && data.imageUrl) return _splitImageUrls(data.imageUrl);
      return [];
    })();
    const requestedImageCount = Math.max(0, Math.min(10, parseInt(settings.aiImageCount, 10) || 0));
    const imageUrls = allImageUrls.slice(0, requestedImageCount);

    // 商品データ（API キー等は含めない、AI 出力に必要な情報のみ）
    const product = {
      platform: data.platform || site,
      url: data.url || window.location.href,
      title: data.name || data.title || '',
      description: data.description || '',
      seller: data.seller || '',
      condition: data.condition || '',
      categoryPath: data.categoryPath || '',
      itemDetails: data.itemDetails || null
    };

    // ユーザーのマイタグ（タグ名のみのリスト）を AI に渡す
    const userTagNames = parseMyTagsText(settings.aiMyTags || '').map(t => t.name);

    const payload = {
      model,
      product,
      imageUrls,
      prompts: { common: commonPrompt, platform: platformPrompt },
      webSearchEnabled: !!settings.aiWebSearchEnabled,
      userTags: userTagNames
    };

    const response = await chrome.runtime.sendMessage({ action: 'aiTranslate', payload });
    if (!response) throw new Error('background から応答がありません');
    if (!response.success) throw new Error(response.error || 'AI 翻訳に失敗しました');
    return response.data;
  }

  async function callAiRefine(currentAi, userInstruction, productSourceData, settings, site) {
    // プロンプト取得（同じく user override > 公式）
    const commonPrompt = (settings.aiPromptOverride_common || '').trim()
      || await fetchOfficialPrompt('common');
    const platformPrompt = ((settings && settings['aiPromptOverride_' + site]) || '').trim()
      || await fetchOfficialPrompt(site);
    if (!commonPrompt || !platformPrompt) {
      throw new Error('プロンプトの取得に失敗しました');
    }

    const model = (settings.aiModel === 'custom')
      ? (settings.aiCustomModel || 'gpt-6-luna')
      : (settings.aiModel || 'gpt-6-luna');

    // 商品コンテキスト（参考情報として渡す。元データ）
    const productContext = {
      platform: productSourceData.platform || site,
      url: productSourceData.url || window.location.href,
      title: productSourceData._originalName || productSourceData.name || '',
      description: productSourceData._originalDescription || productSourceData.description || '',
      seller: productSourceData.seller || '',
      condition: productSourceData.condition || '',
      categoryPath: productSourceData.categoryPath || ''
    };

    const payload = {
      model,
      currentAi: {
        title: currentAi.title || '',
        description: currentAi.description || '',
        categorySuggestions: currentAi.categorySuggestions || [],
        itemSpecifics: currentAi.itemSpecifics || {},
        warnings: currentAi.warnings || []
      },
      userInstruction,
      productContext,
      prompts: { common: commonPrompt, platform: platformPrompt },
      webSearchEnabled: !!settings.aiWebSearchEnabled
    };

    const response = await chrome.runtime.sendMessage({ action: 'aiRefine', payload });
    if (!response) throw new Error('background から応答がありません');
    if (!response.success) throw new Error(response.error || 'AI 修正に失敗しました');
    return response.data;
  }

  async function fetchOfficialPrompt(key) {
    // key が 'mercari' / 'common' 等
    const fileName = (key === 'common') ? 'system_common.txt' : `platform_${key}.txt`;
    try {
      const url = chrome.runtime.getURL(`prompts/${fileName}`);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.text()).trim();
    } catch (e) {
      console.error('公式プロンプト取得失敗:', key, e?.message);
      return '';
    }
  }

  // ==========================================
  // AI 翻訳結果モーダル（編集可能）
  // - title / description: 編集可能
  // - categorySuggestions: ラジオで推奨選択 + カスタム ID 入力
  // - itemSpecifics: 各項目を個別 input で編集（追加・削除可）
  // 編集された値は extractedData.ai に随時反映される（参照渡し）
  // 「v5インポート へエクスポート」「TSV でコピー」ボタンを提供
  // ==========================================
  function showAiResultModal(ai, colors, dataSnap) {
    // モーダルを開いた時点の商品データを固定して使う（後で extractedData が差し替わっても別商品を混ぜない）
    const snap = dataSnap || extractedData;
    const existing = document.getElementById('unified-scraper-ai-modal');
    if (existing) existing.remove();

    // ai は extractedData.ai と同じ参照。編集はここに直接反映される。
    if (!ai.itemSpecifics || typeof ai.itemSpecifics !== 'object' || Array.isArray(ai.itemSpecifics)) {
      ai.itemSpecifics = {};
    }
    if (!Array.isArray(ai.categorySuggestions)) ai.categorySuggestions = [];
    if (!Array.isArray(ai.warnings)) ai.warnings = [];
    if (typeof ai.selectedCategoryId !== 'string') {
      const recommended = ai.categorySuggestions.find(c => c?.recommended);
      ai.selectedCategoryId = (recommended?.id) || (ai.categorySuggestions[0]?.id) || '';
    }

    const overlay = document.createElement('div');
    overlay.id = 'unified-scraper-ai-modal';
    overlay.style.cssText = `
      position: fixed; top: 0; left: 0; width: 100%; height: 100%;
      background-color: rgba(0, 0, 0, 0.55); z-index: 10001;
      display: flex; align-items: center; justify-content: center;
    `;

    const content = document.createElement('div');
    content.style.cssText = `
      background: white; border-radius: 12px; padding: 24px;
      width: min(960px, 92vw); max-height: 90vh; overflow: auto;
      box-shadow: 0 20px 60px rgba(0,0,0,0.3); font-size: 14px; line-height: 1.6;
      color: #222;
    `;

    content.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin:0 0 16px 0; border-bottom:2px solid #6a1b9a; padding-bottom:10px; gap:10px; flex-wrap:wrap;">
        <h2 style="margin:0; color:#222; font-size:20px;">
          🤖 AI 翻訳結果（eBay 出品データ・編集可能）
        </h2>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="ai-export-both-btn" title="両方へ一括エクスポート（インポート用 + v5インポート）" style="padding:6px 10px; background:#26a69a; color:white; border:none; border-radius:5px; cursor:pointer; font-size:12px;">⏩ 両方へエクスポート</button>
          <button type="button" class="ai-export-v5-only-btn" title="v5インポートのみ（翻訳データのみ）" style="padding:6px 10px; background:#00897b; color:white; border:none; border-radius:5px; cursor:pointer; font-size:12px;">📋 v5のみ</button>
        </div>
      </div>

      <!-- Title -->
      <section style="margin-bottom:20px;">
        <label style="display:flex; align-items:center; gap:8px; font-weight:600; margin-bottom:6px;">
          eBay Title
          <span id="ai-title-counter" style="font-size:12px; color:#666; font-weight:400;"></span>
        </label>
        <textarea id="ai-result-title" rows="2" style="width:100%; font-size:14px; padding:10px; border:1px solid #bbb; border-radius:6px; background:#fff; color:#111;"></textarea>
      </section>

      <!-- Description（プレビューのみ。編集は AI 修正リクエスト経由） -->
      <section style="margin-bottom:20px;">
        <label style="display:block; font-weight:600; margin-bottom:6px;">eBay Description（HTML プレビュー / 編集は下の「AI に修正を依頼」から）</label>
        <div id="ai-result-description-preview" style="border:1px solid #ddd; border-radius:4px; padding:14px; background:#fafafa; color:#222; min-height:120px;"></div>
        <style>
          #ai-result-description-preview ul { margin: 4px 0 !important; padding: 0 0 0 20px !important; }
          #ai-result-description-preview li { margin: 2px 0 !important; padding: 0 !important; }
          #ai-result-description-preview strong { display: inline !important; }
          #ai-result-description-preview p { margin: 0 !important; padding: 0 !important; display: inline !important; }
          #ai-result-description-preview h1, #ai-result-description-preview h2, #ai-result-description-preview h3,
          #ai-result-description-preview h4, #ai-result-description-preview h5, #ai-result-description-preview h6 {
            margin: 0 !important; padding: 0 !important; font-size: inherit !important; display: inline !important;
          }
          #ai-result-description-preview { line-height: 1.6 !important; }
        </style>
      </section>

      <!-- Category -->
      <section style="margin-bottom:20px;">
        <label style="display:block; font-weight:600; margin-bottom:6px;">eBay Category（ラジオで選択 or カスタム ID 直接入力）</label>
        <div id="ai-category-list" style="display:flex; flex-direction:column; gap:6px;"></div>
        <div style="display:flex; gap:8px; align-items:center; margin-top:10px;">
          <label style="display:flex; align-items:center; gap:6px;">
            <input type="radio" name="ai-category-radio" id="ai-category-custom-radio" value="__custom__">
            <span>カスタム ID</span>
          </label>
          <input type="text" id="ai-category-custom-id" placeholder="例: 31387" style="width:200px; padding:6px 10px; border:1px solid #bbb; border-radius:4px; color:#111;">
        </div>
      </section>

      <!-- Item Specifics -->
      <section style="margin-bottom:20px;">
        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px;">
          <label style="font-weight:600;">Item Specifics <span id="ai-specifics-counter" style="font-size:12px; color:#666; font-weight:400;"></span></label>
          <button type="button" id="ai-spec-add" style="padding:6px 12px; background:#26a69a; color:white; border:none; border-radius:6px; cursor:pointer;">＋ specifics を追加</button>
        </div>
        <div id="ai-spec-list" style="display:flex; flex-direction:column; gap:6px;"></div>
      </section>

      <!-- マイタグ -->
      <section style="margin-bottom:20px;">
        <label style="display:block; font-weight:600; margin-bottom:6px;">🏷️ タグ（出力の「タグ」列に書き込む）</label>
        <div style="font-size:12px; color:#666; margin-bottom:8px;">AI が判定した eBay カテゴリと商品内容から、マイタグの中で合うものを自動推奨します。プルダウンから手動で追加することも可能です。</div>
        <div id="ai-tag-recommended-area" style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:8px;"></div>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <select id="ai-tag-pulldown" style="flex:1; min-width:240px; padding:6px 10px; border:1px solid #bbb; border-radius:4px; color:#111;">
            <option value="">＋ マイタグから選んで追加...</option>
          </select>
          <input type="text" id="ai-tag-custom-input" placeholder="または直接入力" style="flex:1; min-width:200px; padding:6px 10px; border:1px solid #bbb; border-radius:4px; color:#111;">
          <button type="button" id="ai-tag-custom-add" style="padding:6px 12px; background:#26a69a; color:white; border:none; border-radius:6px; cursor:pointer;">＋ 追加</button>
        </div>
        <div id="ai-tag-selected-area" style="margin-top:8px; display:flex; flex-wrap:wrap; gap:6px;"></div>
      </section>

      <!-- Warnings -->
      <section style="margin-bottom:20px;">
        <label style="display:block; font-weight:600; margin-bottom:6px;">⚠️ Warnings（推測補完の透明性）</label>
        <div id="ai-warnings-area"></div>
      </section>

      <!-- AI 修正リクエスト -->
      <section style="margin-bottom:20px; background:#f3e5f5; padding:14px; border-radius:8px; border:1px solid #ce93d8;">
        <label style="display:block; font-weight:600; margin-bottom:8px; color:#4a148c;">🤖 AI に修正を依頼（自然言語で指示）</label>
        <div style="font-size:12px; color:#555; margin-bottom:8px;">
          現在の AI 結果に対して、追加の修正指示を出せます。例:<br>
          ・もっと SEO を意識してタイトルを書き直して<br>
          ・Item Specifics に MPN を追加して<br>
          ・Description をもう少し短く、箇条書き多めに<br>
          ・"Vintage" を強調して
        </div>
        <textarea id="ai-refine-input" rows="3" placeholder="ここに修正指示を書いてください..." style="width:100%; padding:10px; border:1px solid #bbb; border-radius:6px; background:#fff; color:#111; font-size:13px;"></textarea>
        <div style="display:flex; gap:10px; margin-top:8px; align-items:center;">
          <button type="button" id="ai-refine-submit" style="padding:10px 16px; background:#6a1b9a; color:white; border:none; border-radius:6px; cursor:pointer;">🤖 AI に修正を依頼</button>
          <span id="ai-refine-status" style="font-size:12px; color:#666;"></span>
        </div>
      </section>

      <!-- 出力先スプレッドシート -->
      <div id="ai-sheet-selector-container" style="margin-top:16px; padding-top:12px; border-top:1px solid #e0e0e0; display:none;">
        <label style="display:block; font-weight:600; margin-bottom:8px; color:#555;">📊 出力先スプレッドシート:</label>
        <select id="ai-sheet-selector" style="width:100%; padding:10px; border:2px solid #4CAF50; border-radius:6px; font-size:14px; background:white; cursor:pointer;">
          <option value="">読み込み中...</option>
        </select>
      </div>

      <!-- Action buttons -->
      <div style="display:flex; gap:10px; justify-content:flex-end; padding-top:12px; border-top:1px solid #e0e0e0; flex-wrap:wrap;">
        <button type="button" id="ai-rerun" style="padding:10px 14px; background:#ff9800; color:white; border:none; border-radius:6px; cursor:pointer;">🔄 再翻訳</button>
        <button type="button" id="ai-export-both" class="ai-export-both-btn" style="padding:10px 16px; background:#26a69a; color:white; border:none; border-radius:6px; cursor:pointer;">⏩ 両方へ一括エクスポート（インポート用 + v5インポート）</button>
        <button type="button" id="ai-export-v5-only" class="ai-export-v5-only-btn" style="padding:10px 16px; background:#00897b; color:white; border:none; border-radius:6px; cursor:pointer;">📋 v5インポートのみ（翻訳データのみ）</button>
        <button type="button" id="ai-modal-close" style="padding:10px 16px; background:#9e9e9e; color:white; border:none; border-radius:6px; cursor:pointer;">閉じる</button>
      </div>
    `;

    overlay.appendChild(content);
    document.body.appendChild(overlay);

    // ----- 描画関数 -----
    const titleEl = content.querySelector('#ai-result-title');
    const titleCounter = content.querySelector('#ai-title-counter');
    const descPreview = content.querySelector('#ai-result-description-preview');
    const specList = content.querySelector('#ai-spec-list');
    const specCounter = content.querySelector('#ai-specifics-counter');
    const catList = content.querySelector('#ai-category-list');
    const catCustomRadio = content.querySelector('#ai-category-custom-radio');
    const catCustomInput = content.querySelector('#ai-category-custom-id');
    const warningsArea = content.querySelector('#ai-warnings-area');
    const tagRecommendedArea = content.querySelector('#ai-tag-recommended-area');
    const tagSelectedArea = content.querySelector('#ai-tag-selected-area');
    const tagCustomInput = content.querySelector('#ai-tag-custom-input');
    const tagCustomAddBtn = content.querySelector('#ai-tag-custom-add');
    const tagPulldown = content.querySelector('#ai-tag-pulldown');

    // タグ管理: ai.selectedTags を初期化
    // 初回のみ、AI 推奨タグ（マイタグに存在するもの）の **先頭 1 つだけ** を自動で選択状態にする。
    // 椛島さん指示: 推奨は複数あって正解だが、実際に選ばれるのは 1 つだけ。
    // ユーザーが手動で追加・削除できる（推奨エリアの他のタグをクリックして追加）。
    // ユーザーが手動で外したら空配列が保たれるので再選択はしない（refine 後の再描画でも触らない）。
    if (!Array.isArray(ai.selectedTags)) {
      const myTagNamesInit = new Set(parseMyTagsText(settings.aiMyTags || '').map(t => t.name));
      const recommendedInit = (Array.isArray(ai.recommendedUserTags) ? ai.recommendedUserTags : [])
        .filter(name => myTagNamesInit.has(name));
      ai.selectedTags = recommendedInit.length > 0 ? [recommendedInit[0]] : [];
    }

    titleEl.value = ai.title || '';
    refreshTitleCounter();
    refreshDescPreview();
    renderCategoryList();
    renderSpecifics();
    renderWarnings();
    renderTags();

    function refreshTitleCounter() {
      const len = titleEl.value.length;
      titleCounter.textContent = `（${len} / 80 字）`;
      titleCounter.style.color = len > 80 ? '#c62828' : '#666';
    }

    function refreshDescPreview() {
      // background.js で既にサニタイズ済み（プロンプトと background サニタイズで <script> 等を除去）
      descPreview.innerHTML = ai.description || '';
    }

    function renderCategoryList() {
      catList.innerHTML = '';
      ai.categorySuggestions.forEach((c, idx) => {
        const id = c?.id || '';
        const path = c?.path || '';
        const reason = c?.reason || '';
        const recommended = !!c?.recommended;
        const checked = (ai.selectedCategoryId === id) ? 'checked' : '';
        const row = document.createElement('label');
        row.style.cssText = 'display:flex; align-items:flex-start; gap:8px; padding:8px 10px; border:1px solid #e0e0e0; border-radius:6px; background:' + (recommended ? '#fff8e1' : '#fafafa') + ';';
        row.innerHTML = `
          <input type="radio" name="ai-category-radio" value="${escapeAiAttr(id)}" ${checked} style="margin-top:4px;">
          <div style="flex:1;">
            <div><strong>${recommended ? '★ 推奨 ' : ''}${escapeAiText(id)}</strong> <span style="color:#555;">${escapeAiText(path)}</span></div>
            <div style="font-size:12px; color:#555;">${escapeAiText(reason)}</div>
          </div>
        `;
        catList.appendChild(row);
      });
      // カスタム ラジオの初期状態
      const idsKnown = ai.categorySuggestions.map(c => c?.id);
      if (ai.selectedCategoryId && !idsKnown.includes(ai.selectedCategoryId)) {
        catCustomRadio.checked = true;
        catCustomInput.value = ai.selectedCategoryId;
      }
    }

    function renderSpecifics() {
      specList.innerHTML = '';
      const entries = Object.entries(ai.itemSpecifics);
      specCounter.textContent = `（${entries.length} 項目）`;
      entries.forEach(([k, v], idx) => {
        const row = document.createElement('div');
        row.dataset.index = String(idx);
        row.style.cssText = 'display:grid; grid-template-columns: 1fr 2fr auto; gap:8px; align-items:center;';
        row.innerHTML = `
          <input type="text" data-spec-key value="${escapeAiAttr(k)}" placeholder="項目名（例: Brand）" style="padding:8px 10px; border:1px solid #bbb; border-radius:4px; color:#111;">
          <input type="text" data-spec-value value="${escapeAiAttr(String(v))}" placeholder="値（例: SEIKO）" style="padding:8px 10px; border:1px solid #bbb; border-radius:4px; color:#111;">
          <button type="button" data-spec-delete style="padding:6px 10px; background:#e57373; color:white; border:none; border-radius:4px; cursor:pointer;">削除</button>
        `;
        specList.appendChild(row);
      });
    }

    function renderTags() {
      const myTags = parseMyTagsText(settings.aiMyTags || '');
      const myTagNames = new Set(myTags.map(t => t.name));

      // AI が推奨したタグ（マイタグに存在するものだけを採用）
      const aiRecommended = (Array.isArray(ai.recommendedUserTags) ? ai.recommendedUserTags : [])
        .filter(name => myTagNames.has(name));

      // 推奨タグエリアを描画
      tagRecommendedArea.innerHTML = '';
      if (!aiRecommended.length) {
        const msg = document.createElement('span');
        msg.style.cssText = 'font-size:12px; color:#999;';
        msg.textContent = myTags.length === 0
          ? '※ マイタグが未登録です（設定画面の「マイタグ管理」から登録してください）'
          : '※ AI が判定したカテゴリに合うマイタグはありませんでした。プルダウンから手動で選ぶか、直接入力で追加してください。';
        tagRecommendedArea.appendChild(msg);
      } else {
        const label = document.createElement('span');
        label.style.cssText = 'font-size:12px; color:#6a1b9a; align-self:center; margin-right:4px;';
        label.textContent = '🤖 AI 推奨:';
        tagRecommendedArea.appendChild(label);
        aiRecommended.forEach(name => {
          const isSelected = ai.selectedTags.includes(name);
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = (isSelected ? '✓ ' : '+ ') + name;
          btn.style.cssText = `padding:6px 10px; border:1px solid ${isSelected ? '#4caf50' : '#6a1b9a'}; border-radius:16px; cursor:pointer; font-size:12px; background:${isSelected ? '#e8f5e9' : '#f3e5f5'}; color:#333;`;
          btn.addEventListener('click', () => {
            if (ai.selectedTags.includes(name)) {
              ai.selectedTags = ai.selectedTags.filter(n => n !== name);
            } else {
              ai.selectedTags.push(name);
            }
            renderTags();
          });
          tagRecommendedArea.appendChild(btn);
        });
      }

      // プルダウン: 全マイタグから選択（既に選択済みは除外）
      tagPulldown.innerHTML = '<option value="">＋ マイタグから選んで追加...</option>';
      // グループ化されているとなお見やすい（マイタグに group がない場合は単純列挙）
      const remaining = myTags.filter(t => !ai.selectedTags.includes(t.name));
      remaining.forEach(t => {
        const opt = document.createElement('option');
        opt.value = t.name;
        opt.textContent = t.name;
        tagPulldown.appendChild(opt);
      });

      // 選択済みタグの表示
      tagSelectedArea.innerHTML = '';
      if (ai.selectedTags.length === 0) {
        const empty = document.createElement('span');
        empty.style.cssText = 'font-size:12px; color:#999;';
        empty.textContent = 'タグ未選択';
        tagSelectedArea.appendChild(empty);
      } else {
        ai.selectedTags.forEach((name) => {
          const chip = document.createElement('span');
          chip.style.cssText = 'display:inline-flex; align-items:center; gap:6px; background:#6a1b9a; color:white; padding:4px 10px; border-radius:16px; font-size:12px;';
          chip.innerHTML = `${escapeAiText(name)} <button type="button" data-tag-remove="${escapeAiAttr(name)}" style="background:transparent; border:none; color:white; cursor:pointer; padding:0; font-size:14px;">×</button>`;
          tagSelectedArea.appendChild(chip);
        });
        tagSelectedArea.querySelectorAll('button[data-tag-remove]').forEach(btn => {
          btn.addEventListener('click', () => {
            const removeName = btn.dataset.tagRemove;
            ai.selectedTags = ai.selectedTags.filter(n => n !== removeName);
            renderTags();
          });
        });
      }
    }

    function renderWarnings() {
      if (!ai.warnings.length) {
        warningsArea.innerHTML = '<div style="color:#4caf50;">✓ 推測による補完はありません</div>';
        return;
      }
      warningsArea.innerHTML = '<ul style="margin:0; padding-left:20px; color:#b65a00;">' +
        ai.warnings.map(w => `<li>${escapeAiText(String(w))}</li>`).join('') +
        '</ul>';
    }

    // ----- 双方向バインディング（編集を ai に反映） -----
    // 注: 既存フィールド (extractedData.name / description) は触らない。
    //     インポート用（元データ）への影響を防ぎ、v5インポート（英訳）だけに反映するため。
    titleEl.addEventListener('input', () => {
      ai.title = titleEl.value;
      refreshTitleCounter();
    });
    // description はプレビューのみ。編集は「AI に修正を依頼」経由

    // category 選択
    catList.addEventListener('change', (e) => {
      if (e.target?.name === 'ai-category-radio') {
        ai.selectedCategoryId = e.target.value;
        catCustomRadio.checked = false;
      }
    });
    catCustomRadio.addEventListener('change', () => {
      if (catCustomRadio.checked) {
        ai.selectedCategoryId = catCustomInput.value.trim();
        // 候補のラジオを全部 OFF
        catList.querySelectorAll('input[type=radio]').forEach(r => { r.checked = false; });
      }
    });
    catCustomInput.addEventListener('input', () => {
      if (catCustomRadio.checked) {
        ai.selectedCategoryId = catCustomInput.value.trim();
      }
    });

    // specifics 編集 / 削除
    specList.addEventListener('input', (e) => {
      if (e.target?.dataset?.specKey !== undefined || e.target?.dataset?.specValue !== undefined) {
        rebuildItemSpecificsFromUI();
      }
    });
    specList.addEventListener('click', (e) => {
      const target = e.target.closest('button[data-spec-delete]');
      if (!target) return;
      const row = target.closest('div[data-index]');
      if (!row) return;
      row.remove();
      rebuildItemSpecificsFromUI();
      // カウンタ更新
      const count = specList.querySelectorAll('div[data-index]').length;
      specCounter.textContent = `（${count} 項目）`;
    });
    function rebuildItemSpecificsFromUI() {
      const newSpec = {};
      specList.querySelectorAll('div[data-index]').forEach(row => {
        const k = row.querySelector('input[data-spec-key]').value.trim();
        const v = row.querySelector('input[data-spec-value]').value;
        if (k) newSpec[k] = v;
      });
      ai.itemSpecifics = newSpec;
    }

    // specifics 追加
    content.querySelector('#ai-spec-add').addEventListener('click', () => {
      ai.itemSpecifics[''] = '';
      renderSpecifics();
      // 新規行のキーフィールドにフォーカス
      const rows = specList.querySelectorAll('div[data-index]');
      const last = rows[rows.length - 1];
      if (last) last.querySelector('input[data-spec-key]')?.focus();
    });

    // カスタムタグ追加
    const addCustomTag = () => {
      const v = (tagCustomInput.value || '').trim();
      if (!v) return;
      if (!ai.selectedTags.includes(v)) {
        ai.selectedTags.push(v);
      }
      tagCustomInput.value = '';
      renderTags();
    };
    tagCustomAddBtn.addEventListener('click', addCustomTag);
    tagCustomInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addCustomTag();
      }
    });

    // プルダウン選択でタグを追加
    tagPulldown.addEventListener('change', () => {
      const v = tagPulldown.value;
      if (!v) return;
      if (!ai.selectedTags.includes(v)) {
        ai.selectedTags.push(v);
      }
      tagPulldown.value = '';
      renderTags();
    });

    // 閉じる
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    content.querySelector('#ai-modal-close').addEventListener('click', () => overlay.remove());

    // 出力先スプレッドシートのドロップダウンを初期化（登録済みの全シートを表示・選択可）
    initAiSheetSelector_(content).catch((err) => {
      console.error('[ai-sheet-selector] init error:', err);
    });

    // 上部のコンパクトエクスポートボタンを下部のメインボタンへプロキシ
    // （クリック挙動・送信中表示・disable 制御を下部ボタンに一本化、UI重複を回避）
    const _bottomExportBoth = content.querySelector('#ai-export-both');
    content.querySelectorAll('.ai-export-both-btn').forEach((btn) => {
      if (btn !== _bottomExportBoth) {
        btn.addEventListener('click', () => _bottomExportBoth?.click());
      }
    });
    const _bottomExportV5 = content.querySelector('#ai-export-v5-only');
    content.querySelectorAll('.ai-export-v5-only-btn').forEach((btn) => {
      if (btn !== _bottomExportV5) {
        btn.addEventListener('click', () => _bottomExportV5?.click());
      }
    });

    // 両方へ一括エクスポート（fire-and-forget）
    // 1 回の sendMessage で background.js が両方を順次送信する。
    // content.js 側は応答を待たずに即「送信受付」と返すので、ユーザーがタブを閉じても背後で完走する。
    content.querySelector('#ai-export-both').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (btn.disabled) return;
      if (!_mercariAiSnapOk(snap, ai)) {
        showNotification('エラー', _MERCARI_MISMATCH_MSG, 'error', colors);
        return;
      }
      // ヤフオク: 送料が読めない商品は送信しない
      if (_yahooSendBlocked(snap)) {
        showNotification('エラー', _YAHOO_SHIPPING_BLOCK_MSG, 'error', colors);
        return;
      }
      const originalLabel = btn.innerHTML;
      const originalBg = btn.style.background;
      btn.disabled = true;
      btn.style.cursor = 'wait';
      btn.style.opacity = '0.7';
      btn.style.background = '#9e9e9e';
      btn.innerHTML = '⏳ 送信受付中...';

      try {
        // ドロップダウンから target 解決（無ければ spreadsheets[0] にフォールバック）
        let target = null;
        const sel = content.querySelector('#ai-sheet-selector');
        const sync = await chrome.storage.sync.get(['spreadsheets', 'imageBase64Count']);
        const spreadsheets = sync.spreadsheets || [];
        if (sel && sel.value) {
          target = spreadsheets.find(s => s.id === sel.value) || null;
          await chrome.storage.local.set({ lastUsedSheetId: sel.value });
        }
        if (!target && spreadsheets.length > 0) target = spreadsheets[0];
        if (!target) throw new Error('スプレッドシートが登録されていません');

        // 両方の values を作る（content.js 側で同期的に確定）
        const import1Values = buildImport1Values_(snap);
        const _imgs = Array.isArray(snap.imageUrl) ? snap.imageUrl.filter(u => u) : (typeof snap.imageUrl === 'string' ? _splitImageUrls(snap.imageUrl) : []);
        const imageBase64Count = _normalizeImageBase64Count(sync.imageBase64Count);
        const base64N = Math.min(imageBase64Count, _getMaxImageCount(_imgs, IMAGE_OUTPUT_ALL), 10);
        const topImageUrls = _imgs.slice(0, base64N);
        const v5Values = await buildV5ImportValues_(ai, snap);

        // 送信直前(await後)の最終確認: モーダルを開いた時点のデータが今も現在ページの商品か
        if (!_mercariAiSnapOk(snap, ai)) throw new Error(_MERCARI_MISMATCH_MSG);
        // キューに積む（Phase 1: バルク送信 + alarms で順次処理）
        // background.js が 15 秒ごとに最大 20 件まとめて送信する
        const enqueueRes = await chrome.runtime.sendMessage({
          action: 'enqueueExport',
          webhookUrl: target.webhookUrl,
          sourceLabel: (document?.title || '').slice(0, 120),
          items: [
            { sheetName: 'インポート用', values: import1Values, topImageUrls },
            { sheetName: 'v5インポート', values: v5Values }
          ]
        }).catch((err) => {
          console.error('[ai-export-both] sendMessage error:', err);
          return { success: false, error: err?.message || '送信依頼に失敗しました' };
        });

        if (!enqueueRes || enqueueRes.success !== true) {
          throw new Error(enqueueRes?.error || 'キューへの追加に失敗しました');
        }

        const waitingCount = (enqueueRes && typeof enqueueRes.waiting === 'number')
          ? enqueueRes.waiting
          : null;
        showNotification(
          'キューに追加しました',
          waitingCount !== null
            ? `待機 ${waitingCount} 件。バックグラウンドで順次送信します。`
            : 'バックグラウンドで順次送信します。',
          'success',
          colors
        );
        btn.style.background = '#2e7d32';
        btn.innerHTML = '✅ 送信受付';
      } catch (err) {
        showNotification('送信エラー', err?.message || '失敗', 'error', colors);
        btn.style.background = '#c62828';
        btn.innerHTML = '❌ 失敗';
      } finally {
        setTimeout(() => {
          btn.disabled = false;
          btn.style.cursor = 'pointer';
          btn.style.opacity = '1';
          btn.style.background = originalBg;
          btn.innerHTML = originalLabel;
        }, 1500);
      }
    });

    // v5インポートのみ送信（AI 翻訳済みデータのみ。インポート用への画像送信が不要な場合）
    content.querySelector('#ai-export-v5-only').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (btn.disabled) return;
      if (!_mercariAiSnapOk(snap, ai)) {
        showNotification('エラー', _MERCARI_MISMATCH_MSG, 'error', colors);
        return;
      }
      // ヤフオク: 送料が読めない商品は送信しない
      if (_yahooSendBlocked(snap)) {
        showNotification('エラー', _YAHOO_SHIPPING_BLOCK_MSG, 'error', colors);
        return;
      }
      const originalLabel = btn.innerHTML;
      const originalBg = btn.style.background;
      btn.disabled = true;
      btn.style.cursor = 'wait';
      btn.style.opacity = '0.7';
      btn.style.background = '#9e9e9e';
      btn.innerHTML = '⏳ 送信受付中...';

      try {
        let target = null;
        const sel = content.querySelector('#ai-sheet-selector');
        const sync = await chrome.storage.sync.get(['spreadsheets']);
        const spreadsheets = sync.spreadsheets || [];
        if (sel && sel.value) {
          target = spreadsheets.find(s => s.id === sel.value) || null;
          await chrome.storage.local.set({ lastUsedSheetId: sel.value });
        }
        if (!target && spreadsheets.length > 0) target = spreadsheets[0];
        if (!target) throw new Error('スプレッドシートが登録されていません');

        const v5Values = await buildV5ImportValues_(ai, snap);
        // 送信直前(await後)の最終確認: モーダルを開いた時点のデータが今も現在ページの商品か
        if (!_mercariAiSnapOk(snap, ai)) throw new Error(_MERCARI_MISMATCH_MSG);

        const enqueueRes = await chrome.runtime.sendMessage({
          action: 'enqueueExport',
          webhookUrl: target.webhookUrl,
          sourceLabel: (document?.title || '').slice(0, 120),
          items: [
            { sheetName: 'v5インポート', values: v5Values }
          ]
        }).catch((err) => {
          console.error('[ai-export-v5-only] sendMessage error:', err);
          return { success: false, error: err?.message || '送信依頼に失敗しました' };
        });

        if (!enqueueRes || enqueueRes.success !== true) {
          throw new Error(enqueueRes?.error || 'キューへの追加に失敗しました');
        }

        const waitingCount = (enqueueRes && typeof enqueueRes.waiting === 'number')
          ? enqueueRes.waiting
          : null;
        showNotification(
          'キューに追加しました（v5インポート）',
          waitingCount !== null
            ? `待機 ${waitingCount} 件。バックグラウンドで順次送信します。`
            : 'バックグラウンドで順次送信します。',
          'success',
          colors
        );
        btn.style.background = '#2e7d32';
        btn.innerHTML = '✅ 送信受付';
      } catch (err) {
        showNotification('送信エラー', err?.message || '失敗', 'error', colors);
        btn.style.background = '#c62828';
        btn.innerHTML = '❌ 失敗';
      } finally {
        setTimeout(() => {
          btn.disabled = false;
          btn.style.cursor = 'pointer';
          btn.style.opacity = '1';
          btn.style.background = originalBg;
          btn.innerHTML = originalLabel;
        }, 1500);
      }
    });

    // AI に修正を依頼（追加修正リクエスト）
    content.querySelector('#ai-refine-submit').addEventListener('click', async () => {
      const refineInput = content.querySelector('#ai-refine-input');
      const refineStatus = content.querySelector('#ai-refine-status');
      const submitBtn = content.querySelector('#ai-refine-submit');
      const instruction = (refineInput.value || '').trim();
      if (!instruction) {
        refineStatus.textContent = '修正指示を入力してください';
        refineStatus.style.color = '#c62828';
        return;
      }
      submitBtn.disabled = true;
      const originalLabel = submitBtn.innerHTML;
      submitBtn.innerHTML = '🔄 AI が修正中...';
      submitBtn.style.cursor = 'wait';
      refineStatus.textContent = '';
      try {
        // 変化検知用に修正前の状態を保存
        const oldTitle = ai.title || '';
        const oldDesc = ai.description || '';
        const oldSpecKeys = JSON.stringify(Object.keys(ai.itemSpecifics || {}).sort());
        const oldSpecValues = JSON.stringify(Object.values(ai.itemSpecifics || {}).sort());

        const refined = await callAiRefine(ai, instruction, snap, settings, _siteForData(snap));

        // 結果を ai オブジェクトにマージ（参照渡しで extractedData.ai も更新される）
        // 空文字なら更新しない、それ以外（同じ内容も含む）は確実に上書き
        if (typeof refined.title === 'string' && refined.title.trim()) ai.title = refined.title;
        if (typeof refined.description === 'string' && refined.description.trim()) ai.description = refined.description;
        if (Array.isArray(refined.categorySuggestions)) ai.categorySuggestions = refined.categorySuggestions;
        if (refined.itemSpecifics && typeof refined.itemSpecifics === 'object' && !Array.isArray(refined.itemSpecifics)) {
          ai.itemSpecifics = refined.itemSpecifics;
        }
        ai.warnings = Array.isArray(refined.warnings) ? refined.warnings : [];

        // selectedCategoryId を再計算（元の選択を尊重しつつ、新しい候補に存在しなければ推奨へ）
        const ids = (ai.categorySuggestions || []).map(c => c?.id);
        if (!ids.includes(ai.selectedCategoryId)) {
          const recommended = ai.categorySuggestions.find(c => c?.recommended);
          ai.selectedCategoryId = (recommended?.id) || (ai.categorySuggestions[0]?.id) || '';
        }

        // UI 再描画
        titleEl.value = ai.title || '';
        refreshTitleCounter();
        refreshDescPreview();
        renderCategoryList();
        renderSpecifics();
        renderWarnings();
        refineInput.value = '';

        // 変化があったか判定
        const newSpecKeys = JSON.stringify(Object.keys(ai.itemSpecifics || {}).sort());
        const newSpecValues = JSON.stringify(Object.values(ai.itemSpecifics || {}).sort());
        const titleChanged = (oldTitle !== (ai.title || ''));
        const descChanged = (oldDesc !== (ai.description || ''));
        const specChanged = (oldSpecKeys !== newSpecKeys) || (oldSpecValues !== newSpecValues);

        if (!titleChanged && !descChanged && !specChanged) {
          refineStatus.textContent = '⚠️ AI は内容を変えませんでした。指示をより具体的に書いてみてください（例: "Item Specifics に MPN を追加して"、"タイトルにブランド名を最初に入れて"）';
          refineStatus.style.color = '#e65100';
        } else {
          const changedParts = [];
          if (titleChanged) changedParts.push('タイトル');
          if (descChanged) changedParts.push('説明文');
          if (specChanged) changedParts.push('Item Specifics');
          refineStatus.textContent = `✓ 修正反映: ${changedParts.join(' / ')}`;
          refineStatus.style.color = '#2e7d32';
        }
      } catch (err) {
        refineStatus.textContent = err?.message || '修正に失敗しました';
        refineStatus.style.color = '#c62828';
      } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalLabel;
        submitBtn.style.cursor = 'pointer';
      }
    });

    // 再翻訳（強制 API 再呼び出し）
    content.querySelector('#ai-rerun').addEventListener('click', async () => {
      if (!_mercariAiSnapOk(snap, ai)) {
        showNotification('エラー', _MERCARI_MISMATCH_MSG, 'error', colors);
        return;
      }
      const rerunFn = (typeof snap !== 'undefined') ? snap._aiRerun : null;
      if (typeof rerunFn !== 'function') {
        showNotification('再翻訳できません', '内部状態が見つかりません。一度ページを再読み込みしてください。', 'error', colors);
        return;
      }
      // 確認
      const ok = confirm('AI 翻訳を再実行しますか？\n（API コストが発生します。現在の編集内容は破棄されます）');
      if (!ok) return;
      // 既存結果を破棄してから再実行
      snap.ai = null;
      overlay.remove();
      try {
        await rerunFn();
      } catch (e) {
        showNotification('再翻訳エラー', e?.message || '失敗しました', 'error', colors);
      }
    });
  }

  function escapeAiAttr(s) {
    return escapeAiText(s).replace(/\n/g, ' ');
  }

  async function copyToClipboardSafe(text, btn) {
    try {
      await navigator.clipboard.writeText(text || '');
      const original = btn.textContent;
      const originalBg = btn.style.background;
      btn.textContent = '✓ コピーしました';
      btn.style.background = '#4caf50';
      setTimeout(() => {
        btn.textContent = original;
        btn.style.background = originalBg;
      }, 1500);
    } catch (_) {
      alert('クリップボードへのコピーに失敗しました');
    }
  }

  // ==========================================
  // 「インポート用」シート用 values 配列を生成（送信は呼び出し側）
  // 「両方へ一括エクスポート」と単独エクスポートで共有するための抽出ヘルパー
  // ==========================================
  function buildImport1Values_(extractedData) {
    if (!extractedData || extractedData.error) {
      throw new Error('商品データがありません');
    }
    const platform = extractedData.platform || '';
    const supplierCode = extractedData.url || '';
    const price = extractedData.price || extractedData.total || '';
    const name = extractedData._originalName || extractedData.name || '';
    const description = extractedData._originalDescription || extractedData.description || '';
    const seller = extractedData.seller || '';
    const url = (typeof window !== 'undefined' && window.location) ? window.location.href : '';

    const imageUrls = (() => {
      if (Array.isArray(extractedData.imageUrl)) return extractedData.imageUrl.filter(u => u);
      if (typeof extractedData.imageUrl === 'string' && extractedData.imageUrl) return _splitImageUrls(extractedData.imageUrl);
      return [];
    })();
    const imageFormulas = imageUrls.slice(0, 20).map(u => `=IMAGE("${u}")`);

    return [
      platform, supplierCode, price, name, description, seller, url, ...imageFormulas
    ];
  }

  // ==========================================
  // 「v5インポート」シート用 values 配列を生成（送信は呼び出し側）
  // chrome.storage.sync から operatorName を読むため async
  // ==========================================
  async function buildV5ImportValues_(ai, extractedData) {
    if (!extractedData || extractedData.error) {
      throw new Error('商品データがありません');
    }
    const tags = Array.isArray(ai.selectedTags) ? ai.selectedTags : [];
    const tagStr = tags.join(' ');
    const platform = extractedData.platform || 'mercari';
    const supplierCode = extractedData.url || '';
    const price = extractedData.price || extractedData.total || '';
    const enTitle = ai.title || '';
    const enDescription = ai.description || '';
    const jaTitle = extractedData._originalName || extractedData.name || '';
    const jaDescription = extractedData._originalDescription || extractedData.description || '';
    const seller = extractedData.seller || '';
    const categoryId = ai.selectedCategoryId || '';

    const now = new Date();
    const dateStr = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')}`;

    const opSync = await chrome.storage.sync.get(['aiOperatorName']);
    const operatorName = (opSync && opSync.aiOperatorName) || '';

    const specsFlat = Object.entries(ai.itemSpecifics || {})
      .filter(([k]) => k && String(k).trim())
      .flatMap(([k, v]) => [
        String(k).replace(/[\n\r\t]/g, ' ').trim(),
        String(v ?? '').replace(/[\n\r\t]/g, ' ').trim()
      ]);

    return [
      dateStr, operatorName, '', tagStr, '', categoryId,
      platform, supplierCode, price, jaTitle, jaDescription, seller,
      enTitle, enDescription, '', ...specsFlat
    ];
  }

  // ==========================================
  // 「インポート用」シートへ直接エクスポート（元データ・既存スキーマ）
  // sheetName: 'インポート用' で background.js → doPost
  // 既存の doPost は startCol=2（B列）から貼り付け（A列はユーザーが手動でタグ）
  // ==========================================
  async function exportToImport1Direct(extractedData, colors, target) {
    const values = buildImport1Values_(extractedData);
    const sync = await chrome.storage.sync.get(['spreadsheets', 'imageBase64Count']);

    // target が指定されていればそれを使う（AI 翻訳モーダルのドロップダウン選択結果）
    // 未指定なら従来どおり spreadsheets[0] にフォールバック
    let resolvedTarget = target;
    if (!resolvedTarget) {
      const spreadsheets = sync.spreadsheets || [];
      if (!spreadsheets.length) {
        throw new Error('スプレッドシートが登録されていません');
      }
      resolvedTarget = spreadsheets[0];
    }
    const response = await chrome.runtime.sendMessage({
      action: 'exportToSheet',
      webhookUrl: resolvedTarget.webhookUrl,
      sheetName: 'インポート用',
      values,
      topImageUrls: (() => {
        const imageUrls = Array.isArray(extractedData.imageUrl) ? extractedData.imageUrl.filter(u => u) : (typeof extractedData.imageUrl === 'string' ? _splitImageUrls(extractedData.imageUrl) : []);
        const imageBase64Count = _normalizeImageBase64Count(sync.imageBase64Count);
        const base64N = Math.min(imageBase64Count, _getMaxImageCount(imageUrls, IMAGE_OUTPUT_ALL), 10);
        return imageUrls.slice(0, base64N);
      })()
    });
    if (!response || !response.success) {
      throw new Error(response?.error || '送信失敗');
    }
  }

  // ==========================================
  // 「v5インポート」シートへの暫定エクスポート
  // 列構成（暫定・椛島さんから IS 列情報受領後に最終化）:
  //   1. タグ（複数選択時はスペース区切り）
  //   2. 仕入先
  //   3. 仕入先コード
  //   4. 価格
  //   5. 英語タイトル
  //   6. 英語商品説明（HTML）
  //   7. セラーID
  //   8. URL
  //   9. eBay Category ID
  //   10〜. Item Specifics（key=value;key=value;... の形式で 1 セル、暫定）
  // ==========================================
  async function exportAiToV5Import(ai, colors, target) {
    const values = await buildV5ImportValues_(ai, extractedData);

    // target が指定されていればそれを使う（AI 翻訳モーダルのドロップダウン選択結果）
    // 未指定なら従来どおり spreadsheets[0] にフォールバック / 登録 0 件なら TSV コピー
    let resolvedTarget = target;
    if (!resolvedTarget) {
      const sync = await chrome.storage.sync.get(['spreadsheets']);
      const spreadsheets = sync.spreadsheets || [];
      if (!spreadsheets.length) {
        const tsv = values.map(f => String(f ?? '').replace(/\t/g, ' ').replace(/\r?\n/g, ' ')).join('\t');
        try {
          await navigator.clipboard.writeText(tsv);
          showNotification(
            'v5インポート 用 TSV をコピー',
            'スプレッドシート未登録のため、クリップボードへ TSV 形式でコピーしました。\n設定でスプレッドシートを登録するとシートへ直接送信できます。',
            'success',
            colors
          );
        } catch (_) {
          throw new Error('クリップボードへのコピーに失敗しました');
        }
        return;
      }
      resolvedTarget = spreadsheets[0];
    }

    // シート名は固定: 'v5インポート'（一括ボタンから呼ばれるためダイアログは不要）
    const response = await chrome.runtime.sendMessage({
      action: 'exportToSheet',
      webhookUrl: resolvedTarget.webhookUrl,
      sheetName: 'v5インポート',
      values
    });
    if (!response || !response.success) {
      throw new Error(response?.error || '不明なエラー');
    }
  }

  function escapeAiText(s) {
    if (s == null) return '';
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // マイタグテキストをパース: 各行 "タグ名\tkeyword1, keyword2, ..."
  function parseMyTagsText(text) {
    if (!text) return [];
    const rows = String(text).split(/\r?\n/);
    const tags = [];
    for (const raw of rows) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const tabIdx = line.indexOf('\t');
      let name, kwStr;
      if (tabIdx >= 0) {
        name = line.slice(0, tabIdx).trim();
        kwStr = line.slice(tabIdx + 1).trim();
      } else {
        name = line;
        kwStr = '';
      }
      if (!name) continue;
      const keywords = kwStr
        ? kwStr.split(',').map(s => s.trim()).filter(Boolean)
        : [];
      tags.push({ name, keywords });
    }
    return tags;
  }

  // ==========================================
  // ハードオフ送料：ページから取得（県選択済みで表示されている場合のみ）
  // 取得できない場合は設定値（hardoffShipping）を使う
  // 戻り値: { shipping: number, source: 'page' | 'default' }
  // ==========================================
  function readHardoffShippingFromPage(settings) {
    const defaultShipping = Math.max(0, parseInt(settings?.hardoffShipping, 10) || 0);
    try {
      const wrapper = document.querySelector('.product-detail-postage-price');
      const main = document.querySelector('.product-detail-postage-price__main');
      if (!wrapper || !main) {
        return { shipping: defaultShipping, source: 'default' };
      }
      // 親要素の display:none をチェック（県選択前は非表示）
      const wrapperStyle = wrapper.getAttribute('style') || '';
      const isHidden = /display\s*:\s*none/i.test(wrapperStyle)
        || (window.getComputedStyle && window.getComputedStyle(wrapper).display === 'none');
      if (isHidden) {
        return { shipping: defaultShipping, source: 'default' };
      }
      const text = (main.textContent || '').trim();
      // 「送料無料」「無料」表記が出ているケースは送料 0 円として扱う（将来 DOM 仕様変化への防御）
      if (/送料無料|無料/.test(text)) {
        return { shipping: 0, source: 'page' };
      }
      // 「円」の直前の数値を取る（先頭の関係ない数字を誤認しないため）
      const match = text.match(/(\d[\d,]*)\s*円/);
      if (!match) {
        return { shipping: defaultShipping, source: 'default' };
      }
      const value = parseInt(match[1].replace(/,/g, ''), 10);
      if (!Number.isFinite(value) || value < 0) {
        return { shipping: defaultShipping, source: 'default' };
      }
      return { shipping: value, source: 'page' };
    } catch (error) {
      console.error('❌ Hardoff送料DOM読み取りエラー:', error);
      return { shipping: defaultShipping, source: 'default' };
    }
  }

  // ==========================================
  // Yahoo!ショッピング商品データ抽出
  // ==========================================
  function extractYahooShoppingProductData() {
    _log('=== Yahoo!ショッピングデータ抽出開始 ===');

    try {
      const url = window.location.href;

      // 商品名を取得（複数の方法で試行）
      let name = '';

      // 方法1: 標準的なセレクタ
      const nameSelectors = [
        'h1[class*="Product"]',
        'h1[class*="product"]',
        'h1[class*="Title"]',
        'h1[class*="title"]',
        'h1[class*="Name"]',
        'h1[class*="name"]',
        'h1.mdHeading1',
        'h1'
      ];

      for (const selector of nameSelectors) {
        const element = document.querySelector(selector);
        if (element) {
          const text = element.innerText?.trim() || '';
          if (text.length >= 10 && text.length <= 200) {
            // ナビゲーション要素を除外
            if (!text.match(/^(Yahoo|ヤフー|ショッピング|カテゴリ|ホーム|カート|検索|ログイン)/i)) {
              name = text;
              _log('✅ 商品名を取得:', name.substring(0, 50));
              break;
            }
          }
        }
      }

      // 方法2: meta og:titleから取得
      if (!name || name.trim() === '' || name.length < 5) {
        const ogTitle = document.querySelector('meta[property="og:title"]');
        if (ogTitle) {
          const content = ogTitle.getAttribute('content');
          if (content && content.length >= 10 && content.length <= 200) {
            name = content;
            _log('✅ og:titleから商品名を取得:', name.substring(0, 50));
          }
        }
      }

      // 方法3: document.titleから抽出
      if (!name || name.trim() === '' || name.length < 5) {
        const title = document.title;
        const parts = title.split(/[|｜]/);
        if (parts.length > 0) {
          const candidate = parts[0].trim();
          if (candidate.length >= 10 && candidate.length <= 200) {
            name = candidate;
            _log('✅ document.titleから商品名を取得:', name.substring(0, 50));
          }
        }
      }

      // クリーンアップ
      name = name.replace(/【[^】]*】/g, '').replace(/\[[^\]]*\]/g, '').trim();

      if (!name || name.length < 5) {
        console.error('❌ Yahoo!ショッピングの商品名を取得できませんでした');
        name = '商品名を取得できませんでした';
      }

      // 価格を取得
      let price = 0;
      let priceText = '';

      const priceSelectors = [
        'span[class*="Price_price"]',
        'span[class*="price"]',
        'div[class*="Price"]',
        'div[class*="price"]',
        'span.mdPriceValue',
        'p.mdPriceValue',
        '[data-testid="price"]',
        'meta[property="product:price:amount"]'
      ];

      for (const selector of priceSelectors) {
        const element = document.querySelector(selector);
        if (element) {
          if (element.tagName === 'META') {
            priceText = element.getAttribute('content');
          } else if (element.hasAttribute('data-price')) {
            priceText = element.getAttribute('data-price');
          } else {
            priceText = element.innerText?.trim();
          }

          if (priceText) {
            const num = extractNumber(priceText);
            if (num >= 1 && num <= 10000000) {
              price = num;
              _log('✅ 価格を取得:', price, '円');
              break;
            }
          }
        }
      }

      // 送料を取得
      const pageText = document.body.innerText;
      let shipping = 0;

      if (pageText.includes('送料無料') || pageText.includes('送料込み') || pageText.includes('送料込')) {
        shipping = 0;
        _log('✅ 送料: 無料');
      } else if (pageText.includes('送料') && !pageText.includes('送料無料')) {
        const shippingSelectors = [
          'span[class*="shipping"]',
          'span[class*="Shipping"]',
          'div[class*="shipping"]',
          'div[class*="Shipping"]',
          '[class*="postage"]',
          '[class*="delivery"]'
        ];

        for (const selector of shippingSelectors) {
          const element = document.querySelector(selector);
          if (element) {
            const text = element.innerText?.trim();
            if (text && text.includes('円')) {
              const num = extractNumber(text);
              if (num > 0 && num <= 5000) {
                shipping = num;
                _log('✅ 送料:', shipping, '円');
                break;
              }
            }
          }
        }
      }

      price = price + shipping;

      // 商品説明を取得（Yahoo!ショッピング用 - 商品情報テーブルを優先）
      let description = '';
      _log('🔍 Yahoo!ショッピング商品説明の取得を開始...');

      // 方法1: 「商品情報」セクションのテーブルから取得（最優先）
      _log('📊 方法1: テーブル要素を探索中...');
      const infoTables = document.querySelectorAll('table');
      _log(`見つかったテーブル数: ${infoTables.length}`);
      let productInfoText = '';

      for (let i = 0; i < infoTables.length; i++) {
        const table = infoTables[i];
        const text = table.innerText?.trim() || '';

        _log(`テーブル ${i + 1}:`, text.substring(0, 150));

        // 商品情報テーブルの特徴：「ブランド」を含む、または「原作」「シリーズ」「製品仕様」などを含む
        if (text.includes('ブランド') || text.includes('原作') || text.includes('シリーズ') ||
            text.includes('製品仕様') || text.includes('原型製作') || text.includes('コピーライト')) {

          _log(`✅ 商品情報テーブル候補を発見（テーブル ${i + 1}）:`, text.substring(0, 100));

          // テーブルの各行を抽出
          const rows = table.querySelectorAll('tr');
          _log(`  行数: ${rows.length}`);
          let infoLines = [];

          rows.forEach((row, rowIndex) => {
            // th と td の両方を取得
            const ths = row.querySelectorAll('th');
            const tds = row.querySelectorAll('td');

            _log(`  行 ${rowIndex + 1}: th=${ths.length}, td=${tds.length}`);

            if (ths.length > 0 && tds.length > 0) {
              // th と td がある場合
              const label = ths[0].innerText?.trim() || '';
              const value = tds[0].innerText?.trim() || '';

              if (label && value) {
                const cleanValue = value.replace(/\t/g, ' ').replace(/\n+/g, ' ').trim();
                infoLines.push(`${label}：${cleanValue}`);
                _log(`    抽出: ${label}：${cleanValue.substring(0, 50)}`);
              }
            } else if (tds.length >= 2) {
              // td が2つ以上ある場合
              const label = tds[0].innerText?.trim() || '';
              const value = tds[1].innerText?.trim() || '';

              if (label && value) {
                const cleanValue = value.replace(/\t/g, ' ').replace(/\n+/g, ' ').trim();
                infoLines.push(`${label}：${cleanValue}`);
                _log(`    抽出: ${label}：${cleanValue.substring(0, 50)}`);
              }
            } else if (tds.length === 1) {
              // td が1つだけの場合（解説など）
              const content = tds[0].innerText?.trim() || '';
              if (content && content.length > 10 && !content.includes('商品情報')) {
                infoLines.push(content);
                _log(`    単一セル: ${content.substring(0, 50)}`);
              }
            }
          });

          if (infoLines.length > 0) {
            // §18 (v1.4.9) 全プラットフォーム段落統一
            productInfoText = infoLines.join(' | ')
              .replace(/\r\n/g, ' ').replace(/\r/g, ' ').replace(/\n/g, ' ')
              .replace(/\u2028/g, ' ').replace(/\u2029/g, ' ')
              .replace(/\t/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();
            _log(`✅ 商品情報を${infoLines.length}行取得しました`);
            _log('取得内容:', productInfoText.substring(0, 300));
            break;
          }
        }
      }

      if (productInfoText && productInfoText.length >= 20) {
        description = productInfoText;
        _log('✅ 商品情報テーブルから説明文を取得（最終確認）:', description.substring(0, 200));
      } else {
        _log('⚠️ 方法1では商品情報を取得できませんでした');
      }

      // 方法2: ページ上部の「商品情報」テキストブロックを取得
      if (!description || description.length < 50) {
        _log('⚠️ テーブルから取得できませんでした。テキストブロックを探します...');

        // 「商品情報」というヘッダーの後に続くコンテンツを探す
        const allElements = document.querySelectorAll('*');
        let foundProductInfo = false;
        let collectedText = [];

        for (const el of allElements) {
          const text = el.innerText?.trim() || '';

          // 「商品情報」というテキストを含む要素を見つける
          if (!foundProductInfo && text === '商品情報') {
            foundProductInfo = true;
            _log('✅ 「商品情報」ヘッダーを発見');
            continue;
          }

          // 商品情報セクションの後のコンテンツを収集
          if (foundProductInfo) {
            // 次のセクション（ランキング、レビューなど）に到達したら終了
            if (text.match(/^(ランキング|レビュー|口コミ|おすすめ|関連商品|買い物かご)/)) {
              break;
            }

            // 商品情報らしいテキストを収集
            if (text.length >= 10 && text.length < 1000) {
              // ショップの宣伝文句を除外
              if (!text.includes('格安通販店') && !text.includes('当店限定商品')) {
                collectedText.push(text);

                // 十分な情報が集まったら終了
                if (collectedText.join('\n').length >= 500) {
                  break;
                }
              }
            }
          }
        }

        if (collectedText.length > 0) {
          // §18 (v1.4.9) 全プラットフォーム段落統一
          description = collectedText.join(' | ')
            .replace(/\r\n/g, ' ').replace(/\r/g, ' ').replace(/\n/g, ' ')
            .replace(/\u2028/g, ' ').replace(/\u2029/g, ' ')
            .replace(/\t/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          _log(`✅ テキストブロックから${collectedText.length}個の要素を取得:`, description.substring(0, 200));
        }
      }

      // 方法3: 一般的なセレクタから取得
      if (!description || description.length < 50) {
        _log('⚠️ 商品情報セクションが見つかりませんでした。一般的なセレクタを試します...');

        const generalSelectors = [
          '#detailBox',
          '.mdProductDetailBox',
          '[class*="Detail"]',
          '[class*="detail"]',
          '[class*="Spec"]',
          '[class*="spec"]'
        ];

        // 除外すべき要素
        const excludeSelectors = [
          '.review', '.reviews', '[class*="review"]',
          '.recommend', '[class*="recommend"]',
          '.ranking', '[class*="ranking"]',
          'nav', '[class*="nav"]',
          '.breadcrumb', '[class*="breadcrumb"]',
          'header', 'footer',
          '[class*="Cart"]', '[class*="Button"]'
        ];

        for (const selector of generalSelectors) {
          const el = document.querySelector(selector);
          if (el) {
            const clone = el.cloneNode(true);

            // 除外要素を削除
            excludeSelectors.forEach(excludeSelector => {
              clone.querySelectorAll(excludeSelector).forEach(node => node.remove());
            });

            let text = clone.innerText?.trim() || '';

            // ショップの宣伝を除外
            if (!text.includes('格安通販店') && text.length >= 100 && text.length < 5000) {
              description = text;
              _log(`✅ セレクタ ${selector} から取得:`, text.substring(0, 200));
              break;
            }
          }
        }
      }

      // 方法4: 最終フォールバック - ページ全体から商品スペックを抽出
      if (!description || description.length < 50) {
        _log('⚠️ 最終フォールバック：ページ全体から商品情報を探します...');

        const bodyText = document.body.innerText || '';
        const lines = bodyText.split('\n');
        let relevantLines = [];

        // 商品スペックに関連する行を抽出
        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed.length < 5 || trimmed.length > 500) continue;

          // 商品情報らしいキーワードを含む行
          if (trimmed.match(/^(ブランド|原作|シリーズ|作者|原型製作|コピーライト|製品仕様|サイズ|備考|解説|検索ワード)[:：]/)) {
            relevantLines.push(trimmed);
          }
        }

        if (relevantLines.length > 0) {
          // §18 (v1.4.9) 全プラットフォーム段落統一
          description = relevantLines.join(' | ')
            .replace(/\r\n/g, ' ').replace(/\r/g, ' ').replace(/\n/g, ' ')
            .replace(/\u2028/g, ' ').replace(/\u2029/g, ' ')
            .replace(/\t/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          _log(`✅ ページ全体から${relevantLines.length}行の商品情報を抽出`);
        }
      }

      if (!description || description.length < 20) {
        console.error('❌ 商品説明を取得できませんでした');
        description = '商品説明を取得できませんでした';
      } else {
        _log(`✅ 最終的な商品説明（${description.length}文字）:`, description.substring(0, 300));
      }

      // 販売者情報を取得
      let seller = '';
      const sellerSelectors = [
        'a[class*="Store"]',
        'a[class*="store"]',
        'a[class*="Shop"]',
        'a[class*="shop"]',
        'a[class*="Seller"]',
        'a[class*="seller"]',
        '[class*="StoreName"]',
        '[class*="storeName"]',
        '[class*="ShopName"]',
        '[class*="shopName"]'
      ];

      for (const selector of sellerSelectors) {
        const element = document.querySelector(selector);
        if (element) {
          seller = element.innerText?.trim() || '';
          if (seller && seller.length > 0 && seller.length < 100) {
            _log('✅ 販売者:', seller);
            break;
          }
        }
      }

      if (!seller) {
        // URLから店舗名を抽出（store.shopping.yahoo.co.jp/店舗名/商品ID.html）
        const urlMatch = url.match(/store\.shopping\.yahoo\.co\.jp\/([^\/]+)/);
        if (urlMatch) {
          seller = urlMatch[1];
          _log('✅ URLから販売者を抽出:', seller);
        } else {
          seller = '出品者情報なし';
        }
      }

      // 画像URLを取得（最大20枚）
      const imageUrls = [];

      // 方法1: 商品画像のセレクタから取得
      const imageSelectors = [
        'img[class*="Product"]',
        'img[class*="product"]',
        'img[class*="Item"]',
        'img[class*="item"]',
        'img[class*="Thumbnail"]',
        'img[class*="thumbnail"]',
        'img[data-index]',
        '[class*="Gallery"] img',
        '[class*="gallery"] img'
      ];

      const galleryImages = document.querySelectorAll(imageSelectors.join(','));
      galleryImages.forEach(img => {
        const url = img.src || img.getAttribute('data-src') || img.getAttribute('data-original');
        if (url && url.startsWith('http') && !imageUrls.includes(url)) {
          // 小さすぎる画像は除外（アイコンなど）
          if (!url.includes('icon') && !url.includes('banner') && !url.includes('logo') && !url.includes('btn')) {
            _log(`📷 Yahoo!ショッピング画像: ${url}`);
            imageUrls.push(url);
            if (imageUrls.length >= 20) return;
          }
        }
      });

      // 方法2: og:imageもフォールバックとして追加
      if (imageUrls.length === 0) {
        const ogImage = document.querySelector('meta[property="og:image"]');
        if (ogImage) {
          const url = ogImage.getAttribute('content');
          if (url) {
            _log(`🖼️ Yahoo!ショッピングOG画像: ${url}`);
            imageUrls.push(url);
          }
        }
      }

      const imageUrl = imageUrls.join(',');
      _log(`✅ Yahoo!ショッピング画像URL確定（${imageUrls.length}枚）:`, imageUrl.substring(0, 100));

      _log('=== Yahoo!ショッピング抽出結果 ===');
      _log('プラットフォーム: yahooshopping');
      _log('商品名:', name);
      _log('価格:', price, '円（本体 + 送料:', shipping, '円）');
      _log('商品詳細（長さ）:', description.length);
      _log('出品者:', seller);
      _log('画像URL数:', imageUrls.length);

      if (!name || name.trim() === '') {
        return { error: '商品名が取得できませんでした。' };
      }

      if (!price || price === 0) {
        return {
          error: '価格が取得できませんでした。\n\n取得できたデータ:\n商品名: ' + name
        };
      }

      _log('✅ 抽出成功');
      return {
        platform: 'yahoo_shopping',
        url: url,
        price: price,
        name: name,
        description: description || '商品詳細なし',
        seller: seller || '出品者情報なし',
        imageUrl: imageUrl || ''
      };

    } catch (error) {
      console.error('❌ Yahoo!ショッピング抽出エラー:', error);
      return { error: 'データの抽出に失敗しました: ' + error.message };
    }
  }

  // ==========================================
  // 外部リンクボタン機能（商品ページのみ）
  // ==========================================
  _log('🔗 外部リンク機能を初期化');

  if (typeof initExternalLinksForProduct === 'function') {
    initExternalLinksForProduct(currentSite);
    _log('✅ 外部リンク機能を開始:', currentSite);
  } else {
    _log('⚠️ 外部リンク機能が読み込まれていません');
  }

  // 巡回君からの問い合わせに答えてよい状態（初回の読み取り・画面の準備がすべて終わった。以降の const も初期化済み）
  _junkaiReadyAt = Date.now();
  _junkaiReady = true;

})();
