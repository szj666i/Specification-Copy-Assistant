/* MAIN world 探测脚本：只读页面自身数据（window / React 组件里的 SKU 列表、供应商、商品标题），
   通过 postMessage 回传给隔离世界的 extractor1688.js。
   不修改页面 DOM、不调用页面私有接口；仅在 DOM 提取失败时作为兜底数据源。 */
(() => {
  'use strict';
  if (window.__SKU_COPIER_PROBE__) return;
  if (!/detail\.1688\.com$/i.test(location.hostname) || !/^\/offer\//.test(location.pathname)) return;
  window.__SKU_COPIER_PROBE__ = true;

  const FLAG = '__skuCopierProbe';
  const TYPE_DATA = 'SKU_COPIER_PROBE_DATA';
  const TYPE_REQUEST = 'SKU_COPIER_PROBE_REQUEST';

  const decodeEntities = value => String(value ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&gt;/gi, '>').replace(/&lt;/gi, '<')
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
  const clean = value => decodeEntities(value).replace(/[\u200B-\u200D\uFEFF\u00A0]/g, ' ').replace(/\s+/g, ' ').trim();
  const toNumber = value => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string') {
      const match = value.replace(/[,，\s]/g, '').match(/-?\d+(?:\.\d+)?/);
      return match ? Number(match[0]) : null;
    }
    return null;
  };
  const pick = (obj, keys) => {
    for (const key of keys) {
      const value = obj[key];
      if (value !== undefined && value !== null && value !== '') return value;
    }
    return null;
  };

  const ID_KEYS = ['skuId', 'sku_id', 'skuID', 'specId', 'spec_id'];
  const NAME_KEYS = ['specAttrs', 'specText', 'specName', 'spec_attr', 'attributes', 'attrText', 'skuName', 'sku_name', 'propName'];
  const PRICE_KEYS = ['price', 'skuPrice', 'sku_price', 'salePrice', 'promotionPrice', 'offerPrice'];
  const STOCK_KEYS = ['canBookCount', 'can_book_count', 'stock', 'stockCount', 'inventory', 'leftCount'];
  const SUPPLIER_KEYS = /^(?:company_?name|companyTitle|seller_?name|shop_?name|supplier_?name|merchant_?name|store_?name|member_?name)$/i;
  const TITLE_KEYS = /^(?:subject|offer_?title|offerSubject|product_?title|goods_?title)$/i;
  const COMPANY_RE = /(?:有限责任公司|股份有限公司|有限公司|集团|合作社|经营部|商行|商贸|贸易|实业|供应链|工厂|厂|工作室|旗舰店|专卖店|专营店|官方店|企业店|店)$/;
  const JUNK_SPEC = /^(?:购买数量|数量|库存|现货|价格|单价|已选|已售|销量|好评|评价|规格|尺码|尺寸|颜色|花色|型号|款式|更多|展开|收起|查看|全部|选择|请选择)$/;
  const NON_SPEC_VALUE_KEYS = new Set([...ID_KEYS, ...PRICE_KEYS, ...STOCK_KEYS,
    'id', 'offerId', 'offer_id', 'image', 'img', 'pic', 'picture', 'url', 'imageUrl', 'skuImage', 'specImage']);

  // 规格属性可能是字符串、JSON 字符串、数组或对象，统一成「白色 - XL」这样的可读文本。
  const attrTextRaw = raw => {
    if (raw === null || raw === undefined) return '';
    if (typeof raw === 'string') {
      const text = clean(raw);
      if (!text) return '';
      if (text[0] === '{' || text[0] === '[') {
        try { return attrText(JSON.parse(text)); } catch { return text; }
      }
      if (/[:：]/.test(text)) {
        const parts = text.split(/[;；,，|、]/).map(part => {
          const pieces = part.split(/[:：]/);
          return clean(pieces.length > 1 ? pieces.slice(1).join(':') : part);
        }).filter(Boolean);
        if (parts.length) return parts.join(' - ');
      }
      return text;
    }
    if (Array.isArray(raw)) return raw.map(attrText).filter(Boolean).join(' - ');
    if (typeof raw === 'object') {
      const parts = [];
      let entries = [];
      try { entries = Object.entries(raw); } catch { return ''; }
      for (const [key, value] of entries) {
        if (NON_SPEC_VALUE_KEYS.has(key)) continue;
        const text = typeof value === 'string' ? clean(value)
          : (value && typeof value === 'object' ? attrText(value) : '');
        if (text && text.length <= 60) parts.push(text);
      }
      return parts.join(' - ');
    }
    return '';
  };
  // 1688 的 specAttrs 用「>」分隔多个维度值，统一成「白色 - XL」。
  const attrText = raw => clean(attrTextRaw(raw).replace(/\s*>\s*/g, ' - '));

  // 版型无关：只要对象同时带 SKU 标识、规格属性和价格/库存，就认为是页面自己的 SKU 数据。
  const readSku = obj => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    const id = pick(obj, ID_KEYS);
    if (id === null || typeof id === 'object') return null;
    const nameRaw = pick(obj, NAME_KEYS);
    if (nameRaw === null) return null;
    const text = attrText(nameRaw);
    if (!text || text.length > 80 || /[¥￥]/.test(text) || JUNK_SPEC.test(text)) return null;
    const price = toNumber(pick(obj, PRICE_KEYS));
    const stock = toNumber(pick(obj, STOCK_KEYS));
    if (price === null && stock === null) return null;
    return { id: String(id), text, price, stock };
  };

  const validSupplier = value => {
    const text = clean(value);
    if (!text || text.length < 4 || text.length > 52) return false;
    if (/[¥￥]|https?:\/\//.test(text) || /^\d/.test(text)) return false;
    return COMPANY_RE.test(text);
  };
  const validTitle = value => {
    const text = clean(value);
    return !!text && text.length >= 8 && text.length <= 160 && !/[¥￥]/.test(text);
  };

  const SKIP_KEYS = new Set(['window', 'document', 'navigator', 'location', 'history', 'screen', 'performance',
    'top', 'parent', 'self', 'frames', 'localStorage', 'sessionStorage', 'indexedDB', 'caches', 'crypto',
    'console', 'chrome', 'browser']);
  const SEED_KEYS = ['__INITIAL_STATE__', '__PAGE_DATA__', '__page__data__', '_PAGE_DATA_', 'g_config', '__data__',
    'rawData', 'offerData', 'skuData', '__offerDetail', '__INITIAL_DATA__', 'initData', 'pageData', 'detailData'];
  const MAX_NODES = 15000;
  const MAX_MS = 1200;
  const MAX_SKUS = 300;

  const scan = () => {
    const skus = new Map();
    const suppliers = [];
    const titles = [];
    const seen = new WeakSet();
    const started = Date.now();
    let nodes = 0;
    let error = '';
    const budgetOk = () => nodes < MAX_NODES && Date.now() - started < MAX_MS;

    const walk = (root, maxDepth) => {
      if (!root || typeof root !== 'object') return;
      const queue = [{ value: root, depth: 0 }];
      while (queue.length && budgetOk()) {
        const { value, depth } = queue.shift();
        nodes += 1;
        if (depth >= maxDepth) continue;
        let keys = [];
        try { keys = Array.isArray(value) ? Object.keys(value).slice(0, 500) : Object.keys(value); } catch { continue; }
        for (const key of keys) {
          if (!budgetOk()) break;
          try {
            if (SKIP_KEYS.has(key)) continue;
            const child = value[key];
            if (child === null || child === undefined) continue;
            const type = typeof child;
            if (type === 'string') {
              if (SUPPLIER_KEYS.test(key)) {
                if (validSupplier(child)) suppliers.push({ text: clean(child), depth });
              } else if (TITLE_KEYS.test(key) && depth <= 4) {
                if (validTitle(child)) titles.push({ text: clean(child), depth });
              }
              continue;
            }
            if (type !== 'object' || child === window) continue;
            if (typeof child.nodeType === 'number') continue;
            const sku = readSku(child);
            if (sku) {
              const mapKey = sku.id + '|' + sku.text;
              if (!skus.has(mapKey) && skus.size < MAX_SKUS) skus.set(mapKey, sku);
            }
            if (!seen.has(child)) {
              seen.add(child);
              queue.push({ value: child, depth: depth + 1 });
            }
          } catch { continue; }
        }
      }
    };

    // 1) 常见的页面数据挂载点优先，再广度遍历 window 自身。
    try {
      for (const key of SEED_KEYS) {
        try {
          const value = window[key];
          if (value && typeof value === 'object') walk(value, 8);
        } catch { /* getter 抛错时跳过 */ }
      }
      walk(window, 6);
    } catch (e) { error = String(e && e.message || e); }

    // 2) React/Vue 组件实例：SKU 列表常挂在组件 props/state 上，DOM 上读不到名称时从这里取。
    try {
      const fiberKey = el => {
        let keys = [];
        try { keys = Object.keys(el); } catch { return ''; }
        return keys.find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$') ||
          k.startsWith('__vueParentComponent') || k.startsWith('__vue_app__')) || '';
      };
      const roots = [...document.querySelectorAll('[class*="sku-selection" i],[class*="skuSelection" i],[class*="sku-module" i],[class*="expand-view-item" i],[class*="sku-filter-button" i]')].slice(0, 40);
      if (!roots.length && document.body) roots.push(document.body);
      const fiberSeen = new WeakSet();
      const queue = [];
      for (const el of roots) {
        const key = fiberKey(el);
        if (!key) continue;
        let fiber = null;
        try { fiber = el[key]; } catch { continue; }
        if (fiber && typeof fiber === 'object' && !fiberSeen.has(fiber)) { fiberSeen.add(fiber); queue.push(fiber); }
      }
      let visited = 0;
      while (queue.length && visited < 1200 && budgetOk()) {
        const fiber = queue.shift();
        visited += 1;
        for (const key of ['memoizedProps', 'memoizedState', 'pendingProps', 'stateNode']) {
          let value = null;
          try { value = fiber[key]; } catch { continue; }
          if (value && typeof value === 'object' && typeof value.nodeType !== 'number') walk(value, 8);
        }
        for (const next of [fiber.child, fiber.sibling, fiber.return, fiber.alternate]) {
          if (next && typeof next === 'object' && !fiberSeen.has(next)) { fiberSeen.add(next); queue.push(next); }
        }
      }
    } catch (e) { error = error || String(e && e.message || e); }

    const strong = text => /(?:有限责任公司|股份有限公司|有限公司|经营部|商行|合作社)$/.test(text);
    suppliers.sort((a, b) => a.depth - b.depth || Number(strong(b.text)) - Number(strong(a.text)) || b.text.length - a.text.length);
    titles.sort((a, b) => a.depth - b.depth || b.text.length - a.text.length);
    return {
      skus: [...skus.values()],
      supplier: suppliers.length ? suppliers[0].text : '',
      title: titles.length ? titles[0].text : '',
      scanned: { nodes, ms: Date.now() - started },
      error
    };
  };

  const post = payload => {
    try { window.postMessage({ [FLAG]: true, type: TYPE_DATA, payload }, '*'); } catch { /* 忽略 */ }
  };
  const run = () => {
    let payload;
    try { payload = scan(); } catch (e) {
      payload = { skus: [], supplier: '', title: '', scanned: { nodes: 0, ms: 0 }, error: String(e && e.message || e) };
    }
    post(payload);
  };

  window.addEventListener('message', event => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data[FLAG] !== true || data.type !== TYPE_REQUEST) return;
    run();
  });

  run();
  setTimeout(run, 2000);
  setTimeout(run, 6000);
})();
