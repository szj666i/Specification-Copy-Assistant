/* 1688 / 拼多多选中SKU、商家、商品链接提取器（DOM-only，无需登录或远端服务器） */
(() => {
  'use strict';
  const clean = value => String(value ?? '').replace(/[\u200B-\u200D\uFEFF\u00A0]/g, ' ').replace(/\s+/g, ' ').trim();
  const text = node => clean(node?.textContent);
  const ignored = node => Boolean(node?.closest?.('#sku-copier-panel,#sku-copier-badge,#sku-copier-toast,[id^="sku-copier-"],[class*="sku-copier-"]'));
  const visible = node => {
    if (!node || ignored(node) || node.closest?.('[hidden],template,[aria-hidden="true"]')) return false;
    const css = getComputedStyle(node);
    return css.display !== 'none' && css.visibility !== 'hidden' && css.opacity !== '0';
  };
  function elements(query, root = document) {
    try { return [...root.querySelectorAll(query)].filter(visible); } catch { return []; }
  }
  const shopBad = /^(?:店铺|商家|供应商|公司|商品|店铺信息|店铺评价|进入店铺|进店逛逛|关注|关注店铺|主营|已售|发起拼单|已选|收藏|客服|商品评价|查看全部)$/;
  const shopRe = /公司|集团|供应链|实业|工厂|经营部|商行|商贸|百货|贸易|工作室|旗舰店|专卖店|专营店|官方店|企业店|家居|服饰|毛毡|家具|数码|生活馆|母婴|店$/;
  const removeShopExtra = value => clean(value)
    .replace(/进店逛逛|进入店铺|关注店铺|全部商品|查看店铺|店铺主页/g, '')
    .replace(/\d+周年庆|\d+年老店|已拼\d+.*|全店总售\d+.*|主营\s*[:：].*$/g, '')
    .replace(/[★☆⭐]/g, '').trim();
  const validShop = (name, platform, strict = false) => {
    if (!name || name.length < 2 || name.length > 52 || shopBad.test(name)) return false;
    if (/[¥￥]|https?:|商品详情|优惠券|立即购买|砍价|开通会员|收藏商品|商品金额/.test(name)) return false;
    if (/^\d+[\d.%万+]*$/.test(name) || /^\d+.*(?:评价|销量|件|人)$/.test(name)) return false;
    return strict ? (platform === '1688' ? /公司|厂|合作社|店|商行|经营部|商贸|贸易|实业|供应链|集团/.test(name) : shopRe.test(name)) : true;
  };

  // 拼多多店铺名提取：结构化数据优先，店铺卡片 DOM 兜底。
  // content script 运行在 isolated world 时，安全解析页面内联脚本 JSON；不执行页面脚本、不使用 eval。
  const cleanPddShopText = value => String(value ?? '')
    // 只清理无意义的零宽空格/BOM；保留 ZWJ/ZWNJ，避免破坏合法 emoji 或特殊文字。
    .replace(/[\u200B\uFEFF\u2060]/g, '')
    .replace(/[\u00A0\u202F]/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const pddBadShopExact = new Set([
    '资质属实', '在线中', '在线', '刚刚在线', '客服在线', '在线客服', '离线',
    '保证金', '品牌自营', '官方运营', '店铺保障', '正品保障', '官方认证',
    '旗舰店', '官方旗舰店', '专卖店', '专营店', '企业店', '普通店', '品牌店',
    '店铺', '商家', '店铺名称', '店铺名', '商家名称', '供应商名称', '店铺评价',
    '店铺信息', '店铺首页', '进店逛逛', '进入店铺', '关注店铺', '关注', '客服',
    '全店总售', '本店已拼', '商品详情', '商品评价', '好评', '回头客', '极速退款',
    '退货包运费', '品质保障', '假一赔十', '放心购', '品牌馆', '店铺评分',
    '商家服务', '优惠券', '立即购买', '发起拼单', '服务态度', '店铺动态', '官方', '自营'
  ]);
  const pddShopNoisePatterns = [
    /^\d+(?:秒|分钟|小时|天)前(?:在线)?$/,
    /^(?:在线中|在线|刚刚在线|客服在线|在线客服|离线|接待中|忙碌中)$/,
    /^(?:资质属实|保证金|品牌自营|官方运营|店铺保障|正品保障|官方认证)$/,
    /(?:资质属实|官方运营|品牌自营|店铺保障|保证金|在线中|(?:\d+(?:分钟|小时|天)前在线)|本店已拼|全店总售)/,
    /^(?:进店逛逛|进入店铺|关注店铺|关注|客服|在线客服|商家服务)$/,
    /^(?:本店已拼|全店总售|已拼|已售|销量|评价|回头客).*$/,
    /^\d+(?:\.\d+)?\s*(?:万|亿)?\+?\s*(?:件|人|次|条|笔)$/,
    /(?:退货包运费|极速退款|品质保障|假一赔十|店铺保障|店铺评分|商品评价|店铺评价|优惠券|立即购买|发起拼单|服务态度|店铺动态)/,
    /^(?:店铺名称|店铺名|商家名称|供应商名称)\s*[:：]?$/
  ];

  function pddShopRejectReason(raw, source = 'dom') {
    const name = cleanPddShopText(raw);
    if (!name) return '空值';
    if (name.length > 52) return '超过店铺名称长度上限';
    if (pddBadShopExact.has(name) || pddShopNoisePatterns.some(pattern => pattern.test(name)))
      return '状态文本/资质标签/功能入口/销量文案';
    if (/[¥￥]|https?:\/\/|商品详情|商品金额|商品所属店铺|\bSKU\b/i.test(name))
      return '包含商品信息或链接内容';
    if (/^\d+[\d.%万亿+]*$/.test(name) || /^\d+.*(?:评价|销量|件|人)$/.test(name))
      return '纯数字或销量统计';
    // DOM 中的公司全称/法人主体不是店铺标题；结构化 mallName 则按字段语义可信处理。
    if (source === 'dom' && /(?:有限责任公司|股份有限公司|有限公司|集团公司|公司)$/.test(name))
      return 'DOM 公司主体名称，不作为店铺标题';
    if (/^(?:请选择|未检测到|未识别|请重试|拼多多)$/i.test(name)) return '默认提示或平台名称';
    return '';
  }

  function isValidPddShopName(value, source = 'dom') {
    return !pddShopRejectReason(value, source);
  }

  // 既有 SKU 识别也会使用 directText，因此保留原函数；店铺名另用不破坏 emoji 的 directPddShopText。
  function directText(el) {
    if (!el) return '';
    return clean([...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE)
      .map(n => n.nodeValue).join(' '));
  }
  function directPddShopText(el) {
    if (!el) return '';
    return cleanPddShopText([...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE)
      .map(n => n.nodeValue).join(' '));
  }

  function readBalancedJson(source, startIndex) {
    if (!source || startIndex < 0 || startIndex >= source.length) return '';
    if (source[startIndex] !== '{' && source[startIndex] !== '[') return '';
    let depth = 0, inString = false, escaped = false;
    for (let i = startIndex; i < source.length; i += 1) {
      const ch = source[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') { inString = true; continue; }
      if (ch === '{' || ch === '[') depth += 1;
      else if (ch === '}' || ch === ']') {
        depth -= 1;
        if (depth === 0) return source.slice(startIndex, i + 1);
        if (depth < 0) return '';
      }
    }
    return '';
  }

  function parseAssignedJson(scriptText, variableName) {
    const escapedName = variableName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp('(?:window\\s*\\.\\s*)?' + escapedName + '\\s*=', 'g');
    const match = pattern.exec(scriptText);
    if (!match) return null;
    const rest = scriptText.slice(match.index + match[0].length);
    const leadingWhitespace = (rest.match(/^\s*/) || [''])[0].length;
    const startOffset = leadingWhitespace;
    // 赋值号后必须立即是 JSON 对象/数组；rawData=null 等不能误抓后续代码里的对象。
    if (rest[startOffset] !== '{' && rest[startOffset] !== '[') return null;
    const jsonText = readBalancedJson(rest, startOffset);
    if (!jsonText) return null;
    try { return JSON.parse(jsonText); } catch { return null; }
  }

  function collectPddDataRoots() {
    const roots = [];
    const addRoot = (data, source) => {
      if (data && typeof data === 'object') roots.push({ data, source });
    };
    // 直接读取仅作为补充；isolated world 下通常不可见，故同时解析脚本源码。
    for (const key of ['rawData', '__INITIAL_STATE__', '__NEXT_DATA__', 'INIT_STATE', 'goodsData', 'goodsInfo', 'initialData', '__data__']) {
      try { addRoot(window[key], 'window.' + key); } catch { /* getter guard */ }
    }
    const names = ['rawData', '__INITIAL_STATE__', '__NEXT_DATA__', 'INIT_STATE', 'goodsData', 'goodsInfo', 'initialData', '__data__'];
    for (const script of document.querySelectorAll('script:not([src])')) {
      const raw = script.textContent || '';
      if (!raw || !/(goods|sku|spec|mall|shop|store|price|thumb|gallery|商品|店铺)/i.test(raw)) continue;
      if (String(script.getAttribute('type') || '').toLowerCase() === 'application/json') {
        const trimmed = raw.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
          try { addRoot(JSON.parse(trimmed), '内联 JSON'); } catch { /* not JSON */ }
        }
      }
      for (const name of names) {
        const parsed = parseAssignedJson(raw, name);
        if (parsed) addRoot(parsed, 'script.' + name);
      }
    }
    return roots;
  }

  function currentPddGoodsId() {
    try {
      const url = new URL(location.href);
      return url.searchParams.get('goods_id') || url.searchParams.get('goodsId') || '';
    } catch { return ''; }
  }

  function rootMatchesCurrentPddGoods(rootData, currentId) {
    if (!currentId || !rootData || typeof rootData !== 'object') return true;
    const possibleGoods = [
      rootData?.store?.initDataObj?.goods, rootData?.initDataObj?.goods,
      rootData?.goods, rootData?.data?.goods, rootData?.goodsInfo,
      rootData?.goods_info, rootData?.data?.goods_info
    ].filter(value => value && typeof value === 'object');
    const ids = possibleGoods.map(goods => String(
      goods.goodsID ?? goods.goodsId ?? goods.goods_id ?? goods.id ?? ''
    )).filter(Boolean);
    return !ids.length || ids.includes(String(currentId));
  }

  function getPddStoreNameFromStructuredData() {
    const roots = collectPddDataRoots();
    const currentId = currentPddGoodsId();
    const diagnostics = [];
    const offer = (raw, source, kind = 'structured') => {
      const name = cleanPddShopText(raw);
      if (!name) return null;
      const reason = pddShopRejectReason(name, kind);
      diagnostics.push({ name, source, valid: !reason, reason: reason || '' });
      return reason ? null : { name, source };
    };
    const addMall = (mall, path) => {
      if (!mall || typeof mall !== 'object' || Array.isArray(mall)) return null;
      for (const key of ['mallName', 'mallNameBeforeTrans', 'mall_name', 'name']) {
        if (mall[key] == null) continue;
        const candidate = offer(mall[key], path + '.' + key, 'structured');
        if (candidate) return candidate;
      }
      return null;
    };
    const addGoods = (goods, path) => {
      if (!goods || typeof goods !== 'object' || Array.isArray(goods)) return null;
      const nestedMall = addMall(goods.mall, path + '.mall');
      if (nestedMall) return nestedMall;
      for (const key of ['mallName', 'mall_name']) {
        if (goods[key] == null) continue;
        const candidate = offer(goods[key], path + '.' + key, 'structured');
        if (candidate) return candidate;
      }
      return null;
    };

    for (const entry of roots) {
      const root = entry.data;
      if (!rootMatchesCurrentPddGoods(root, currentId)) {
        diagnostics.push({ name: '', source: entry.source, valid: false, reason: '商品 ID 与当前页面不匹配' });
        continue;
      }
      const initData = root?.store?.initDataObj;
      const mallPaths = [
        [initData?.mall, entry.source + '.store.initDataObj.mall'],
        [root?.initDataObj?.mall, entry.source + '.initDataObj.mall'],
        [root?.mall, entry.source + '.mall'],
        [root?.data?.mall, entry.source + '.data.mall'],
        [root?.mall_entrance?.mall_data, entry.source + '.mall_entrance.mall_data'],
        [root?.mallEntrance?.mallData, entry.source + '.mallEntrance.mallData'],
        [root?.data?.mall_entrance?.mall_data, entry.source + '.data.mall_entrance.mall_data']
      ];
      for (const [mall, path] of mallPaths) {
        const candidate = addMall(mall, path);
        if (candidate) return { ...candidate, strategy: '结构化数据：' + candidate.source,
          candidateCount: diagnostics.length, candidates: diagnostics.slice(0, 20) };
      }
      const goodsPaths = [
        [initData?.goods, entry.source + '.store.initDataObj.goods'],
        [root?.goods, entry.source + '.goods'], [root?.data?.goods, entry.source + '.data.goods'],
        [root?.goodsInfo, entry.source + '.goodsInfo'], [root?.goods_info, entry.source + '.goods_info'],
        [root?.data?.goods_info, entry.source + '.data.goods_info'], [root?.product, entry.source + '.product'],
        [root?.data?.product, entry.source + '.data.product']
      ];
      for (const [goods, path] of goodsPaths) {
        const candidate = addGoods(goods, path);
        if (candidate) return { ...candidate, strategy: '结构化数据：' + candidate.source,
          candidateCount: diagnostics.length, candidates: diagnostics.slice(0, 20) };
      }
    }
    return { name: '', source: '', strategy: '', candidateCount: diagnostics.length,
      candidates: diagnostics.slice(0, 20) };
  }

  function findPddShopCard() {
    const entryNodes = elements('a,button,span,div,p,strong').filter(el => {
      const value = cleanPddShopText(el.textContent);
      return value.length <= 20 && /^(?:进店逛逛|进入店铺)$/.test(value);
    });
    const contextPattern = /(?:本店已拼|全店总售|资质属实|保证金|品牌自营|官方运营|在线中|\d+(?:分钟|小时|天)前在线)/;
    for (const entry of entryNodes) {
      let card = entry.parentElement;
      for (let level = 0; card && level < 8; level += 1, card = card.parentElement) {
        if (ignored(card)) break;
        const blob = cleanPddShopText(card.textContent);
        if (blob.length > 260) break;
        // 取最小的、同时包含入店入口和店铺头部信息的容器；排除仅含按钮+在线状态的小容器。
        if (blob.length >= 10 && /(?:进店逛逛|进入店铺)/.test(blob) && contextPattern.test(blob)) {
          const nonAction = blob
            .replace(/进店逛逛|进入店铺|在线中|在线|\d+(?:分钟|小时|天)前在线|本店已拼[^\s]*/g, '')
            .trim();
          if (nonAction.length >= 2) return card;
        }
      }
    }
    return null;
  }

  function getPddStoreNameFromDom() {
    const diagnostics = [];
    const card = findPddShopCard();
    if (card) {
      const nodes = [card, ...card.querySelectorAll('*')].filter(el => visible(el) && !ignored(el));
      const seen = new Set();
      const candidates = [];
      for (let index = 0; index < nodes.length; index += 1) {
        const el = nodes[index];
        const attrs = [el.getAttribute?.('data-mall-name'), el.getAttribute?.('data-shop-name'),
          el.getAttribute?.('data-seller-name'), el.getAttribute?.('data-merchant-name')];
        const values = [...attrs, directPddShopText(el)].filter(Boolean);
        for (const raw of values) {
          const name = cleanPddShopText(raw);
          if (!name || seen.has(name)) continue;
          seen.add(name);
          const reason = pddShopRejectReason(name, 'dom');
          const classText = typeof el.className === 'string' ? el.className : '';
          const semantic = /(?:mall|shop|store|seller|merchant)[-_]?(?:name|title)|(?:mall|shop|store)[-_]?title/i.test(classText) ? 30 : 0;
          const suffix = /(?:旗舰店|专卖店|专营店|官方店|企业店|生活馆|店铺)$/.test(name) ? 24 : 0;
          const score = semantic + suffix + Math.max(0, 18 - index);
          diagnostics.push({ name, source: '店铺卡片 DOM', valid: !reason, reason: reason || '', score });
          if (!reason) candidates.push({ name, source: '店铺卡片 DOM：直接文本', score, index });
        }
      }
      candidates.sort((a, b) => b.score - a.score || a.index - b.index);
      if (candidates.length) {
        const best = candidates[0];
        return { ...best, strategy: best.source,
          candidateCount: diagnostics.length, candidates: diagnostics.slice(0, 20) };
      }
      return { name: '', source: '', strategy: '店铺卡片中没有有效店名',
        candidateCount: diagnostics.length, candidates: diagnostics.slice(0, 20) };
    }

    // 仅在没有定位到店铺卡片时使用有限语义选择器兜底，不进行全页面任意文本搜索。
    const selectors = [
      '[data-mall-name]', '[data-shop-name]', '[data-seller-name]', '[data-merchant-name]',
      '[class*="mall-name" i]', '[class*="mallName"]', '[class*="shop-name" i]', '[class*="shopName"]',
      '[class*="store-name" i]', '[class*="storeName"]', '[class*="seller-name" i]', '[class*="sellerName"]',
      '[class*="mall-title" i]', '[class*="shop-title" i]', '[class*="store-title" i]'
    ];
    for (const selector of selectors) {
      for (const el of elements(selector).slice(0, 40)) {
        if (ignored(el)) continue;
        const values = [el.getAttribute?.('data-mall-name'), el.getAttribute?.('data-shop-name'),
          el.getAttribute?.('data-seller-name'), el.getAttribute?.('data-merchant-name'), directPddShopText(el)];
        for (const raw of values) {
          const name = cleanPddShopText(raw);
          if (!name) continue;
          const reason = pddShopRejectReason(name, 'dom');
          diagnostics.push({ name, source: selector, valid: !reason, reason: reason || '' });
          if (!reason) return { name, source: selector, strategy: '语义 DOM 兜底：' + selector,
            candidateCount: diagnostics.length, candidates: diagnostics.slice(0, 20) };
        }
      }
    }
    return { name: '', source: '', strategy: '未识别：无可靠结构化数据或店铺卡片候选',
      candidateCount: diagnostics.length, candidates: diagnostics.slice(0, 20) };
  }

  function getPddStoreName() {
    const structured = getPddStoreNameFromStructuredData();
    // 结构化数据已确认时仍采集店铺卡片候选用于诊断，但 DOM 永远不能覆盖结构化名称。
    if (structured.name) {
      const dom = getPddStoreNameFromDom();
      const domCandidates = (dom.candidates || []).map(candidate => {
        if (candidate.valid && candidate.name && candidate.name !== structured.name) {
          return { ...candidate, valid: false,
            reason: '与结构化店铺名“' + structured.name + '”冲突；按来源优先级忽略 DOM 候选' };
        }
        return candidate;
      });
      return {
        ...structured,
        candidateCount: (structured.candidateCount || 0) + (dom.candidateCount || 0),
        candidates: [...(structured.candidates || []), ...domCandidates].slice(0, 20)
      };
    }
    const dom = getPddStoreNameFromDom();
    return {
      ...dom,
      candidateCount: (structured.candidateCount || 0) + (dom.candidateCount || 0),
      candidates: [...(structured.candidates || []), ...(dom.candidates || [])].slice(0, 20),
      strategy: dom.name ? dom.strategy : '未识别：结构化数据与店铺卡片均无有效候选'
    };
  }

  function getSupplierName(platform) {
    if (platform !== '1688') return getPddStoreName().name;
    const specific = platform === '1688' ? [
      '[class*="company-name" i]','[class*="companyName"]','[class*="shop-name" i]',
      '[class*="shopName"]','[class*="seller-name" i]','[class*="sellerName"]',
      '[class*="company-title" i]','[data-spm*="company"] [class*="name"]'
    ] : [
      '[class*="mall-name" i]','[class*="mallName"]','[class*="shop-name" i]',
      '[class*="shopName"]','[class*="store-name" i]','[class*="storeName"]',
      '[class*="seller-name" i]','[class*="sellerName"]',
      '[class*="mall-info" i] [class*="name" i]'
    ];
    for (const selector of specific) {
      for (const el of elements(selector)) {
        const candidates = [el.getAttribute('title'), el.getAttribute('aria-label'), text(el)].map(removeShopExtra);
        for (const name of candidates) if (validShop(name, platform)) return name;
      }
    }
    // 商品详情页面通常有店铺跳转链接；其文字比正文中泛匹配“某某店”准确。
    for (const a of elements('a[href*="shop"],a[href*="mall"],a[href*="store"],a[href*="company"]')) {
      const name = removeShopExtra(a.getAttribute('title') || text(a));
      if (validShop(name, platform, true)) return name;
    }
    // 1688 的店铺/主营卡片中，精确公司名称可能是一个独立文本节点。
    if (platform === '1688') {
      for (const el of elements('span, a, h2, h3, strong')) {
        if (el.children.length > 0) continue;
        const name = removeShopExtra(text(el));
        if (validShop(name, platform, true) && /(公司|经营部|商行|合作社|集团)/.test(name)) return name;
      }
    } else {
      for (const el of elements('span, a, h2, h3, strong')) {
        if (el.children.length) continue;
        const name = removeShopExtra(text(el));
        if (validShop(name, platform, true) && /旗舰店|专卖店|专营店|官方店|企业店/.test(name)) return name;
      }
    }
    return '';
  }

  function getProductUrl(platform) {
    // 拼多多：必须保留地址栏中的原始完整长链接，包括全部查询参数与 hash，
    // 不使用 canonical，也不只保留 goods_id，避免复制出来的链接丢失参数。
    if (platform === 'pinduoduo') return location.href;

    // 1688 仍优先规范为稳定的商品详情链接。
    const url = new URL(location.href);
    url.hash = '';
    if (platform === '1688') {
      const id = url.pathname.match(/\/offer\/(\d+)\.html/i) || url.pathname.match(/\/offer\/(\d+)/i);
      if (id) return `https://detail.1688.com/offer/${id[1]}.html`;
      for (const k of ['offerId','offer_id','id']) {
        const value = url.searchParams.get(k);
        if (value && /^\d+$/.test(value)) return `https://detail.1688.com/offer/${value}.html`;
      }
      const canonical = document.querySelector('link[rel="canonical"]')?.href;
      if (canonical && /1688\.com/.test(canonical)) return canonical.split('#')[0];
    }
    return url.href;
  }

  // ===== 拼多多：只接受“已选”规格摘要或 SKU 弹层的已选属性，绝不回退为商品标题 =====
  const dimensionRe = /^(?:规格|规格分类|型号|款式|颜色|颜色分类|尺码|尺寸|大小|套餐|版本|容量|数量选择|属性|花色|适用型号)\s*[:：]?$/;
  const selectedClass = /(?:^|[-_\s])(?:selected|active|checked|chosen|current)(?:$|[-_\s])|(?:sku|spec|prop|value|item)(?:Selected|Active|Checked)|(?:selected|active|checked)(?:Sku|Spec|Item)/i;
  const tags = 'button,[role="option"],[role="radio"],[role="button"],li,label,[class*="sku-item" i],[class*="spec-item" i],[class*="prop-item" i],[class*="value-item" i],[class*="select-item" i]';
  const properOption = value => !!(value && value.length <= 80 && !dimensionRe.test(value) &&
    !/^(?:确定|取消|完成|加入购物车|立刻购买|单独购买|发起拼单|抢购|查看|请先选择|选择规格|请选择|购买数量|已选|数量|\+|-)$/.test(value) &&
    !/[¥￥]|优惠券|拼单成功|包邮|月销|限时抢|商品详情|推荐商品|到手价|已售|全店|款式多选/.test(value));
  function pddSelectedCss(el) {
    if (el.matches?.('[aria-selected="true"],[aria-checked="true"],[aria-pressed="true"],[data-state="checked"]')) return true;
    if (selectedClass.test(typeof el.className === 'string' ? el.className : '')) return true;
    const style = getComputedStyle(el);
    for (const edge of ['Top','Left','Bottom','Right']) {
      if (parseFloat(style[`border${edge}Width`]) < 1) continue;
      const m = style[`border${edge}Color`]?.match(/rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/i);
      if (m && +m[1] > 150 && +m[1] > +m[2] * 1.55 && +m[1] > +m[3] * 1.45) return true;
    }
    return false;
  }
  function pddSelectedText(el) {
    const vals = [
      text(el.querySelector('[class*="text" i],[class*="label" i]')),
      el.getAttribute('title'), el.getAttribute('aria-label'),
      el.querySelector('img')?.getAttribute('alt'), text(el)
    ].map(clean);
    return vals.find(properOption) || '';
  }
  function getPddFromButtons() {
    const selections = [];
    const found = new Set();
    // 先找“颜色/尺码/款式”等属性分组标签，再在小范围内搜选中项。
    const labels = elements('span,div,p,dt,strong,label,h4,h5')
      .filter(el => el.children.length <= 1 && dimensionRe.test(text(el)) && text(el).length < 15);
    for (const label of labels) {
      let block = label.parentElement;
      let selected = null;
      for (let depth = 0; block && depth < 5; depth++, block = block.parentElement) {
        if (text(block).length > 700) break;
        const options = elements(tags, block).filter(n => n !== label && !n.contains(label));
        const marked = options.filter(pddSelectedCss)
          .filter(n => elements(tags, n).length < 3)
          .map(n => ({ name: pddSelectedText(n), n }))
          .filter(item => properOption(item.name));
        if (marked.length) { selected = marked[0].name; break; }
      }
      if (selected && !found.has(label.textContent + ':' + selected)) {
        selections.push(selected);
        found.add(label.textContent + ':' + selected);
      }
    }
    return [...new Set(selections)];
  }
  function getPddFromSummary() {
    // 实际页面可能是「已选 “灰色” “40厘米”」「已选：黑色 2件装」。
    for (const el of elements('span,div,p,text,button')) {
      if (el.children.length > 2) continue;
      const t = text(el);
      if (!/^已(?:选|选择)\s*[:：]?\s*/.test(t) || t.length > 140) continue;
      let value = t.replace(/^已(?:选|选择)\s*[:：]?\s*/, '')
        .replace(/^[“"']|[”"']$/g, '')
        .replace(/(?:\s*[x×*]\s*\d+\s*件?)$/i, '')
        .replace(/(?:\s*共\d+件)$/g, '')
        .trim();
      if (!value || /^(?:请选择|选规格|规格|颜色|尺码|\d+件|\d+种|\d+款)/.test(value)) continue;
      if (!properOption(value) && !/[,，、\s]/.test(value)) continue;
      if (/[¥￥]|\d+人拼单|商品金额|商品详情/.test(value)) continue;
      // 拒绝与商品大标题完全一致的伪“已选”摘要。
      const title = text(document.querySelector('h1,[class*="goods-title" i],[class*="goodsName"]'));
      if (value === title) continue;
      const pieces = value.split(/\s*[,，、]\s*/).map(clean).filter(Boolean);
      return pieces.length > 1 ? pieces.join(' - ') : value.replace(/\s+[“"]?/g, ' - ');
    }
    return '';
  }
  function extractPdd() {
    const buttons = getPddFromButtons();
    const summary = getPddFromSummary();
    const sku = buttons.length ? buttons.join(' - ') : summary;
    return { items: sku ? [{skuText: sku, quantity: 1, spec: sku}] : [],
      debug: { strategy: buttons.length ? '已选 SKU 属性按钮' : summary ? '已选摘要' : '暂无已选规格', selectedOptions: buttons.length } };
  }
  function extract(platform) {
    const result = platform === '1688' ? globalThis.SKU1688Extractor.extract() : extractPdd();
    let supplierInfo;
    if (platform === '1688') {
      let name = getSupplierName(platform);
      let strategy = '1688 店铺/公司信息';
      if (!name) {
        // DOM 读不到供应商时，用页面自身数据里的公司/店铺名兜底。
        globalThis.SKU1688Extractor.requestPageData?.();
        const fromPage = globalThis.SKU1688Extractor.pageSupplier?.() || '';
        if (fromPage) { name = fromPage; strategy = '页面数据兜底'; }
      }
      supplierInfo = { name, strategy };
    } else {
      supplierInfo = getPddStoreName();
    }
    return {
      items: result.items || [],
      supplierName: supplierInfo.name,
      productUrl: getProductUrl(platform),
      debug: { ...(result.debug || {}), supplierStrategy: supplierInfo.strategy,
        supplierCandidateCount: supplierInfo.candidateCount ?? null,
        supplierCandidates: supplierInfo.candidates ?? [] }
    };
  }
  globalThis.SkuCopierExtract = { extract };
})();
