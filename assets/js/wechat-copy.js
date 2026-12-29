(function () {
  'use strict';

  var canonical = document.querySelector('link[rel="canonical"]');
  var PUBLIC_SITE = canonical
    ? canonical.href
    : new URL('./', window.location.href.split('#')[0]).href;
  var wechatButton = document.getElementById('wechat-copy');
  var zhihuButton = document.getElementById('zhihu-copy');
  var tools = document.getElementById('reading-tools');
  var toast = document.getElementById('wechat-copy-toast');
  var READING_FONT = '"Noto Serif SC", "Source Han Serif SC", "Songti SC", STSong, serif';
  var HEADING_FONT = 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';

  function applyStyles(element, styles) {
    Object.keys(styles).forEach(function (property) {
      element.style[property] = styles[property];
    });
  }

  function unwrap(element) {
    var parent = element.parentNode;
    while (element.firstChild) parent.insertBefore(element.firstChild, element);
    parent.removeChild(element);
  }

  function isLocalUrl(url) {
    return url.protocol === 'file:' || /^(?:localhost|127\.0\.0\.1|\[::1\])$/i.test(url.hostname);
  }

  function projectRelativePath(url) {
    var canonicalUrl = new URL(PUBLIC_SITE);
    var projectName = canonicalUrl.pathname.split('/').filter(Boolean).pop();
    var marker = projectName ? '/' + projectName + '/' : '';
    var markerIndex = marker ? url.pathname.lastIndexOf(marker) : -1;
    if (markerIndex !== -1) return url.pathname.slice(markerIndex + marker.length);
    var knownPath = url.pathname.match(/\/(assets|docs)\/.+$/);
    return knownPath ? knownPath[0].replace(/^\//, '') : url.pathname.replace(/^\//, '');
  }

  function currentPublicRoute(anchor) {
    var route = (window.location.hash || '#/').split('?')[0];
    return PUBLIC_SITE + 'index.html' + route + (anchor ? '?id=' + anchor : '');
  }

  function publicUrl(href) {
    if (!href) return href;
    if (href.indexOf('#/') === 0) return PUBLIC_SITE + 'index.html' + href;
    if (href.charAt(0) === '#') return currentPublicRoute(href.slice(1));
    if (href.indexOf('/docs/') === 0) {
      return PUBLIC_SITE + 'index.html#' + href.replace(/\.md(?=$|[?#])/, '');
    }

    var resolved = new URL(href, window.location.href);
    if (isLocalUrl(resolved)) {
      if (resolved.hash.indexOf('#/docs/') === 0) return PUBLIC_SITE + 'index.html' + resolved.hash;
      var relative = projectRelativePath(resolved);
      if (relative.indexOf('docs/') === 0) {
        return PUBLIC_SITE + 'index.html#/' + relative.replace(/\.md(?=$|[?#])/, '');
      }
      return new URL(relative, PUBLIC_SITE).href;
    }
    return resolved.href;
  }

  function publicAssetUrl(src) {
    if (!src || /^(?:data:|blob:)/i.test(src)) return src;
    var resolved = new URL(src, window.location.href);
    if (!isLocalUrl(resolved) && /^https?:$/i.test(resolved.protocol)) return resolved.href;
    return new URL(projectRelativePath(resolved), PUBLIC_SITE).href;
  }

  function sanitizeAttributes(element, stripInlineStyles) {
    Array.from(element.attributes || []).forEach(function (attribute) {
      if (
        /^on/i.test(attribute.name)
        || attribute.name === 'id'
        || attribute.name === 'class'
        || attribute.name.indexOf('data-') === 0
        || attribute.name.indexOf('aria-') === 0
        || (stripInlineStyles && attribute.name === 'style')
      ) {
        element.removeAttribute(attribute.name);
      }
    });
  }

  // Measure verse lines independently of hidden folds, viewport size and long notes.
  function poemCardWidth(card) {
    var verse = card.querySelector('.libai-poem-verse');
    if (!verse) return 180;
    var measure = verse.cloneNode(true);
    measure.removeAttribute('class');
    measure.querySelectorAll('.libai-poem-ellipsis').forEach(function (ellipsis) {
      ellipsis.replaceWith(document.createElement('br'));
    });
    applyStyles(measure, { position: 'fixed', left: '-10000px', top: '0', visibility: 'hidden',
      pointerEvents: 'none', display: 'inline-block', width: 'max-content', minWidth: '0', maxWidth: 'none',
      margin: '0', padding: '0', border: '0', fontFamily: READING_FONT, fontSize: '14px', fontWeight: '400',
      letterSpacing: 'normal', wordSpacing: 'normal', textIndent: '0', whiteSpace: 'nowrap' });
    document.body.appendChild(measure);
    try {
      // 28px padding + 2px border + a little room for fractional font metrics.
      return Math.max(180, Math.ceil(measure.getBoundingClientRect().width) + 34);
    } finally {
      measure.remove();
    }
  }

  function prepareArticle(source, options) {
    options = options || {};
    var article = source.cloneNode(true);
    if (options.indentZhihuParagraphs) indentZhihuParagraphs(article);
    // This must run on the clone before classes/data attributes are stripped.
    // Exact text matching also covers a copy before the async history mount finishes.
    if (options.excludeHistoryMetadata) {
      article.querySelectorAll(':scope > p').forEach(function (paragraph) {
        if (isHistoryStudyTime(paragraph) || isHistoryWatch(paragraph)) paragraph.remove();
      });
      article.querySelectorAll(':scope > blockquote').forEach(function (quote) {
        var text = quote.textContent.trim();
        if (/^学习日期待核对[：:]/.test(text) && /集原记为\s*\d{4}年\d{1,2}月\d{1,2}日/.test(text) &&
            /此处保留原值。朝代归属和集数顺序沿用原记录。$/.test(text)) quote.remove();
      });
    }
    article.querySelectorAll('.section-fold-item[hidden]').forEach(function (element) {
      element.removeAttribute('hidden');
    });
    article.querySelectorAll('.countable, .docsify-copy-code-button, .pagination-item, script, style, button, noscript').forEach(function (element) {
      element.remove();
    });
    article.querySelectorAll('.article-title-row').forEach(unwrap);

    article.querySelectorAll('a.anchor').forEach(unwrap);
    if (options.excludePoemSources) {
      article.querySelectorAll('.libai-poem-source').forEach(function (source) { source.remove(); });
    }
    // Preserve the compact poem notes when CSS classes are stripped for copying.
    article.querySelectorAll('.libai-poem-grid').forEach(function (grid) {
      var paired = grid.classList.contains('libai-poem-pair');
      // Inline blocks wrap without flex/grid CSS, which pasted editors may discard.
      applyStyles(grid, { display: 'block', margin: '12px 0', textIndent: '0',
        fontSize: '0', lineHeight: '0', textAlign: 'left', whiteSpace: 'normal',
        letterSpacing: 'normal', wordSpacing: 'normal' });
      grid.querySelectorAll('.libai-poem-card').forEach(function (card, index) {
        var green = index % 2 === 1;
        var edge = paired ? '#dfd0ee' : green ? '#d4e3d7' : '#e9dbb7';
        // Use each poem's natural line width; let metadata and explanations wrap.
        applyStyles(card, { display: 'inline-block', verticalAlign: 'top', width: poemCardWidth(card) + 'px', maxWidth: 'calc(100% - 12px)',
          boxSizing: 'border-box', margin: '0 12px 12px 0', padding: '13px 14px', backgroundColor: paired ? '#f7f2fc' : green ? '#f0f6f1' : '#fff9e9',
          border: '1px solid ' + edge, borderTop: '3px solid ' + (paired ? '#b69acc' : green ? '#a9c3af' : '#d7bd7c'),
          borderRadius: '4px', color: '#494239', fontSize: '14px', lineHeight: '1.75', textAlign: 'left', textIndent: '0' });
        card.querySelectorAll('.libai-poem-source').forEach(function (source) {
          applyStyles(source, { borderTop: '1px dashed ' + edge, marginTop: '10px', paddingTop: '7px' });
        });
      });
    });
    article.querySelectorAll('.libai-poem-title').forEach(function (title) {
      applyStyles(title, { fontFamily: 'system-ui, "PingFang SC", sans-serif', fontSize: '14px', fontWeight: '650', margin: '0 0 4px', textAlign: 'left' });
    });
    article.querySelectorAll('.libai-poem-verse').forEach(function (verse) {
      applyStyles(verse, { fontSize: '14px', lineHeight: '1.75', margin: '9px 0 0', textAlign: 'center', textIndent: '0',
        letterSpacing: 'normal', wordSpacing: 'normal', wordBreak: 'normal', overflowWrap: 'break-word' });
    });
    article.querySelectorAll('.libai-poem-ellipsis').forEach(function (ellipsis) {
      applyStyles(ellipsis, { display: 'block', fontSize: '12px', lineHeight: '1.25', color: '#776c5c', textAlign: 'center', textIndent: '0' });
    });
    article.querySelectorAll('.libai-poem-story').forEach(function (story) {
      applyStyles(story, { borderLeft: '2px solid #c9b8d7', color: '#75677d',
        fontFamily: 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif',
        fontSize: '12px', fontWeight: '400', lineHeight: '1.65', marginTop: '10px', paddingLeft: '9px',
        textAlign: 'left', textIndent: '0' });
    });
    article.querySelectorAll('.libai-poem-meta, .libai-poem-source, .libai-poem-guide').forEach(function (note) {
      applyStyles(note, { color: '#776c5c', fontSize: '12px', lineHeight: '1.55', textAlign: 'left', textIndent: '0' });
    });
    // WeChat flattens DIV blocks on paste but preserves styled SECTION wrappers.
    article.querySelectorAll('div[class^="libai-poem-"]').forEach(function (block) {
      var section = document.createElement('section');
      section.style.cssText = block.style.cssText;
      while (block.firstChild) section.appendChild(block.firstChild);
      block.replaceWith(section);
    });
    if (options.excludeHistoryReflectionSection) {
      article.querySelectorAll(':scope > h2').forEach(function (heading) {
        if (heading.textContent.trim() !== '阅读总结与观后感') return;
        var node = heading.nextSibling;
        heading.remove();
        // Include collapsed content and comments, stopping at the next peer section.
        while (node && !/^(?:H1|H2)$/.test(node.nodeName)) {
          var next = node.nextSibling;
          node.remove();
          node = next;
        }
      });
    }
    article.querySelectorAll('a').forEach(function (link) {
      var href = publicUrl(link.getAttribute('href'));
      if (href) link.setAttribute('href', href);
      else link.removeAttribute('href');
      link.removeAttribute('target');
      link.removeAttribute('rel');
    });
    article.querySelectorAll('img').forEach(function (image) {
      var src = publicAssetUrl(image.getAttribute('src') || image.src);
      if (src) image.setAttribute('src', src);
      else image.removeAttribute('src');
      image.removeAttribute('data-origin');
    });

    article.querySelectorAll('.reading-image-with-caption').forEach(function (wrapper) {
      applyStyles(wrapper, { display: 'block', textIndent: '0' });
    });
    article.querySelectorAll('.reading-image-caption').forEach(function (caption) {
      applyStyles(caption, { display: 'block', color: '#b2b2b2', fontSize: '12px', fontWeight: '400', lineHeight: '1.75', textAlign: 'center', textIndent: '0', margin: '0' });
    });

    // Resolve the accent before sanitizing the class that distinguishes a tale from its heading.
    if (options.inlineFairyTaleTitles) {
      var titles = article.querySelectorAll('h3 .fairy-tale-title, h4 .fairy-tale-title');
      if (titles.length) {
        var accent = window.getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#8b22e8';
        titles.forEach(function (title) { title.style.color = accent; });
      }
    }

    article.querySelectorAll('*').forEach(function (element) {
      sanitizeAttributes(element, options.stripInlineStyles);
    });
    if (options.cleanRoot) sanitizeAttributes(article, options.stripInlineStyles);

    return article;
  }

  function isHistoryArticle(source, book) {
    var path = (window.location.hash || '').split('?')[0].replace(/^#\//, '').replace(/\.md$/, '');
    try { path = decodeURIComponent(path); } catch (_) { return false; }
    var title = source.querySelector('h1');
    return path === 'docs/read-history/' + book + '纪录片学习笔记' && title &&
      title.textContent.trim().startsWith(book) &&
      /^\s*(?:100\s*集\s*)?纪录片学习笔记(?:\s|\||$)/.test(title.textContent.trim().slice(book.length));
  }

  function isHistoryStudyTime(paragraph) {
    return /^学习时间\s*[：:]\s*\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日\s*$/.test(paragraph.textContent.trim());
  }

  function isHistoryWatch(paragraph) {
    var link = paragraph.querySelector('a');
    return link && /^观看本集\s*[（(]哔哩哔哩[）)]$/.test(paragraph.textContent.trim()) &&
      /^https:\/\/(?:www\.)?bilibili\.com\/bangumi\/play\/ep\d+(?:[?#]|$)/.test(link.getAttribute('href') || '');
  }

  // Use real paragraphs and inline physical indents: pasted editors do not retain
  // the site's outline classes, and a single paragraph only indents its first line.
  function formatHistoryOutline(article) {
    var circledNumber = /^[①-⑳㉑-㉟㊱-㊿]/;
    var letterNumber = /^[a-zA-Z][).）．]/;
    article.querySelectorAll(':scope > p').forEach(function (paragraph) {
      var lines = Array.from(paragraph.children).filter(function (node) { return node.tagName === 'SPAN'; });
      if (!lines.some(function (line) { return circledNumber.test(line.textContent.trim()); })) return;
      // Only convert the spreadsheet's span + br groups, never mixed prose or media.
      if (!Array.from(paragraph.childNodes).every(function (node) {
        return node.nodeType === 3 ? !node.textContent.trim() :
          node.nodeType === 8 || /^(?:SPAN|BR)$/.test(node.nodeName);
      }) || paragraph.querySelector('img, svg, video, iframe')) return;

      var group = document.createElement('section');
      applyStyles(group, { margin: paragraph.style.margin, padding: '0', textIndent: '0' });
      var hasTopic = false;
      var numberLevel = 1;
      lines.forEach(function (line) {
        if (!line.textContent.trim()) return;
        var text = line.textContent.trim();
        var isNumber = circledNumber.test(text);
        var isLetter = letterNumber.test(text);
        var level = 1;
        if (isNumber) {
          numberLevel = hasTopic ? 2 : 1;
          level = numberLevel;
        } else if (isLetter) {
          level = numberLevel + 1;
        } else {
          hasTopic = true;
        }
        var row = document.createElement('p');
        row.style.cssText = paragraph.style.cssText;
        applyStyles(row, { margin: '0', marginLeft: (level * 2) + 'em',
          padding: '0', paddingLeft: isNumber || isLetter ? '1.4em' : '0',
          textIndent: isNumber || isLetter ? '-1.4em' : '0',
          textAlign: 'left', boxSizing: 'border-box' });
        row.appendChild(line);
        group.appendChild(row);
      });
      paragraph.replaceWith(group);
    });
  }

  function styleArticle(source) {
    var isChinaHistory = isHistoryArticle(source, '《中国通史》');
    var isWorldHistory = isHistoryArticle(source, '《世界通史》');
    var article = prepareArticle(source, {
      excludeHistoryMetadata: isChinaHistory,
      excludeHistoryReflectionSection: isChinaHistory,
      inlineFairyTaleTitles: true,
      excludePoemSources: true
    });

    article.querySelectorAll('img').forEach(function (image) {
      applyStyles(image, {
        borderRadius: '6px',
        display: 'block',
        height: 'auto',
        margin: '0',
        maxWidth: '100%'
      });
    });

    applyStyles(article, {
      // The paste-compatible outer SECTION supplies the grid paper background.
      background: 'transparent',
      boxSizing: 'border-box',
      color: '#3f3f3f',
      fontFamily: READING_FONT,
      fontWeight: '400',
      fontSize: '16px',
      lineHeight: '1.75',
      margin: '0 auto',
      maxWidth: '677px',
      padding: '0 12px 10px',
      wordBreak: 'break-word'
    });

    article.querySelectorAll('h1, h2, h3, h4, h5, h6, th').forEach(function (heading) {
      heading.style.fontFamily = HEADING_FONT;
    });
    article.querySelectorAll('h1').forEach(function (heading) {
      applyStyles(heading, {
        borderBottom: '0',
        color: '#342842',
        fontSize: '20px',
        fontWeight: '700',
        lineHeight: '1.35',
        margin: '12.8px 0 0',
        padding: '0 0 18px',
        textAlign: 'left'
      });
    });
    article.querySelectorAll('h2').forEach(function (heading) {
      applyStyles(heading, {
        borderLeft: '6px solid #e3c9ff',
        color: '#8426ec',
        fontSize: '18px',
        fontWeight: '700',
        lineHeight: '1.45',
        margin: '0 0 22px',
        padding: '4px 0 4px 14px',
        textAlign: 'left'
      });
    });
    article.querySelectorAll('h3').forEach(function (heading) {
      applyStyles(heading, {
        color: '#34495e',
        fontSize: '16px',
        fontWeight: '700',
        lineHeight: '1.5',
        margin: '10px auto',
        padding: '0 0 7px',
        textAlign: 'center',
        display: 'block',
        width: 'fit-content',
        maxWidth: '100%',
        boxSizing: 'border-box',
        overflowWrap: 'anywhere',
        textDecoration: 'none',
        borderBottom: '3px solid #dfc4ff'
      });
    });
    article.querySelectorAll('h4, h5, h6').forEach(function (heading) {
      applyStyles(heading, {
        color: '#34495e',
        fontSize: heading.tagName === 'H4' ? '16.8px' : '18px',
        fontWeight: '700',
        lineHeight: '1.55',
        margin: '28px 0 14px'
      });
    });
    article.querySelectorAll('p').forEach(function (paragraph) {
      var isMetadata = /^\s*(?:date\s*:|总字数[：:])/i.test(paragraph.textContent);
      var containsMedia = Boolean(paragraph.querySelector('img, svg, video, iframe'));
      applyStyles(paragraph, {
        color: isMetadata ? '#b2b2b2' : '#3f3f3f',
        fontSize: isMetadata ? '12px' : '16px',
        lineHeight: '1.75',
        margin: isMetadata ? '0 0 7.2px' : '.6em 0',
        textAlign: containsMedia ? 'center' : 'justify',
        textIndent: isMetadata || containsMedia ? '0' : '2em'
      });
    });
    article.querySelectorAll('strong, b').forEach(function (strong) {
      applyStyles(strong, { color: '#8426ec', fontWeight: '700' });
    });
    article.querySelectorAll('a').forEach(function (link) {
      applyStyles(link, { color: '#8426ec', textDecoration: 'underline', textUnderlineOffset: '3px' });
    });
    article.querySelectorAll('ul, ol').forEach(function (list) {
      var isBodyOrderedList = list.tagName === 'OL' && list.parentNode === article;
      applyStyles(list, {
        fontSize: '16px', lineHeight: '1.75', color: '#3f3f3f', margin: '15px 0',
        paddingLeft: isBodyOrderedList ? '0' : '1.6em',
        listStylePosition: isBodyOrderedList ? 'inside' : 'outside',
        textIndent: '0'
      });
      if (isBodyOrderedList) {
        Array.from(list.children).forEach(function (item) {
          if (item.tagName !== 'LI') return;
          item.style.textIndent = '2em';
          // Keep loose Markdown list paragraphs on the same line as their number.
          if (item.firstElementChild && item.firstElementChild.tagName === 'P') {
            item.firstElementChild.style.display = 'inline';
          }
        });
      }
    });
    article.querySelectorAll('li').forEach(function (item) {
      applyStyles(item, { color: '#3f3f3f', fontSize: '16px', lineHeight: '1.75', margin: '0' });
    });
    article.querySelectorAll('blockquote').forEach(function (quote) {
      applyStyles(quote, {
        background: '#faf6ff',
        borderLeft: '4px solid #b96cff',
        color: '#3f3f3f',
        fontSize: '16px',
        lineHeight: '1.75',
        margin: '9.6px 0',
        padding: '8px 16px'
      });
      quote.querySelectorAll('p').forEach(function (paragraph) { paragraph.style.textIndent = '0'; });
    });
    article.querySelectorAll('table').forEach(function (table) {
      applyStyles(table, { borderCollapse: 'collapse', fontSize: '14px', margin: '26px 0', width: '100%' });
    });
    article.querySelectorAll('th').forEach(function (cell) {
      applyStyles(cell, { background: '#8426ec', border: '1px solid #d8b9fa', color: '#ffffff', fontWeight: '700', padding: '9px 7px', textAlign: 'center' });
    });
    article.querySelectorAll('td').forEach(function (cell) {
      applyStyles(cell, { border: '1px solid #e4d3f4', color: '#3f3f3f', padding: '8px 7px', textAlign: 'left', verticalAlign: 'top' });
    });
    article.querySelectorAll('code').forEach(function (code) {
      applyStyles(code, { background: '#f6effd', borderRadius: '3px', color: '#6f25bd', fontFamily: 'Menlo, Consolas, monospace', padding: '2px 5px' });
    });
    article.querySelectorAll('pre').forEach(function (pre) {
      applyStyles(pre, { background: '#2f2738', borderRadius: '5px', color: '#f7f2fb', lineHeight: '1.65', overflowX: 'auto', padding: '14px' });
      pre.querySelectorAll('code').forEach(function (code) { code.style.background = 'transparent'; code.style.color = 'inherit'; });
    });
    article.querySelectorAll('hr').forEach(function (rule) {
      applyStyles(rule, { border: '0', borderTop: '1px solid #e8d7f8', margin: '16px 0' });
    });

    if (isChinaHistory) {
      article.querySelectorAll(':scope > p').forEach(function (label) {
        var labelText = label.textContent.trim();
        if (!/^(?:本集笔记|著名事件、名人名事、典故|备注)[：:]$/.test(labelText)) return;
        applyStyles(label, { background: 'transparent', border: '0', padding: '0',
          color: '#8426ec', fontSize: '16px', fontWeight: '700',
          lineHeight: '1.75', letterSpacing: 'normal', textAlign: 'left', textIndent: '0' });
        label.querySelectorAll('strong, b, span').forEach(function (text) {
          applyStyles(text, { color: 'inherit', fontSize: 'inherit', fontWeight: 'inherit',
            lineHeight: 'inherit', letterSpacing: 'inherit' });
        });
        if (!/^著名事件、名人名事、典故[：:]$/.test(labelText)) return;
        var details = label.nextElementSibling;
        if (!details || details.tagName !== 'P' || details.querySelector('img')) return;
        applyStyles(details, { background: '#faf6ff', borderLeft: '3px solid #dfc4ff', borderRadius: '0 8px 8px 0',
          fontSize: '15px', lineHeight: '1.9', margin: '0 0 19px', padding: '11px 16px 13px', textIndent: '0' });
        details.querySelectorAll('a').forEach(function (link) {
          applyStyles(link, { color: '#6f25bd', textDecoration: 'underline dotted', textUnderlineOffset: '4px' });
        });
      });
    }
    if (isChinaHistory || isWorldHistory) formatHistoryOutline(article);

    return article;
  }

  function zhihuArticle(source) {
    return prepareArticle(source, {
      cleanRoot: true,
      stripInlineStyles: true,
      indentZhihuParagraphs: true
    });
  }

  function indentZhihuParagraphs(article) {
    // Identify captions and verse before prepareArticle removes their classes.
    var excluded = 'blockquote, li, ul, ol, table, pre, code, figure, figcaption, h1, h2, h3, h4, h5, h6, ' +
      '.article-reading-meta, .reading-date, .history-reading-stats, .reading-image-with-caption, .reading-image-caption, [class*="libai-poem-"]';
    article.querySelectorAll('p').forEach(function (paragraph) {
      if (paragraph.closest(excluded) || !paragraph.textContent.replace(/\u200b/g, '').trim() ||
          paragraph.querySelector('img, svg, video, audio, iframe, code, .reading-image-caption, [class*="libai-poem-"]')) return;
      // Normalize whitespace across leading inline spans without flattening
      // links, emphasis, or explicit line breaks in the paragraph.
      var walker = document.createTreeWalker(paragraph, 4);
      var text;
      while ((text = walker.nextNode())) {
        text.nodeValue = text.nodeValue.replace(/^[\s\u200b]+/, '');
        if (text.nodeValue) break;
      }
      paragraph.insertBefore(document.createTextNode('\u3000\u3000'), paragraph.firstChild);
    });
  }

  function articlePlainText(article) {
    function walk(node) {
      if (!node) return '';
      if (node.nodeType === 3) return node.nodeValue || '';
      if (node.nodeType !== 1) return '';

      var tag = String(node.tagName || '').toUpperCase();
      if (/^(BUTTON|SCRIPT|STYLE|NOSCRIPT)$/.test(tag)) return '';
      if (tag === 'BR') return '\n';
      if (tag === 'IMG') {
        var alt = node.getAttribute && node.getAttribute('alt') || '';
        var caption = node.nextElementSibling;
        return caption && caption.textContent.trim() === alt.trim() ? '' : alt;
      }

      var text = Array.from(node.childNodes || []).map(walk).join('');
      if (tag === 'LI') return '- ' + text.trim() + '\n';
      if (tag === 'TD' || tag === 'TH') return text.trim() + '\t';
      if (tag === 'TR') return text.replace(/\t$/, '') + '\n';
      if (/^(ARTICLE|SECTION|DIV|H[1-6]|P|UL|OL|BLOCKQUOTE|PRE|TABLE)$/.test(tag)) return text.trim() + '\n\n';
      return text;
    }

    var text = walk(article);
    if (!text && article && article.nodeType !== 1) text = article.innerText || article.textContent || '';
    return text
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // Editors may discard container styles during paste. Preserve typography and color on each text run.
  function inlineTextTypography(element, inheritedSize, inheritedFamily, inheritedWeight, inheritedColor) {
    var isBlock = /^(?:ARTICLE|SECTION|DIV|P|LI|H[1-6]|TH|TD|PRE)$/.test(element.tagName);
    var isCaption = element.tagName === 'SPAN' && element.style.fontSize === '12px' && element.style.textAlign === 'center';
    var size = (isBlock || isCaption) && element.style.fontSize ? element.style.fontSize : inheritedSize;
    var family = element.style.fontFamily;
    var weight = element.style.fontWeight;
    var color = element.style.color;
    if (!family || /^(inherit|unset)$/.test(family)) family = inheritedFamily;
    if (!weight || /^(inherit|unset)$/.test(weight)) weight = inheritedWeight;
    if (!color || /^(inherit|unset)$/.test(color)) color = inheritedColor;
    applyStyles(element, { fontSize: size, fontFamily: family, fontWeight: weight, color: color });
    Array.from(element.childNodes).forEach(function (node) {
      if (node.nodeType === 3 && node.nodeValue.trim()) {
        var run = document.createElement('span');
        applyStyles(run, { fontSize: size, fontFamily: family, fontWeight: weight, color: color });
        node.parentNode.insertBefore(run, node);
        run.appendChild(node);
      } else if (node.nodeType === 1 && !/^(?:IMG|SVG|VIDEO|IFRAME|BR|HR)$/.test(node.tagName)) {
        inlineTextTypography(node, size, family, weight, color);
      }
    });
  }

  function headingName(heading) {
    return heading.textContent.trim().replace(/^[一二三四五六七八九十百零〇0-9]+[\s、.．:：)）-]*\s*/, '');
  }

  // Keep bibliographic details in the source; simplify the platform exports.
  function simplifyWechatBookInfo(article) {
    Array.from(article.querySelectorAll('h2')).forEach(function (heading) {
      if (headingName(heading) !== '书籍信息') return;
      var prefix = heading.textContent.trim().slice(0, -'书籍信息'.length);
      var node = heading.nextElementSibling;
      var hasIntroduction = false;
      while (node && !/^H[12]$/.test(node.tagName)) {
        var next = node.nextElementSibling;
        if (node.tagName === 'H3') {
          var name = headingName(node);
          if (name === '书籍简介') {
            hasIntroduction = true;
            node.remove();
          } else if (name === '书籍信息' || name === '阅读记录') {
            node.remove();
            while (next && !/^H[123]$/.test(next.tagName)) {
              var following = next.nextElementSibling;
              next.remove();
              next = following;
            }
          }
        }
        node = next;
      }
      if (hasIntroduction) heading.textContent = prefix + '书籍简介';
    });
  }

  function removeWechatReviewSources(article) {
    var inReview = false;
    Array.from(article.children).forEach(function (node) {
      if (/^H[12]$/.test(node.tagName)) {
        inReview = headingName(node) === '读后感';
        return;
      }
      if (!inReview || node.tagName !== 'P') return;
      // Only omit a standalone provenance link, never prose containing a link.
      var link = node.querySelector(':scope > a:only-child');
      if (link && /^原有(?:文字)?出处$/.test(link.textContent.trim()) &&
          node.textContent.trim() === link.textContent.trim() && !link.querySelector('img')) {
        node.remove();
      }
    });
  }

  function buildWechatPayload(source) {
    // WeChat needs the blog's grid spacing inline, without the site stylesheet.
    var gridSize = window.getComputedStyle(source).backgroundSize.split(',')[0].trim();
    if (!/^\d+px \d+px$/.test(gridSize)) gridSize = '20px 20px';
    var article = styleArticle(source);
    var title = article.querySelector('h1');
    if (title) title.remove();
    var first = article.firstElementChild;
    if (first && first.tagName === 'P' && /^(?:date\s*:|总字数[：:])/i.test(first.textContent.trim())) {
      // The page uses flex gaps; preserve separators when pasted without its CSS.
      first.textContent = first.textContent.trim().replace(/\s*(总字数[：:]|预计阅读[：:])/g, '　$1').trim();
      first.style.textAlign = 'left';
    }
    simplifyWechatBookInfo(article);
    removeWechatReviewSources(article);
    inlineTextTypography(article, '16px', READING_FONT, '400', article.style.color);
    return {
      html: '<section style="background-color:#ffffff;background-image:linear-gradient(rgba(112,75,145,.075) 1px,transparent 1px),linear-gradient(90deg,rgba(112,75,145,.075) 1px,transparent 1px);background-size:' + gridSize + ';background-position:0 0;background-repeat:repeat;max-width:677px;margin:0 auto;padding:0;">' + article.outerHTML + '</section>',
      text: articlePlainText(article)
    };
  }

  function compactZhihuArticle(article) {
    article.querySelectorAll('hr').forEach(function (rule) { rule.remove(); });
    article.querySelectorAll('p').forEach(function (paragraph) {
      if (paragraph.textContent.replace(/\u200b/g, '').trim()) return;
      if (!paragraph.querySelector('img, svg, video, audio, iframe, object, embed, canvas, math, table, input, textarea')) {
        paragraph.remove();
        return;
      }
      // An image inside a paragraph becomes an image block plus an empty
      // paragraph in Zhihu. Preserve mixed text/media and linked images.
      if (Array.from(paragraph.childNodes).every(function (node) {
        return node.nodeType === 3 ? !node.nodeValue.trim() : node.nodeType === 1 && node.tagName === 'IMG';
      })) unwrap(paragraph);
    });
    // Only remove indentation between root blocks, never spaces between
    // inline words or explicit line breaks inside prose and poems.
    Array.from(article.childNodes).forEach(function (node) {
      if (node.nodeType === 3 && !node.nodeValue.trim()) node.remove();
    });
    article.querySelectorAll('blockquote').forEach(function (quote) {
      var next = quote.nextSibling;
      while (next) {
        if (next.nodeType === 8 || next.nodeType === 3 && !next.nodeValue.trim()) {
          var whitespace = next;
          next = next.nextSibling;
          whitespace.remove();
          continue;
        }
        if (next.nodeType !== 1 || next.tagName !== 'BLOCKQUOTE') break;
        // Keep each excerpt's paragraph boundary. A chapter heading (or
        // intervening prose) ends the group; no invisible spacer is needed.
        var last = quote.lastElementChild;
        var first = next.firstElementChild;
        if (!last || !first || !/^(P|DIV|UL|OL|PRE|BLOCKQUOTE)$/.test(last.tagName) ||
            !/^(P|DIV|UL|OL|PRE|BLOCKQUOTE)$/.test(first.tagName)) {
          quote.appendChild(document.createElement('br'));
        }
        while (next.firstChild) quote.appendChild(next.firstChild);
        var merged = next;
        next = next.nextSibling;
        merged.remove();
      }
    });
  }

  function zhihuHeadingTex(text) {
    // Zhihu's MathJax text mode treats # % & _ ~ ^ literally; standard TeX
    // escapes would display unwanted backslashes. Only braces and $ need
    // escaping here. A literal backslash is emitted outside the text group.
    var parts = String(text).replace(/\s+/g, ' ').split('\\').map(function (part) {
      return '\\textbf{' + part.replace(/[{}$]/g, function (character) { return '\\' + character; }) + '}';
    });
    return '\\color{#8B22E8}{' + parts.join('\\unicode{x005C}') + '}';
  }

  function buildZhihuPayload(source) {
    var article = zhihuArticle(source);
    article.querySelectorAll('h1').forEach(function (heading) {
      heading.textContent = heading.textContent.split(/[|｜]/, 1)[0].trim();
      heading.removeAttribute('title');
    });
    // The rendered date row keeps its date: prefix after the site adds word
    // statistics. Only omit this opening metadata paragraph, not body dates.
    var first = article.firstElementChild;
    if (first && first.tagName === 'H1') first = first.nextElementSibling;
    if (first && first.tagName === 'P' && /^\s*date\s*:/i.test(first.textContent)) first.remove();
    simplifyWechatBookInfo(article);
    var excerpts = Array.from(article.querySelectorAll('blockquote')).map(articlePlainText);
    compactZhihuArticle(article);
    var quotes = Array.from(article.querySelectorAll('blockquote')).map(articlePlainText);
    // Keep native text headings so Zhihu can generate a readable directory.
    var text = articlePlainText(article);
    var headings = Array.from(article.querySelectorAll('h2, h3, h4, h5, h6')).map(function (heading) {
      return { level: Number(heading.tagName.slice(1)), text: heading.textContent.trim() };
    });
    return {
      html: article.outerHTML,
      text: text,
      headings: headings,
      autoCatalog: true,
      imageAlts: Array.from(article.querySelectorAll('img')).map(function (image) { return image.getAttribute('alt') || ''; }),
      quoteCount: quotes.length,
      quotes: quotes,
      excerptCount: excerpts.length,
      excerpts: excerpts
    };
  }

  function copyFallback(html, text) {
    var holder = document.createElement('div');
    holder.setAttribute('contenteditable', 'true');
    holder.style.cssText = 'position:fixed;left:-99999px;top:0;opacity:0;pointer-events:none;';
    holder.innerHTML = html;
    document.body.appendChild(holder);
    var onCopy = function (event) {
      if (!event.clipboardData) return;
      event.clipboardData.setData('text/html', html);
      event.clipboardData.setData('text/plain', text);
      event.preventDefault();
    };
    holder.addEventListener('copy', onCopy, { once: true });
    var activeElement = document.activeElement;
    var selection = window.getSelection ? window.getSelection() : null;
    var previousRanges = [];
    var copied = false;

    try {
      if (selection && typeof selection.getRangeAt === 'function') {
        for (var index = 0; index < selection.rangeCount; index += 1) {
          var previousRange = selection.getRangeAt(index);
          previousRanges.push(typeof previousRange.cloneRange === 'function' ? previousRange.cloneRange() : previousRange);
        }
      }
      holder.focus();
      var range = document.createRange();
      range.selectNodeContents(holder);
      if (selection) {
        selection.removeAllRanges();
        selection.addRange(range);
      }
      copied = typeof document.execCommand === 'function' && document.execCommand('copy');
    } finally {
      try {
        if (selection) {
          selection.removeAllRanges();
          previousRanges.forEach(function (previousRange) { selection.addRange(previousRange); });
        }
      } catch (error) {
        // A stale range should not prevent cleanup after the fallback copy attempt.
      }
      if (holder.parentNode) holder.parentNode.removeChild(holder);
      else if (typeof holder.remove === 'function') holder.remove();
      if (activeElement && typeof activeElement.focus === 'function') activeElement.focus();
    }
    if (!copied) throw new Error('浏览器未允许复制');
  }

  function writeClipboard(html, text) {
    function fallbackPromise() {
      try {
        copyFallback(html, text);
        return Promise.resolve();
      } catch (error) {
        return Promise.reject(error);
      }
    }

    if (window.navigator.clipboard && window.ClipboardItem) {
      try {
        return Promise.resolve(window.navigator.clipboard.write([new window.ClipboardItem({
          'text/html': new window.Blob([html], { type: 'text/html' }),
          'text/plain': new window.Blob([text], { type: 'text/plain' })
        })])).catch(fallbackPromise);
      } catch (error) {
        return fallbackPromise();
      }
    }
    return fallbackPromise();
  }

  function showToast(message, state) {
    if (!toast) return;
    toast.textContent = message;
    toast.dataset.state = state || '';
    toast.hidden = false;
    window.clearTimeout(toast.docReadTimer);
    toast.docReadTimer = window.setTimeout(function () { toast.hidden = true; }, 3600);
  }

  function updateVisibility() {
    var isReadingNote = /^#\/docs\/(?:read|read-history|booklists|wechat)\//.test(window.location.hash);
    if (tools) tools.hidden = !isReadingNote;
    else {
      [wechatButton, zhihuButton].forEach(function (copyButton) {
        if (copyButton) copyButton.hidden = !isReadingNote;
      });
    }
    if (!isReadingNote && toast) toast.hidden = true;
  }

  function hideUntilRendered() {
    if (tools) tools.hidden = true;
    else {
      [wechatButton, zhihuButton].forEach(function (copyButton) {
        if (copyButton) copyButton.hidden = true;
      });
    }
    if (toast) toast.hidden = true;
  }

  function setButtonState(copyButton, state) {
    copyButton.disabled = Boolean(state);
    if (state) copyButton.dataset.copyState = state;
    else delete copyButton.dataset.copyState;
    if (state === 'loading') copyButton.setAttribute('aria-busy', 'true');
    else copyButton.removeAttribute('aria-busy');
  }

  function bindCopyButton(copyButton, buildPayload, successMessage) {
    if (!copyButton) return;
    copyButton.addEventListener('click', function () {
      var source = document.querySelector('.markdown-section');
      if (!source) {
        showToast('暂时无法读取当前文章，请刷新页面后重试。', 'error');
        return;
      }

      setButtonState(copyButton, 'loading');
      try {
        var payload = buildPayload(source);
        writeClipboard(payload.html, payload.text).then(function () {
          setButtonState(copyButton, 'success');
          showToast(successMessage, 'success');
        }).catch(function () {
          setButtonState(copyButton, 'error');
          showToast('浏览器没有授予剪切板权限，请允许访问后重试。', 'error');
        }).finally(function () {
          window.setTimeout(function () { setButtonState(copyButton, ''); }, 1800);
        });
      } catch (error) {
        setButtonState(copyButton, 'error');
        showToast('整理文章失败，请刷新页面后重试。', 'error');
        window.setTimeout(function () { setButtonState(copyButton, ''); }, 1800);
      }
    });
  }

  window.DocReadArticleCopy = {
    articlePlainText: articlePlainText,
    buildWechatPayload: buildWechatPayload,
    buildZhihuPayload: buildZhihuPayload,
    zhihuHeadingTex: zhihuHeadingTex,
    prepareArticle: prepareArticle,
    publicAssetUrl: publicAssetUrl,
    publicUrl: publicUrl,
    writeClipboard: writeClipboard
  };

  bindCopyButton(
    wechatButton,
    buildWechatPayload,
    '已复制公众号富文本，打开公众号编辑器直接粘贴即可。'
  );
  function zhihuRequest(id, payload) {
    var local = location.protocol === 'file:';
    var route = '/__doc_read/zhihu/' + (local ? 'file/' : '') + 'jobs' + (id ? '/' + encodeURIComponent(id) : '');
    var url = new URL(route, window.DOC_READ_XHS_API_URL || 'http://127.0.0.1:3002');
    if (!local) {
      var controller = new AbortController();
      var requestTimer = setTimeout(function () { controller.abort(); }, 15000);
      return fetch(url.href, Object.assign({ signal: controller.signal }, id ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }))
        .then(function (r) { return r.json(); }).finally(function () { clearTimeout(requestTimer); });
    }
    return new Promise(function (resolve, reject) {
      var callbacks = window.DocReadXhsJsonp = window.DocReadXhsJsonp || {};
      var key = 'zhihu' + Date.now().toString(36) + Math.random().toString(36).slice(2);
      var script = document.createElement('script');
      function cleanup() { clearTimeout(timer); delete callbacks[key]; script.remove(); }
      var timer = setTimeout(function () { cleanup(); reject(new Error('连接超时，请运行 npm run xhs:install 更新本地助手')); }, 15000);
      callbacks[key] = function (body) { cleanup(); resolve(body); };
      url.searchParams.set('callback', key);
      Object.keys(payload || {}).forEach(function (k) { url.searchParams.set(k, payload[k]); });
      script.onerror = function () { cleanup(); reject(new Error('无法连接本地助手，请运行 npm run xhs:install')); };
      script.src = url.href; document.head.appendChild(script);
    });
  }
  if (zhihuButton) {
    zhihuButton.setAttribute('aria-label', '送到知乎草稿');
    zhihuButton.dataset.tooltip = '送到知乎草稿（Shift 点击仅复制）';
    zhihuButton.addEventListener('click', async function (event) {
      if (zhihuButton.disabled) return;
      if (!document.querySelector('.markdown-section h1')) { showToast('无法读取当前文章，请等待页面加载完成', 'error'); return; }
      if (event && event.shiftKey) {
        var copied = buildZhihuPayload(document.querySelector('.markdown-section'));
        await writeClipboard(copied.html, copied.text);
        showToast('已复制知乎富文本', 'success'); return;
      }
      var route;
      try { route = decodeURIComponent(location.hash.split('?')[0].replace(/^#\//, '')).replace(/\.md$/, '') + '.md'; } catch (_) { return; }
      if (!/^(docs\/read|docs\/read-history|docs\/booklists)\/.+\.md$/.test(route)) return;
      zhihuButton.disabled = true;
      zhihuButton.setAttribute('aria-busy', 'true');
      function status(message) { toast.textContent = message; toast.hidden = false; clearTimeout(toast.docReadTimer); }
      try {
        status('正在连接本地助手…');
        var entry = new URL(location.href); entry.hash = ''; entry.search = '';
        var job = await zhihuRequest('', { path: route, siteOrigin: location.protocol === 'file:' ? entry.href : location.origin });
        var deadline = Date.now() + 10 * 60 * 1000;
        while (!job.error && job.status !== 'completed' && job.status !== 'failed') {
          status((job.progress || 0) + '% · ' + job.stage);
          if (Date.now() > deadline) throw new Error('等待超时，请检查 Chrome；已有草稿不会自动删除');
          await new Promise(function (resolve) { setTimeout(resolve, 1200); });
          job = await zhihuRequest(job.id);
        }
        if (job.error || job.status === 'failed') throw new Error(job.error || job.stage);
        status('知乎内容已就绪，未发布。' + (job.warning || '请确认知乎自动保存状态。'));
        if (job.draftUrl && /^https:\/\/zhuanlan\.zhihu\.com\/p\/\d+\/edit$/.test(job.draftUrl)) {
          var link = document.createElement('a'); link.href = job.draftUrl; link.textContent = '打开草稿'; link.target = '_blank'; link.rel = 'noopener'; toast.appendChild(link);
        }
      } catch (error) { status(error.message + '（Shift 点击知乎按钮仍可仅复制）'); }
      finally { zhihuButton.disabled = false; zhihuButton.removeAttribute('aria-busy'); }
    });
  }

  document.addEventListener('doc-read:rendered', updateVisibility);
  window.addEventListener('hashchange', hideUntilRendered);
  document.addEventListener('DOMContentLoaded', updateVisibility);
  updateVisibility();
}());
