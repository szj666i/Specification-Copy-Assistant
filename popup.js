// popup.js - 扩展弹窗逻辑

document.addEventListener('DOMContentLoaded', () => {
  const currentPageEl = document.getElementById('current-page');

  // 获取当前活动标签页信息
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]) {
      const rawUrl = tabs[0].url || '';
      let platform = '非支持平台';
      try {
        const parsed = new URL(rawUrl);
        const host = parsed.hostname.toLowerCase();
        if (parsed.protocol === 'https:' && host === 'detail.1688.com' && /^\/offer\/[^/]+\/?$/.test(parsed.pathname)) {
          platform = '1688 商品详情页';
        } else if (parsed.protocol === 'https:' && host === 'mobile.yangkeduo.com' && parsed.pathname === '/goods.html') {
          platform = '拼多多商品详情页';
        } else if (!rawUrl) {
          platform = '未检测到';
        }
      } catch (_) {
        platform = '未检测到';
      }
      currentPageEl.textContent = platform;
      currentPageEl.className = 'info-value ' +
        (platform === '未检测到' || platform === '非支持平台' ? 'inactive' : 'active');
    }
  });
});
