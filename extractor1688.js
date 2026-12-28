/* Pure DOM extractor, no page-private JS/API access. Available in content-script isolated world. */
(() => {
  'use strict';
  const normal = s => String(s ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const txt = el => normal(el?.textContent);
  const isHidden = el => {
    if (!el || el.closest('[hidden],template,[aria-hidden="true"]')) return true;
    const st = getComputedStyle(el);
    return st.display === 'none' || st.visibility === 'hidden';
  };
  const safeAll = (root, selector) => {
    if (!selector) return [];
    try { return [...root.querySelectorAll(selector)].filter(el => !isHidden(el) &&
      !el.closest('[data-sku1688-host],#sku-copier-panel,#sku-copier-badge,#sku-copier-toast')); }
    catch { return []; }
  };
  // ===== 页面自身数据兜底（由 MAIN world 的 page-probe.js 通过 postMessage 回传） =====
  // 只在 DOM 读不到规格名/供应商时使用，不改变已验证的 DOM 提取结果。
  const PROBE_FLAG = '__skuCopierProbe';
  const PROBE_DATA = 'SKU_COPIER_PROBE_DATA';
  const PROBE_REQUEST = 'SKU_COPIER_PROBE_REQUEST';
  let pageData = null;
  let lastProbeRequest = 0;
  window.addEventListener('message', event => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data[PROBE_FLAG] !== true || data.type !== PROBE_DATA) return;
    const payload = data.payload;
    if (!payload || typeof payload !== 'object' || !Array.isArray(payload.skus)) return;
    pageData = { skus: payload.skus, supplier: normal(payload.supplier), title: normal(payload.title) };
  });
  const requestPageData = () => {
    const now = Date.now();
    if (now - lastProbeRequest < 2000) return;
    lastProbeRequest = now;
    try { window.postMessage({ [PROBE_FLAG]: true, type: PROBE_REQUEST }, '*'); } catch { /* 忽略 */ }
  };
  const pageSkus = () => (pageData && Array.isArray(pageData.skus) ? pageData.skus : []);
  const pageTitle = () => (pageData ? pageData.title : '');

  const COLOR_LABEL = /^(?:花色|颜色|颜色分类|款式|色号|颜色型号|Color)\s*[:：]?$/i;
  const selection = '[aria-selected="true"],[aria-pressed="true"],[data-state="checked"],[class*="selected" i],[class*="active" i],[class*="checked" i],[class*="chosen" i],[class*="current" i]';
  const colorOption = 'button,[role="option"],[role="radio"],label,li,[class*="sku-item"],[class*="prop-item"],[class*="value-item"],[class*="select-item"],[class*="spec-item"],[class*="color-item"],[class*="colorItem"]';
  // 轮播、页签、导航等元素常带 active/current 类名，但它们不是规格选项。
  const nonOptionClass = /(?:slick|swiper|carousel|ant-carousel|ant-tabs|tab-bar|tabbar|nav|menu|breadcrumb|modal|tooltip|pagination|collapse)/i;
  const junkOptionText = /^(?:已售|已拼|已选|销量|好评|评价|复购|加购|库存|现货|价格|单价|包邮|代发|同款|推荐|详情|视频|图片|规格|颜色|花色|尺码|尺寸|型号|款式|色号|选择|请选择|更多|展开|收起|查看|全部|数量|购买数量|立即|加入|购物车|确定|取消|新品|热销|预售|限时|优惠|活动|官方|自营)$/;
  const statLikeText = /(?:已售|已拼|销量|好评|评价|复购|加购|退款|库存|现货)/;
  const plausibleColor = value => {
    if (!value || value.length > 40) return false;
    if (/[¥￥]/.test(value) || junkOptionText.test(value)) return false;
    if (statLikeText.test(value) && /\d/.test(value)) return false;
    return true;
  };
  const skuModuleRoot = () => safeAll(document, '[class*="sku-selection" i],[class*="skuSelection" i],[class*="sku-module" i]')[0] || null;
  const hasQtyControl = el => !!el.querySelector('input,[role="spinbutton"]') || hasControls(el);
  // 同时带价格/库存与数量控件的祖先是「规格行」，其中的文字由 specText 负责，不能当成花色。
  const inQuantityRow = (node, boundary) => {
    for (let p = node, depth = 0; p && depth < 8; p = p.parentElement, depth++) {
      if (boundary && p === boundary) break;
      if (hasQtyControl(p) && /(?:[¥￥]\s*\d|库存|现货)/.test(txt(p))) return true;
    }
    return false;
  };
  function skuModuleRows() {
    const rows = [];
    for (const mod of safeAll(document, '[class*="sku-selection" i],[class*="skuSelection" i],[class*="sku-module" i]')) {
      for (const row of safeAll(mod, '[class*="expand-view-item" i],[class*="sku-row" i],[class*="spec-row" i],[class*="prop-row" i],[class*="sku-item-wrapper" i],[class*="sku-list-item" i],[class*="single-sku-list-wrap" i]')) rows.push(row);
    }
    return rows;
  }
  function productTitle() {
    const selectors = ['[class*="od-title" i] [class*="title-content" i]', '[class*="module-od-title" i] h1', 'h1'];
    for (const selector of selectors) {
      for (const el of safeAll(document, selector)) {
        const value = txt(el);
        if (value.length >= 4 && value.length <= 160 && !/(?:有限公司|有限责任公司|股份有限公司|经营部|商行|合作社|集团|工厂)$/.test(value)) return value;
      }
    }
    return normal(document.title).replace(/\s*[-–|]\s*阿里巴巴.*$/, '');
  }
  // 拼接多个维度值：相同或互相包含的名称只保留更完整的一个。
  const joinParts = values => {
    const parts = [];
    for (const raw of values) {
      const value = normal(raw);
      if (!value) continue;
      if (parts.some(p => p === value || p.includes(value))) continue;
      const inside = parts.findIndex(p => value.includes(p));
      if (inside >= 0) { parts[inside] = value; continue; }
      parts.push(value);
    }
    return parts.join(' - ');
  };
  const maybeRedBorder = el => {
    const s = getComputedStyle(el);
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      if (parseFloat(s[`border${side}Width`]) < 1) continue;
      const c = s[`border${side}Color`].match(/rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/i);
      if (c && +c[1] > 150 && +c[1] > +c[2] * 1.6 && +c[1] > +c[3] * 1.4) return true;
    }
    return false;
  };
  const optionText = el => {
    if (!el) return '';
    // Title is frequently the color swatch's full text. Visible label beats image filename.
    const bits = [
      ...safeAll(el, '[class*="text"], [class*="name"], span').map(txt).filter(s => s && s.length <= 65),
      txt(el),
      el.getAttribute('title'),
      el.querySelector('img')?.getAttribute('alt')
    ].map(normal);
    return bits.find(v => v && v.length <= 65 && !COLOR_LABEL.test(v) &&
      !/^(?:已选|规格|颜色|花色|更多|查看)$/.test(v) && !/[¥￥]/.test(v)) || '';
  };
  function selectedIn(root, accept) {
    const found = [];
    // Prefer marked options, avoid selecting an entire section with 'active' in its class name.
    const marked = safeAll(root, selection);
    for (const el of marked) {
      if (el === root || el.querySelectorAll(colorOption).length > 3) continue;
      if (accept && !accept(el)) continue;
      const value = optionText(el);
      if (value) found.push({ value, node: el, rank: 20 + (el.matches(colorOption) ? 10 : 0) });
    }
    // Some 1688 skins indicate selection with a red border, not a class.
    for (const el of safeAll(root, colorOption)) {
      if (el.querySelectorAll(colorOption).length > 3 || !maybeRedBorder(el)) continue;
      if (accept && !accept(el)) continue;
      const value = optionText(el);
      if (value) found.push({ value, node: el, rank: 12 });
    }
    found.sort((a,b) => b.rank - a.rank || a.value.length - b.value.length);
    return found[0] || null;
  }
  // 同一维度允许同时选中多个（如颜色可多选），按选项在页面上的顺序全部返回。
  function selectedAll(root, accept) {
    const picked = [];
    for (const option of safeAll(root, swatchOption).filter(accept)) {
      const marked = option.matches(selection) || safeAll(option, selection).length > 0;
      if (!marked && !maybeRedBorder(option)) continue;
      const value = optionText(option);
      if (!value || !plausibleColor(value)) continue;
      if (picked.some(p => p.value === value)) continue;
      picked.push({ value, node: option });
    }
    return picked;
  }
  function getColor(config) {
    if (config.colorSelected) {
      const roots = safeAll(document, config.colorSelected);
      for (const el of roots) {
        const node = el.matches(selection) ? el : (safeAll(el, selection)[0] || el);
        const v = optionText(node);
        if (v) return { value: v, source: '自定义颜色选择器' };
      }
    }
    // 新版 1688 把颜色直接渲染成带数量框的规格行，没有独立花色区；只在 SKU 模块内找真正的选中项。
    const module = skuModuleRoot();
    const scope = module || document;
    const accept = el => {
      const cls = typeof el.className === 'string' ? el.className : '';
      if (nonOptionClass.test(cls)) return false;
      return !inQuantityRow(el, module);
    };
    const labels = safeAll(scope, 'span,dt,div,li,strong,label,h3,h4')
      .filter(el => (el.children.length < 3) && COLOR_LABEL.test(txt(el)) && txt(el).length <= 12);
    for (const lab of labels) {
      let wrapper = lab;
      for (let level = 0; level < 6 && wrapper; level++, wrapper = wrapper.parentElement) {
        if (module && !module.contains(wrapper)) break;
        const t = txt(wrapper);
        if (t.length > 700) break;
        const selected = selectedIn(wrapper, accept);
        if (selected && selected.node !== lab && !lab.contains(selected.node) && plausibleColor(selected.value)) {
          return { value: selected.value, source: `花色区域自动识别 (${level}层)` };
        }
      }
    }
    // Sometimes label wrappers do not include the selected item; try a small common ancestor.
    for (const marked of safeAll(scope, selection)) {
      if (!accept(marked)) continue;
      const v = optionText(marked);
      if (!v || !plausibleColor(v) || !marked.closest(colorOption)) continue;
      let p = marked.parentElement;
      for (let i = 0; p && i < 5; i++, p = p.parentElement) {
        if (module && !module.contains(p)) break;
        if (txt(p).length > 800) break;
        if (/花色|颜色分类|颜色/.test(txt(p)) && !/库存\s*\d+/.test(txt(p))) {
          return { value: v, source: '选中标记兜底' };
        }
      }
    }
    return { value: '', source: '未找到选中的颜色' };
  }

  const qtyClass = /count|qty|quantity|number|amount|stepper|counter|input|num|计数|数量/i;
  const plus = /^(?:\+|＋|加|增加|add)$/i;
  const minus = /^(?:-|−|－|减|减少|subtract)$/i;
  const controlBtn = 'button,[role="button"],[class*="plus" i],[class*="minus" i],[class*="add" i],[class*="reduce" i]';
  const actionName = node => normal([txt(node), node.getAttribute('aria-label'), node.getAttribute('title'), node.className && typeof node.className === 'string' ? node.className : ''].join(' '));
  const hasControls = group => {
    const children = safeAll(group, controlBtn);
    let pos = false, neg = false;
    for (const el of children) {
      const content = txt(el);
      const desc = actionName(el);
      if (plus.test(content) || /(?:\bplus\b|\badd\b|增加|加号)/i.test(desc)) pos = true;
      if (minus.test(content) || /(?:\bminus\b|\breduce\b|减少|减号)/i.test(desc)) neg = true;
    }
    return pos && neg;
  };
  const looksQty = el => {
    if (el.matches('[role="spinbutton"]')) return true;
    let p = el;
    for (let d = 0; p && d < 4; d++, p = p.parentElement) {
      if (hasControls(p) && txt(p).length < 125) return true;
      if (qtyClass.test(typeof p.className === 'string' ? p.className : '') && /^(?:\d+)$/.test(String(el.value ?? ''))) return true;
    }
    return false;
  };
  function parseQty(value) {
    const s = normal(value);
    if (!/^\d{1,6}$/.test(s)) return null;
    const n = Number(s);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }
  function getControls(scope, customQty) {
    const controls = [];
    const seen = new Set();
    const add = (node, qty, from) => {
      if (qty === null || !node || seen.has(node)) return;
      seen.add(node); controls.push({ node, quantity: qty, source: from });
    };
    if (customQty) {
      for (const el of safeAll(scope, customQty)) {
        const qty = parseQty(el.matches('input,textarea,[role="spinbutton"]') ? (el.value ?? el.getAttribute('aria-valuenow') ?? txt(el)) : txt(el));
        add(el, qty, '自定义数量选择器');
      }
      return controls;
    }
    for (const el of safeAll(scope, 'input,[role="spinbutton"]')) {
      const qty = parseQty(el.getAttribute('aria-valuenow') ?? el.value ?? txt(el));
      if (qty !== null && looksQty(el)) add(el, qty, '数量输入框');
    }
    // For widgets where the number is a div/span between +/- controls.
    const groups = new Set();
    for (const btn of safeAll(scope, controlBtn)) {
      const label = txt(btn);
      if (!plus.test(label) && !minus.test(label) && !/plus|minus|reduce|add/i.test(actionName(btn))) continue;
      let p = btn.parentElement;
      for (let d = 0; p && d < 4; d++, p = p.parentElement) {
        if (txt(p).length > 125) break;
        if (hasControls(p)) { groups.add(p); break; }
      }
    }
    for (const group of groups) {
      if (safeAll(group, 'input,[role="spinbutton"]').some(el => seen.has(el))) continue;
      const qtyNodes = safeAll(group, 'span,div,[class*="number"],[class*="count"],[class*="value"],input')
        .filter(el => el.children.length <= 1 && !el.matches('button,[role="button"]'));
      // Prefer the smallest exact number node not contained in a + or - button.
      const matching = qtyNodes.filter(el => parseQty(txt(el)) !== null && !el.closest(controlBtn));
      matching.sort((a,b) => txt(a).length - txt(b).length);
      if (matching[0]) add(matching[0], parseQty(txt(matching[0])), '加减按钮中的数量');
    }
    return controls;
  }
  function findRow(node) {
    let p = node;
    let fallback = null;
    for (let depth = 0; p && depth < 10; depth++, p = p.parentElement) {
      const t = txt(p);
      if (t.length > 900) break;
      const price = /[¥￥]\s*\d/.test(t);
      const stock = /(?:库存|现货)\s*\d/i.test(t);
      if (price && t.length < 500 && (stock || depth > 1)) return p;
      if (!fallback && t.length < 250 && /(?:cm|mm|厘米|规格|尺码|型号|米长)/i.test(t) &&
          /(?:库存|现货|[¥￥])/i.test(t)) fallback = p;
    }
    return fallback;
  }
  // 规格名节点：先新版 item-label，再其他 1688 版型（sku-item-name / single-sku-title 等）。
  const specLabelSelectors = [
    '[class*="item-label" i],[class*="sku-name" i],[class*="skuName"],[class*="prop-name" i],[class*="propName"],[class*="spec-name" i],[class*="specName"],[class*="value-name" i]',
    '[class*="item-name" i],[class*="sku-title" i],[class*="prop-item-text" i],[class*="label-name" i],[class*="normal-text" i]'
  ];
  const specJunk = /^(?:购买数量|数量|库存|现货|价格|单价|已选|已售|销量|好评|评价|规格|尺码|尺寸|颜色|花色|型号|款式|更多|展开|收起|查看|全部)$/;
  const validSpec = value => !!value && value.length <= 140 && !/^\d+$/.test(value) &&
    !/[¥￥]/.test(value) && !specJunk.test(value) && !COLOR_LABEL.test(value);
  // 明确的规格名节点允许纯数字（鞋码 35、40 等），启发式文本仍要求非纯数字。
  const validSpecLabel = value => !!value && value.length <= 140 && !/[¥￥]/.test(value) &&
    !specJunk.test(value) && !COLOR_LABEL.test(value) && !/^(?:库存|现货)/.test(value);
  function specText(row, specSelector) {
    if (specSelector) {
      const exact = safeAll(row, specSelector)[0];
      if (exact) return txt(exact);
    }
    // 新版 1688 详情页把规格名放在 span.item-label 中，优先直接读取，避免启发式误判。
    for (const selector of specLabelSelectors) {
      const labelText = safeAll(row, selector)
        .filter(el => !el.closest('button,[role="button"]'))
        .map(txt).find(validSpecLabel);
      if (labelText) return labelText;
    }
    const leafTexts = safeAll(row, 'span,div,td,p,li,strong,a')
      .filter(el => el.children.length <= 1 && !el.closest('button,[role="button"]'))
      .map(txt).filter(s => s.length >= 2 && s.length <= 140 && !/[¥￥]/.test(s) &&
         !/^(库存|现货|已售|¥|￥)/.test(s) && !/^\d+$/.test(s));
    const specPattern = /(?:\d+(?:\.\d+)?\s*(?:cm|厘米|mm|毫米|m|米)\s*(?:宽|长|高|厚)?|(?:\b(?:XL|XXL|XXXL|L码|M码|S码)\b))/i;
    const best = leafTexts.filter(s => specPattern.test(s) && !/库存/.test(s))
      .sort((a,b) => b.length - a.length)[0];
    if (best) return best.replace(/^(?:规格|尺码|尺寸)\s*[:：]?/, '').trim();
    // Generic SKU labels, e.g. "大号（加厚）". Take content before price.
    let t = txt(row).split(/[¥￥]/)[0].replace(/^(?:规格|尺码|尺寸)\s*[:：]?/, '').trim();
    t = t.replace(/(?:库存|现货)\s*\d+.*$/, '').trim();
    t = t.replace(/[+＋−－-]\s*\d+\s*[+＋]$/, '').trim();
    // 价格前只剩纯数字时（鞋码 35 这类），该行又确实带价格，才认定为规格名。
    if (/^\d{1,6}$/.test(t) && /[¥￥]\s*\d/.test(txt(row))) return t;
    if (t.length >= 2 && validSpec(t)) return t;
    const leaf = leafTexts.find(validSpec);
    if (leaf) return leaf;
    const imgAlt = normal(row.querySelector('img')?.getAttribute('alt'));
    return validSpec(imgAlt) ? imgAlt : '';
  }
  function qtyFromRow(row, config) {
    const cs = getControls(row, config.qtySelector);
    return cs.find(x => x.quantity > 0) || cs[0] || null;
  }
  // 选中的数量直接写进 SKU 名称，例如「白色 ×2」。
  const withQuantity = (name, quantity) => (quantity > 0 ? `${name} ×${quantity}` : name);
  const rowPriceStock = row => {
    const t = txt(row);
    const price = t.match(/[¥￥]\s*(\d+(?:\.\d+)?)/);
    const stock = t.match(/(?:库存|现货)\s*(\d+)/);
    return { price: price ? Number(price[1]) : null, stock: stock ? Number(stock[1]) : null };
  };
  // 页面数据里的规格名只在「价格 + 库存」唯一对应时采用，避免猜错规格。
  function matchPageSku(row) {
    const { price, stock } = rowPriceStock(row);
    if (price === null && stock === null) return null;
    const usable = pageSkus().filter(sku => sku && validSpecLabel(sku.text));
    if (!usable.length) return null;
    if (price !== null) {
      const byPrice = usable.filter(sku => typeof sku.price === 'number' && Math.abs(sku.price - price) <= 0.005 &&
        (stock === null || typeof sku.stock !== 'number' || sku.stock === stock));
      if (byPrice.length === 1) return byPrice[0];
      if (byPrice.length > 1) return null;
    }
    // 页面数据没有价格时，退而用库存唯一对应；不唯一宁可不匹配。
    if (stock === null) return null;
    const byStock = usable.filter(sku => typeof sku.stock === 'number' && sku.stock === stock);
    return byStock.length === 1 ? byStock[0] : null;
  }
  const DIMENSION_LABEL = /^(?:颜色|花色|颜色分类|款式|色号|尺码|尺寸|规格|型号|大小|容量|版本|套餐|材质|口味|属性|数量选择)\s*[:：]?$/;
  const swatchOption = 'button,[role="option"],[role="radio"],[class*="sku-filter-button" i],[class*="value-item" i],[class*="select-item" i],[class*="prop-item" i]';
  // SKU 模块里「按钮式」维度的已选项（颜色、款式、烤架规格等）；数量行维度由 specText 负责。
  // 1688 支持同一维度多选（例如同时选 2 个颜色），这里要把选中的全部取出来。
  function selectedDimensions() {
    const module = skuModuleRoot();
    if (!module) return [];
    const accept = el => !inQuantityRow(el, module) && !el.querySelector('input,[role="spinbutton"]');
    const dims = [];
    for (const item of safeAll(module, '[class*="feature-item" i],[class*="sku-item" i],[class*="prop-item" i]')) {
      const options = safeAll(item, swatchOption).filter(accept);
      if (!options.length) continue;
      const picked = selectedAll(item, accept);
      if (!picked.length) continue;
      const label = safeAll(item, '[class*="label" i],h3,h4,dt,strong')
        .map(txt).find(t => t && t.length <= 16 && !/[¥￥]/.test(t)) || '';
      dims.push({ label, values: picked.map(p => p.value) });
    }
    return dims;
  }
  // 多个维度的已选项两两组合；单维度时就是每个已选项本身。
  const cartesian = lists => lists.reduce((acc, list) => {
    const next = [];
    for (const prefix of acc) for (const value of list) next.push([...prefix, value]);
    return next;
  }, [[]]);
  // SKU 模块里存在多个可选规格维度时，不能用商品标题冒充 SKU 名称。
  function multiSpecDimension() {
    const module = skuModuleRoot();
    if (!module) return false;
    for (const item of safeAll(module, '[class*="feature-item" i],[class*="sku-item" i],[class*="prop-item" i]')) {
      const label = safeAll(item, 'h3,h4,[class*="label" i],span,dt,strong')
        .map(txt).find(t => t && t.length <= 12 && DIMENSION_LABEL.test(t));
      if (!label) continue;
      const options = safeAll(item, 'button,[role="option"],[role="radio"],[class*="expand-view-item" i]')
        .filter(el => !el.closest('[class*="input-number" i]'));
      if (options.length > 1) return true;
    }
    return false;
  }
  // 同一商品页内切换/选择不同规格时，把选过的规格累加保留，面板里全部显示；把某个规格数量改成 0 才移除它。
  const picked = new Map();
  let lastCurrentKeys = new Set();
  let pickedUrl = location.href;
  const itemKey = item => `${item.color}\u0001${item.spec}`;
  function extract(config = {}) {
    const colorInfo = getColor(config);
    const dims = selectedDimensions();
    // 按钮式维度的已选项优先（可能多选）；页面没有这种结构时退回颜色识别结果。
    const combos = dims.length
      ? cartesian(dims.map(d => d.values))
      : [colorInfo.value ? [colorInfo.value] : []];
    const products = [];
    const errors = [];
    const zeroKeys = [];
    let accumulate = false;
    let scannedControls = 0;
    let counted = 0;
    let skuSource = '';
    const seenRows = new Set();
    const entries = [];
    const pushRow = (row, control) => {
      if (!row || seenRows.has(row)) return;
      seenRows.add(row);
      entries.push({ row, control, spec: specText(row, config.specSelector) });
    };
    if (config.rowSelector) {
      for (const row of safeAll(document, config.rowSelector)) {
        const count = qtyFromRow(row, config);
        if (!count) continue;
        pushRow(row, count);
      }
    } else {
      for (const c of getControls(document, config.qtySelector)) {
        const row = findRow(c.node);
        if (!row) { errors.push('找到数量控件，但未定位到对应的规格行'); continue; }
        pushRow(row, c);
      }
      // 数量框为空时 getControls 不返回控件；单规格商品仍需读取 SKU 模块的行才能兜底。
      if (!entries.length) {
        for (const row of skuModuleRows()) pushRow(row, qtyFromRow(row, config));
      }
    }
    scannedControls = entries.length;
    const named = entries.filter(entry => entry.spec);
    if (!named.length) requestPageData();
    if (entries.length && !named.length) {
      // DOM 读不到规格名：先用页面自身数据按「价格 + 库存」唯一对应规格名，再退回商品标题。
      const matched = entries.map(entry => ({ entry, sku: matchPageSku(entry.row) }));
      if (matched.every(x => x.sku)) {
        skuSource = '页面数据：按价格+库存对应规格名';
        accumulate = true;
        for (const { entry, sku } of matched) {
          const quantity = entry.control ? entry.control.quantity : 0;
          for (const combo of combos) {
            if (!quantity) { zeroKeys.push(itemKey({ color: combo[0] || '', spec: sku.text })); continue; }
            counted++;
            products.push({ color: combo[0] || '', spec: sku.text, quantity,
              skuText: withQuantity(joinParts([...combo, sku.text]), quantity) });
          }
        }
      } else if (multiSpecDimension()) {
        // 页面确实有多个规格维度，宁可不显示，也不能用商品标题冒充 SKU。
        errors.push('页面存在多个规格维度，但未能读取规格名称');
      } else {
        // 单规格商品：页面只有「购买数量」，没有可选规格名称，用商品标题兜底，数量为 0 也显示。
        const title = productTitle() || pageTitle();
        if (title) {
          skuSource = '单规格商品：SKU 取自商品标题';
          for (const entry of entries) {
            const quantity = entry.control ? entry.control.quantity : 0;
            if (quantity) counted++;
            products.push({ color: '', spec: title, quantity, skuText: withQuantity(title, quantity) });
          }
        } else {
          errors.push('单规格商品未能读取商品标题');
        }
      }
    } else {
      accumulate = true;
      for (const entry of named) {
        const quantity = entry.control ? entry.control.quantity : 0;
        // 每个已选规格（可能多选）都与当前数量行组合成一条 SKU，全部输出。
        for (const combo of combos) {
          if (!quantity) { zeroKeys.push(itemKey({ color: combo[0] || '', spec: entry.spec })); continue; }
          counted++;
          products.push({ color: combo[0] || '', spec: entry.spec, quantity,
            skuText: withQuantity(joinParts([...combo, entry.spec]), quantity) });
        }
      }
      if (named.length < entries.length) errors.push('部分数量行未能读取规格名称');
    }
    if (!entries.length) {
      const skus = pageSkus();
      if (skus.length === 1 && validSpec(skus[0].text)) {
        // 页面只有一个规格且没有数量框：用页面数据里的规格名兜底。
        skuSource = '页面数据：页面只有一个规格';
        products.push({ color: '', spec: skus[0].text, quantity: 0, skuText: skus[0].text });
      } else if (skus.length) {
        errors.push(`未检测到数量框，页面数据中有 ${skus.length} 个规格`);
      }
    }
    const unique = [];
    const used = new Set();
    for (const p of products) {
      const key = JSON.stringify([p.color, p.spec, p.quantity]);
      if (used.has(key)) continue;
      used.add(key); unique.push(p);
    }
    let items = unique;
    if (accumulate) {
      if (pickedUrl !== location.href) { picked.clear(); lastCurrentKeys = new Set(); pickedUrl = location.href; }
      // 只有「刚才还在选、现在数量改成 0」的规格才移除，切换颜色后旧规格保留。
      for (const key of zeroKeys) if (lastCurrentKeys.has(key)) picked.delete(key);
      const currentKeys = new Set();
      for (const item of unique) {
        const key = itemKey(item);
        currentKeys.add(key);
        picked.set(key, item);
      }
      lastCurrentKeys = currentKeys;
      items = [...picked.values()];
    }
    return {
      url: location.href,
      title: document.title,
      color: colorInfo.value,
      items,
      updatedAt: new Date().toISOString(),
      debug: { colorSource: colorInfo.source, scannedControls, positiveControls: counted,
        errors: [...new Set(errors)], customSelectors: Boolean(config.rowSelector || config.colorSelected || config.qtySelector),
        pageSkuCount: pageSkus().length,
        dimensions: dims.map(d => ({ label: d.label, values: d.values })),
        ...(skuSource ? { skuSource } : {}) }
    };
  }
  globalThis.SKU1688Extractor = { extract, pageSupplier: () => (pageData ? pageData.supplier : ''), pageTitle, requestPageData,
    clearPicked: () => { picked.clear(); lastCurrentKeys = new Set(); } };
})();
