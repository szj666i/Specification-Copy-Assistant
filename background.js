// background.js - Service Worker
// 处理剪贴板回退方案和扩展状态管理

chrome.runtime.onInstalled.addListener(() => {
  console.log('[SKU复制助手] 扩展已安装');
});

// 监听来自 content script 的复制请求（作为 navigator.clipboard 的回退方案）
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'copyText') {
    // Service Worker 中无法直接访问 document.execCommand
    // 但可以通过 chrome.offscreen API 或直接返回让 content script 处理
    // 这里主要做消息中转和日志
    console.log('[SKU复制助手] 收到复制请求:', request.text?.substring(0, 50));
    sendResponse({ success: true, received: true });
    return true;
  }

  if (request.action === 'getPlatformInfo') {
    sendResponse({ platform: request.platform || 'unknown' });
    return true;
  }
});
