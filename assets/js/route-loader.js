(function () {
  'use strict';

  function currentRoute() {
    return (window.location.hash || '#/').split('?')[0];
  }

  var readingRequest = null;
  function readingState(message, retry) {
    document.querySelectorAll('#recent-reading-list, #reading-dashboard, #latest-reading-page').forEach(function (element) {
      if (element.dataset.mounted === 'true') return;
      element.innerHTML = '<p role="status">' + message + (retry ? ' <button type="button" data-reading-retry>重试</button>' : '') + '</p>';
    });
  }

  function update() {
    var route = currentRoute();
    var needsReadingData = route === '#/' || /^#\/docs\/(?:latest|library)(?:[.?/#]|$)/.test(route);
    var isYearArchive = /^#\/docs\/years\/\d{4}(?:\.md)?(?:[?#]|$)/.test(route);
    var isReadingNote = /^#\/docs\/(?:read|read-history|booklists|wechat)\//.test(route);
    var decodedRoute = route;
    try { decodedRoute = decodeURIComponent(route); } catch (error) { /* Ignore malformed routes. */ }
    var isRuohua = /^#\/docs\/other\/若华(?:阅读笔记|日记)(?:\.md)?$/.test(decodedRoute);
    var isHistoryNote = /^#\/docs\/read-history\/《(?:中国|世界)通史》纪录片学习笔记(?:\.md)?$/.test(decodedRoute);
    var isArticle = isReadingNote || /^#\/docs\/other\/.+/.test(decodedRoute) || /^#\/docs\/think\/think(?:\.md)?$/.test(decodedRoute);

    window.DocReadResources.script('assets/js/section-fold.js')
      .catch(function (error) { console.error(error); });

    if (needsReadingData) {
      if (!readingRequest) {
        readingRequest = window.DocReadResources.json('assets/data/reading-data.json')
          .then(function (data) { window.DOC_READ_DATA = data; })
          .then(function () { return window.DocReadResources.script('assets/js/reading-dashboard.js'); })
          .then(function () { document.dispatchEvent(new CustomEvent('doc-read:widgets-ready')); })
          .catch(function () { readingState('阅读数据加载失败，请检查网络后重试。', true); })
          .finally(function () { readingRequest = null; });
      }
    }
    if (isYearArchive) {
      window.DocReadResources.script('assets/js/year-word-total.js')
        .then(function () { window.DocReadYearWordTotal.mount(); })
        .catch(function (error) { console.error(error); });
    }
    if (isHistoryNote) {
      window.DocReadResources.script('assets/js/history-outline.js')
        .then(function () { window.DocReadHistoryOutline.mount(); })
        .catch(function (error) { console.error(error); });
    }
    if (isArticle) {
      window.DocReadResources.script('assets/js/history-reading-stats.js')
        .then(function () { window.DocReadHistoryStats.mount(); })
        .catch(function (error) { console.error(error); });
    }
    if (isReadingNote) {
      Promise.all([
        window.DocReadResources.script('assets/js/wechat-copy.js'),
        window.DocReadResources.script('assets/js/typo-checker.js'),
        window.DocReadResources.script('assets/js/xhs-export.js'),
        window.DocReadResources.script('assets/js/random-reading.js'),
        window.DocReadResources.script('assets/js/title-copy.js')
      ]).then(function () { window.DocReadTitleCopy.mount(); })
        .catch(function (error) { console.error(error); });
    }
    if (isRuohua) {
      Promise.all([
        window.DocReadResources.script('assets/js/title-copy.js'),
        window.DocReadResources.script('assets/js/ruohua-copy.js')
      ]).then(function () { window.DocReadRuohuaCopy.mount(); })
        .catch(function (error) { console.error(error); });
    }
  }

  document.addEventListener('click', function (event) {
    if (!event.target.closest('[data-reading-retry]')) return;
    readingState('正在重新读取阅读数据…', false);
    update();
  });
  window.addEventListener('hashchange', update);
  document.addEventListener('doc-read:rendered', update);
  document.addEventListener('DOMContentLoaded', update);
  update();
}());
