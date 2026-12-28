/**
 * 货源规格复制助手 V1.0.0 - Content Script
 * 仅支持：拼多多商品详情页、1688商品详情页
 * 功能：选中商品规格后，自动提取 SKU名称、供应商名称、商品网址，浮窗展示并支持单项一键复制
 */
(function () {
  'use strict';

  // ========== 全局状态 ==========
  const state = {
    platform: null,       // '1688' | 'pinduoduo'
    skuName: '',
    items: [],
    debug: {},
    supplierName: '',
    productUrl: '',
    panelVisible: true,
    observer: null,
    debounceTimer: null,
    lastSkuKey: ''
  };

  // ========== 工具函数 ==========

  /** 防抖执行 */
  function debounce(fn, delay) {
    return function (...args) {
      clearTimeout(state.debounceTimer);
      state.debounceTimer = setTimeout(() => fn.apply(this, args), delay);
    };
  }

  /** 清理文本：去除多余空白、换行 */
  function cleanText(text) {
    if (!text) return '';
    return text.replace(/\s+/g, ' ').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  }

  /** 复制文本到剪贴板（双方案） */
  async function copyToClipboard(text) {
    if (!text) return false;
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      // 回退方案：创建临时 textarea
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        textarea.style.top = '-9999px';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        textarea.setSelectionRange(0, text.length);
        const success = document.execCommand('copy');
        document.body.removeChild(textarea);
        return success;
      } catch (e2) {
        console.error('[货源规格复制助手] 复制失败:', e2);
        return false;
      }
    }
  }

  /** 显示 Toast 提示 */
  function showToast(message, type = 'success') {
    const existing = document.getElementById('sku-copier-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'sku-copier-toast';
    toast.className = `sku-copier-toast sku-copier-toast-${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, 1800);
  }

  // ========== 平台检测 ==========
  function detectPlatform() {
    let currentUrl;
    try { currentUrl = new URL(location.href); } catch (_) { return null; }
    if (currentUrl.protocol !== 'https:') return null;
    const host = currentUrl.hostname.toLowerCase();
    const path = currentUrl.pathname;
    // Only show the floating panel on the two explicitly requested product-detail URL types.
    if (host === 'detail.1688.com' && /^\/offer\/[^/]+\/?$/.test(path)) return '1688';
    if (host === 'mobile.yangkeduo.com' && path === '/goods.html') return 'pinduoduo';
    return null;
  }

  // ========== 统一提取入口 ==========
  function extractAll() {
    if (!state.platform) return false;
    const result = globalThis.SkuCopierExtract.extract(state.platform);
    state.items = result.items || [];
    state.skuName = state.items.map(item => item.skuText).join('；');
    state.supplierName = result.supplierName;
    state.productUrl = result.productUrl;
    state.debug = result.debug;
    const key = JSON.stringify([state.skuName, state.supplierName, state.productUrl,
      state.items.map(item => item.quantity)]);
    const changed = key !== state.lastSkuKey;
    state.lastSkuKey = key;
    if (changed) updatePanel();
    return changed;
  }

  const debouncedExtract = debounce(extractAll, 200);

  // ========== 浮窗 UI ==========
  let panelEl = null;
  let badgeEl = null;

  function createPanel() {
    if (document.getElementById('sku-copier-panel')) return;

    panelEl = document.createElement('div');
    panelEl.id = 'sku-copier-panel';
    panelEl.className = 'sku-copier-panel';
    panelEl.innerHTML = `
      <div class="sku-copier-header" id="sku-copier-drag-handle">
        <div class="sku-copier-title">
          <span class="sku-copier-icon" aria-hidden="true"><span class="sku-copier-icon-glyph">⌘</span></span>
          <span>货源规格复制助手</span>
          <span class="sku-copier-platform" id="sku-copier-platform-tag"></span>
        </div>
        <div class="sku-copier-actions">
          <button class="sku-copier-btn sku-copier-btn-refresh" id="sku-copier-refresh" title="重新获取">🔄</button>
          <button class="sku-copier-btn sku-copier-btn-minimize" id="sku-copier-minimize" title="最小化">—</button>
        </div>
      </div>
      <div class="sku-copier-body">
        <div class="sku-copier-field" data-field="sku">
          <div class="sku-copier-field-label">SKU 名称</div>
          <div class="sku-copier-field-row">
            <div class="sku-copier-field-value" id="sku-copier-sku-value">未检测到规格选择</div>
            <button class="sku-copier-copy-btn" data-copy="sku" title="复制SKU名称">复制</button>
          </div>
          <div class="sku-copier-hint" id="sku-copier-sku-hint">只读取当前选中的规格</div>
        </div>
        <div class="sku-copier-field" data-field="supplier">
          <div class="sku-copier-field-label">供应商名称</div>
          <div class="sku-copier-field-row">
            <div class="sku-copier-field-value" id="sku-copier-supplier-value">未检测到</div>
            <button class="sku-copier-copy-btn" data-copy="supplier" title="复制供应商名称">复制</button>
          </div>
        </div>
        <div class="sku-copier-field" data-field="url">
          <div class="sku-copier-field-label">商品网址</div>
          <div class="sku-copier-field-row">
            <div class="sku-copier-field-value sku-copier-url-value" id="sku-copier-url-value">未检测到</div>
            <button class="sku-copier-copy-btn" data-copy="url" title="复制完整商品网址">复制</button>
          </div>
          <div class="sku-copier-hint sku-copier-url-hint" id="sku-copier-url-hint">复制时保留完整商品链接</div>
        </div>
        <div class="sku-copier-footer">
          <button class="sku-copier-copy-all-btn" id="sku-copier-copy-all">一键复制全部（粘贴 Excel）</button>
          <button class="sku-copier-debug-btn" id="sku-copier-debug" title="复制当前识别状态，不包含网页全部内容">复制诊断信息（识别失败时使用）</button>
        </div>
      </div>
    `;

    document.body.appendChild(panelEl);

    // 平台标签
    const platformTag = document.getElementById('sku-copier-platform-tag');
    platformTag.textContent = state.platform === '1688' ? '1688' : '拼多多';
    platformTag.className = `sku-copier-platform sku-copier-platform-${state.platform}`;
    if (state.platform === 'pinduoduo') {
      panelEl.querySelector('[data-field="supplier"] .sku-copier-field-label').textContent = '店铺名称（供应商）';
      const urlHint = panelEl.querySelector('#sku-copier-url-hint');
      if (urlHint) urlHint.textContent = '保留地址栏完整链接及全部参数';
    }
    if (state.platform === '1688') {
      // 1688 会把选过的规格累加保留，这里给一个清空入口重新开始。
      const label = panelEl.querySelector('[data-field="sku"] .sku-copier-field-label');
      const clearBtn = document.createElement('button');
      clearBtn.id = 'sku-copier-clear';
      clearBtn.type = 'button';
      clearBtn.className = 'sku-copier-clear-btn';
      clearBtn.title = '清空已累计的规格';
      clearBtn.textContent = '清空';
      label.appendChild(clearBtn);
      clearBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        globalThis.SKU1688Extractor?.clearPicked?.();
        state.lastSkuKey = '';
        extractAll();
        showToast('已清空', 'success');
      });
    }

    // 绑定事件
    bindPanelEvents();
    setupDrag();
    loadPanelPosition();
  }

  /** 创建最小化徽章 */
  function createBadge() {
    if (document.getElementById('sku-copier-badge')) return;
    badgeEl = document.createElement('div');
    badgeEl.id = 'sku-copier-badge';
    badgeEl.className = 'sku-copier-badge';
    badgeEl.innerHTML = '<span class="sku-copier-badge-glyph">⌘</span>';
    badgeEl.title = '展开货源规格复制助手';
    document.body.appendChild(badgeEl);

    badgeEl.addEventListener('click', () => {
      panelEl.style.display = 'block';
      badgeEl.remove();
      badgeEl = null;
      state.panelVisible = true;
    });
  }

  /** 绑定面板事件 */
  function bindPanelEvents() {
    // 单项复制
    panelEl.querySelectorAll('.sku-copier-copy-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const field = btn.dataset.copy;
        let text = '';
        let label = '';
        if (field === 'sku') { text = state.skuName; label = 'SKU名称'; }
        else if (field === 'supplier') { text = state.supplierName; label = '供应商名称'; }
        else if (field === 'url') { text = state.productUrl; label = '商品网址'; }

        if (!text) {
          showToast('暂无内容可复制', 'warning');
          return;
        }

        const success = await copyToClipboard(text);
        if (success) {
          showToast(`${label}已复制`, 'success');
          btn.classList.add('copied');
          btn.textContent = '✓';
          setTimeout(() => {
            btn.classList.remove('copied');
            btn.textContent = '复制';
          }, 1500);
        } else {
          showToast('复制失败，请手动复制', 'error');
        }
      });
    });

    // 一键复制全部
    document.getElementById('sku-copier-copy-all').addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!state.skuName && !state.supplierName && !state.productUrl) {
        showToast('暂无内容可复制', 'warning');
        return;
      }
      const lines = state.items.length ? state.items.map(item => [item.skuText, state.supplierName, state.productUrl].join('\t')) : [[state.skuName, state.supplierName, state.productUrl].join('\t')];
      const allText = lines.join('\n');
      const success = await copyToClipboard(allText);
      if (success) {
        showToast(`复制成功：${lines.length} 行 × 3 列，可粘贴 Excel`, 'success');
      } else {
        showToast('复制失败，请手动复制', 'error');
      }
    });

    // 识别失败时，复制最少必要的诊断数据，便于适配真实1688/拼多多页面。
    document.getElementById('sku-copier-debug').addEventListener('click', async (e) => {
      e.stopPropagation();
      const snapshot = {
        version: '1.0.0', platform: state.platform,
        skuName: state.skuName, supplierName: state.supplierName,
        productUrl: state.productUrl, debug: state.debug,
        inputSamples: [...document.querySelectorAll('input')].filter(el => !el.closest('#sku-copier-panel')).slice(0, 20)
          .map(el => ({type: el.type, className: String(el.className).slice(0, 120),
              value: /number|text|tel/.test(el.type) ? (Number.isFinite(+el.value) && el.value.length < 8 ? el.value : '<已隐藏>') : '<已隐藏>'})),
        selectionSamples: [...document.querySelectorAll('[aria-selected="true"],[aria-pressed="true"],[class*="selected" i],[class*="active" i]')]
          .filter(el => !el.closest('#sku-copier-panel')).slice(0, 20)
          .map(el => ({tag: el.tagName, className: String(el.className).slice(0, 120),
            text: cleanText(el.textContent).slice(0, 100)}))
      };
      const ok = await copyToClipboard(JSON.stringify(snapshot, null, 2));
      showToast(ok ? '已复制诊断信息' : '复制失败', ok ? 'success' : 'warning');
    });

    // 刷新
    document.getElementById('sku-copier-refresh').addEventListener('click', (e) => {
      e.stopPropagation();
      extractAll();
      showToast('已重新获取', 'success');
    });

    // 最小化
    document.getElementById('sku-copier-minimize').addEventListener('click', (e) => {
      e.stopPropagation();
      panelEl.style.display = 'none';
      state.panelVisible = false;
      createBadge();
      savePanelPosition();
    });
  }

  /** 更新面板内容 */
  function updatePanel() {
    if (!panelEl) return;

    const skuEl = document.getElementById('sku-copier-sku-value');
    const supplierEl = document.getElementById('sku-copier-supplier-value');
    const urlEl = document.getElementById('sku-copier-url-value');

    skuEl.textContent = state.skuName || '未检测到已选规格（请先在页面选择）';
    skuEl.title = state.skuName || '';
    const hint = document.getElementById('sku-copier-sku-hint');
    if (hint) {
      if (state.debug && state.debug.skuSource) {
        hint.textContent = state.debug.skuSource;
      } else if (state.items.length) {
        hint.textContent = state.platform === '1688'
          ? `已累计 ${state.items.length} 款，换规格选择会自动累加`
          : `已选 ${state.items.length} 款`;
      } else {
        hint.textContent = '只读取当前选中的规格，不复制商品标题';
      }
    }
    skuEl.classList.toggle('empty', !state.skuName);

    supplierEl.textContent = state.supplierName || (state.platform === 'pinduoduo' ? '未识别，请重试' : '未检测到');
    supplierEl.title = state.supplierName || (state.platform === 'pinduoduo' ? '未识别，请重试' : '');
    supplierEl.classList.toggle('empty', !state.supplierName);

    urlEl.textContent = state.productUrl || '未检测到';
    urlEl.title = state.productUrl || '';
    urlEl.classList.toggle('empty', !state.productUrl);
  }

  // ========== 拖拽功能 ==========
  function setupDrag() {
    const handle = document.getElementById('sku-copier-drag-handle');
    let isDragging = false;
    let startX, startY, startLeft, startTop;

    handle.addEventListener('mousedown', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      isDragging = true;
      const rect = panelEl.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      startLeft = rect.left;
      startTop = rect.top;
      panelEl.style.transition = 'none';
      e.preventDefault();
    });

    document.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      let newLeft = startLeft + dx;
      let newTop = startTop + dy;

      // 边界限制
      const maxLeft = window.innerWidth - panelEl.offsetWidth - 10;
      const maxTop = window.innerHeight - 60;
      newLeft = Math.max(10, Math.min(newLeft, maxLeft));
      newTop = Math.max(10, Math.min(newTop, maxTop));

      panelEl.style.left = newLeft + 'px';
      panelEl.style.top = newTop + 'px';
      panelEl.style.right = 'auto';
      panelEl.style.bottom = 'auto';
    });

    document.addEventListener('mouseup', () => {
      if (isDragging) {
        isDragging = false;
        panelEl.style.transition = '';
        savePanelPosition();
      }
    });
  }

  /** 保存面板位置 */
  function savePanelPosition() {
    if (!panelEl) return;
    const rect = panelEl.getBoundingClientRect();
    try {
      localStorage.setItem('sku-copier-position', JSON.stringify({
        left: rect.left,
        top: rect.top
      }));
    } catch (e) {}
  }

  /** 加载面板位置 */
  function loadPanelPosition() {
    try {
      const saved = localStorage.getItem('sku-copier-position');
      if (saved) {
        const pos = JSON.parse(saved);
        if (pos.left !== undefined && pos.top !== undefined) {
          panelEl.style.left = pos.left + 'px';
          panelEl.style.top = pos.top + 'px';
          panelEl.style.right = 'auto';
          panelEl.style.bottom = 'auto';
        }
      }
    } catch (e) {}
  }

  // ========== 实时监听：数量 input/change + SKU 点击 + 动态弹层 DOM ==========
  function setupDetection() {
    const isOwnNode = (node) => node?.nodeType === 1 &&
      (node.id === 'sku-copier-panel' || node.id === 'sku-copier-badge' ||
       node.id === 'sku-copier-toast' || !!node.closest?.('#sku-copier-panel,#sku-copier-badge,#sku-copier-toast'));

    for (const type of ['click', 'input', 'change', 'keyup']) {
      document.addEventListener(type, event => {
        if (isOwnNode(event.target)) return;
        // 在 React/Vue 输入框中 value 可即时改变，但不改变 DOM 属性
        debouncedExtract();
      }, true);
    }
    state.observer = new MutationObserver(mutations => {
      if (mutations.some(m => !isOwnNode(m.target) &&
          [...m.addedNodes].some(n => !isOwnNode(n)) ||
          (m.type === 'attributes' && !isOwnNode(m.target)) ||
          (m.type === 'characterData' && !isOwnNode(m.target?.parentElement)))) {
        debouncedExtract();
      }
    });
    state.observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class','aria-selected','aria-pressed','aria-checked','data-state','value','style']
    });
    let lastUrl = location.href;
    setInterval(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        const nextPlatform = detectPlatform();
        state.lastSkuKey = '';

        // Never leave the panel visible if a single-page app navigates away from a supported product URL.
        if (!nextPlatform) {
          state.skuName = '';
          state.items = [];
          state.supplierName = '';
          state.productUrl = '';
          state.debug = {};
          panelEl?.remove();
          badgeEl?.remove();
          document.getElementById('sku-copier-toast')?.remove();
          panelEl = null;
          badgeEl = null;
          state.platform = null;
          state.panelVisible = false;
          return;
        }

        // If the app changes between supported product pages, clear old values before re-reading.
        state.skuName = '';
        state.items = [];
        state.supplierName = '';
        state.productUrl = '';
        state.debug = {};
        if (!panelEl || state.platform !== nextPlatform) {
          panelEl?.remove();
          badgeEl?.remove();
          panelEl = null;
          badgeEl = null;
          state.platform = nextPlatform;
          state.panelVisible = true;
          createPanel();
        } else {
          updatePanel();
        }
        state.platform = nextPlatform;
        setTimeout(extractAll, 400);
      }
    }, 650);
    window.addEventListener('pageshow', debouncedExtract);
  }

  // ========== 初始化 ==========
  function init() {
    state.platform = detectPlatform();
    if (!state.platform) {
      console.log('[货源规格复制助手] 当前页面不是支持的商品详情页');
      return;
    }

    console.log(`[货源规格复制助手 V1.0.0] 已加载，平台：${state.platform}`);

    // 创建浮窗
    createPanel();

    // 设置检测
    setupDetection();

    // 延迟首次提取（等待页面渲染完成）
    setTimeout(() => {
      extractAll();
    }, 1500);

    // 页面完全加载后再提取一次
    if (document.readyState !== 'complete') {
      window.addEventListener('load', () => {
        setTimeout(extractAll, 500);
      });
    }

    // 多次重试：针对懒加载的店铺信息，在不同时间点重新提取
    // 尤其拼多多移动端，店铺信息可能在页面下方，需要滚动后才加载
    const retryDelays = [3000, 5000, 8000, 12000];
    retryDelays.forEach((delay, index) => {
      setTimeout(() => {
        // 如果供应商名称还没找到，才重试
        extractAll();
      }, delay);
    });
  }

  // 启动
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
