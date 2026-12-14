(function () {
  'use strict';

  var yearsPromise = null;

  function loadYears() {
    if (yearsPromise) return yearsPromise;
    yearsPromise = window.DocReadResources.json('assets/data/reading-years.json')
      .catch(function (error) {
        yearsPromise = null;
        throw error;
      });
    return yearsPromise;
  }

  function links(years, descending) {
    var values = years.slice();
    if (descending) values.reverse();
    return values.map(function (year) {
      return '<a href="#/docs/years/' + year + '">' + year + '</a>';
    }).join('<span aria-hidden="true"> · </span>');
  }

  function archiveMenu(years, route) {
    function entry(label, target) {
      var active = target === route ? ' class="active" aria-current="page"' : '';
      return '<li><a href="' + target + '"' + active + '>' + label + '</a></li>';
    }
    return entry('待发布', '#/docs/pending-archive') + years.slice().reverse().map(function (year) {
      return entry(year, '#/docs/years/' + year);
    }).join('');
  }

  function positionSubmenu(item) {
    var menu = item.querySelector(':scope > ul');
    if (!menu || !menu.classList.contains('category-nav-menu')) return;
    if (window.matchMedia('(max-width: 768px)').matches) {
      item.classList.remove('opens-left');
      return;
    }
    var bounds = item.getBoundingClientRect();
    var width = menu.getBoundingClientRect().width;
    item.classList.toggle('opens-left', bounds.right + width > window.innerWidth - 12 && bounds.left - width >= 12);
  }

  function setExpanded(item, expanded) {
    if (!item) return;
    if (expanded) {
      Array.from(item.parentElement.children).forEach(function (sibling) {
        if (sibling !== item && sibling.classList.contains('dropdown-nav-item') && sibling.classList.contains('is-open')) {
          setExpanded(sibling, false);
        }
      });
      positionSubmenu(item);
    } else {
      item.querySelectorAll('.dropdown-nav-item.is-open').forEach(function (child) { setExpanded(child, false); });
    }
    item.classList.toggle('is-open', expanded);
    if (!expanded) {
      delete item.dataset.dropdownTouchOpen;
    }
    var trigger = item.querySelector(':scope > a');
    if (trigger) trigger.setAttribute('aria-expanded', String(expanded));
  }

  function enhanceDropdown(link, menuClass, menuLabel) {
    var item = link.closest('li');
    if (!item) return;
    var menu = item.querySelector(':scope > ul');
    if (!menu) {
      menu = document.createElement('ul');
      item.appendChild(menu);
    }
    var menuIndex = Array.prototype.indexOf.call(document.querySelectorAll('.app-nav a'), link) + 1;
    item.classList.add('dropdown-nav-item');
    link.setAttribute('aria-haspopup', 'true');
    link.setAttribute('aria-expanded', String(item.classList.contains('is-open')));
    menu.classList.add('dropdown-nav-menu', menuClass);
    menu.id = menu.id || menuClass + '-' + menuIndex;
    menu.setAttribute('aria-label', menuLabel);
    link.setAttribute('aria-controls', menu.id);
    if (item.dataset.dropdownMenuBound === 'true') return menu;
    item.dataset.dropdownMenuBound = 'true';
    item.addEventListener('pointerenter', function () {
      if (window.matchMedia('(hover: hover)').matches) setExpanded(item, true);
    });
    item.addEventListener('pointerleave', function () {
      if (!item.contains(document.activeElement)) setExpanded(item, false);
    });
    item.addEventListener('focusin', function () { setExpanded(item, true); });
    item.addEventListener('focusout', function (event) {
      if (!item.contains(event.relatedTarget)) setExpanded(item, false);
    });
    item.addEventListener('click', function (event) {
      if (!event.defaultPrevented && event.target.closest('.dropdown-nav-menu a')) setExpanded(item, false);
    });
    link.addEventListener('click', function (event) {
      // Docsify converts a bare Markdown "#" into the current route plus "?id".
      var toggleOnly = /(?:#|\?id)$/.test(link.getAttribute('href')) || menuClass === 'documentary-nav-menu';
      if (!toggleOnly && !window.matchMedia('(hover: none), (max-width: 768px)').matches) return;
      event.preventDefault();
      event.stopPropagation();
      var expanded = item.dataset.dropdownTouchOpen !== 'true';
      item.dataset.dropdownTouchOpen = expanded ? 'true' : 'false';
      setExpanded(item, expanded);
    });
    link.addEventListener('keydown', function (event) {
      if (event.key !== 'ArrowDown' && !(event.key === 'ArrowRight' && menu.classList.contains('category-nav-menu'))) return;
      event.preventDefault();
      event.stopPropagation();
      setExpanded(item, true);
      var firstLink = menu.querySelector('a');
      if (firstLink) firstLink.focus();
    });
    return menu;
  }

  function enhanceArchiveMenu(link, years, latest, route) {
    var menu = enhanceDropdown(link, 'archive-year-menu', '选择年度归档');
    if (!menu) return;
    var menuSignature = years.join(',') + '|' + route;
    link.classList.toggle('active', route === '#/docs/pending-archive' || /^#\/docs\/years\/\d{4}$/.test(route));
    link.setAttribute('href', '#/docs/years/' + latest);
    if (menu.dataset.archiveMenuSignature !== menuSignature) {
      menu.innerHTML = archiveMenu(years, route);
      menu.dataset.archiveMenuSignature = menuSignature;
    }
  }

  function enhancePageMenu(link, menuClass, label) {
    var menu = enhanceDropdown(link, menuClass, label);
    if (!menu) return;
    var route = window.location.hash.split('?')[0].replace(/\.md$/, '');
    try { route = decodeURIComponent(route); } catch (error) { /* Keep malformed routes inactive. */ }
    var active = false;
    menu.querySelectorAll(':scope > li > a').forEach(function (entry) {
      if (entry.parentElement.querySelector(':scope > ul')) {
        enhancePageMenu(entry, 'category-nav-menu', '选择' + entry.textContent.trim());
        active = active || entry.classList.contains('active');
        return;
      }
      var target = entry.getAttribute('href').replace(/\.md$/, '');
      try { target = decodeURIComponent(target); } catch (error) { /* Keep the original target. */ }
      var current = target === route;
      entry.classList.toggle('active', current);
      if (current) entry.setAttribute('aria-current', 'page');
      else entry.removeAttribute('aria-current');
      active = active || current;
    });
    link.classList.toggle('active', active);
  }

  function enhanceLibraryMenu(link) {
    var menu = enhanceDropdown(link, 'grouped-nav-menu', '选择书目分类');
    if (!menu) return;
    Array.from(menu.children).forEach(function (item) {
      var trigger = item.querySelector(':scope > a');
      if (trigger && item.querySelector(':scope > ul')) {
        enhanceDropdown(trigger, 'category-nav-menu', trigger.textContent.trim() + '子分类');
      }
    });
    var route = window.location.hash;
    try { route = decodeURIComponent(route); } catch (error) { /* Keep malformed routes inactive. */ }
    route = route.replace(/\.md(?=\?|$)/, '');
    link.classList.toggle('active', /^#\/docs\/(?:library|catalog)(?:\?|$)/.test(route));
    menu.querySelectorAll('a').forEach(function (entry) {
      var target = entry.getAttribute('href').replace(/\.md(?=\?|$)/, '');
      try { target = decodeURIComponent(target); } catch (error) { /* Keep the original target. */ }
      var current = target === route;
      entry.classList.toggle('active', current);
      if (current) entry.setAttribute('aria-current', 'page');
      else entry.removeAttribute('aria-current');
    });
  }

  function mount() {
    document.querySelectorAll('.app-nav').forEach(function (nav) {
      if (nav.dataset.dropdownObserverBound === 'true') return;
      nav.dataset.dropdownObserverBound = 'true';
      // Docsify can replace the navbar after its page-rendered hook has run.
      new MutationObserver(mount).observe(nav, { childList: true });
    });
    document.querySelectorAll('.app-nav a').forEach(function (link) {
      if (link.textContent.trim() === '若华') enhancePageMenu(link, 'ruohua-nav-menu', '选择若华内容');
      if (link.textContent.trim() === '纪录片') enhancePageMenu(link, 'documentary-nav-menu', '选择纪录片');
      if (link.textContent.trim() === '其他') enhancePageMenu(link, 'grouped-nav-menu', '选择其他内容');
      if (link.textContent.trim() === '全部书目') enhanceLibraryMenu(link);
    });
    loadYears().then(function (years) {
      if (!years.length) return;
      var route = window.location.hash.split('?')[0].replace(/\.md$/, '');
      var first = years[0];
      var latest = years[years.length - 1];
      document.querySelectorAll('[data-archive-start]').forEach(function (element) { element.textContent = first; });
      document.querySelectorAll('[data-archive-range]').forEach(function (element) { element.textContent = first + '—' + latest; });

      ['home-year-list', 'library-year-list'].forEach(function (id) {
        var root = document.getElementById(id);
        if (root) root.innerHTML = links(years, true);
      });

      document.querySelectorAll('.app-nav a').forEach(function (link) {
        if (link.textContent.trim() === '年度归档') enhanceArchiveMenu(link, years, latest, route);
      });

      document.querySelectorAll('.sidebar-nav strong').forEach(function (heading) {
        if (heading.textContent.trim() !== '年度归档') return;
        var paragraph = heading.closest('p');
        var list = paragraph && paragraph.nextElementSibling;
        if (!list || list.tagName !== 'UL') {
          var section = heading.closest('li');
          list = section && section.querySelector(':scope > ul');
        }
        if (!list) return;
        list.innerHTML = archiveMenu(years, route);
      });
    }).catch(function () {
      document.querySelectorAll('.dynamic-year-list').forEach(function (element) {
        element.textContent = '年度归档暂时无法读取，请稍后重试。';
      });
    });
  }

  document.addEventListener('doc-read:rendered', mount);
  document.addEventListener('DOMContentLoaded', mount);
  document.addEventListener('click', function (event) {
    document.querySelectorAll('.dropdown-nav-item.is-open').forEach(function (item) {
      if (!item.contains(event.target)) setExpanded(item, false);
    });
  });
  document.addEventListener('keydown', function (event) {
    var focused = document.activeElement;
    var item;
    if (event.key === 'ArrowLeft') {
      var submenu = focused && focused.closest('.category-nav-menu');
      if (!submenu) return;
      item = submenu.parentElement;
    } else if (event.key === 'Escape') {
      var openItems = Array.from(document.querySelectorAll('.dropdown-nav-item.is-open'));
      item = (focused && focused.closest('.dropdown-nav-item.is-open')) || openItems[openItems.length - 1];
    } else return;
    if (!item) return;
    event.preventDefault();
    var trigger = item.querySelector(':scope > a');
    if (trigger && item.contains(focused)) trigger.focus();
    setExpanded(item, false);
  });
  window.addEventListener('resize', function () {
    document.querySelectorAll('.dropdown-nav-item.is-open').forEach(function (item) {
      positionSubmenu(item);
    });
  });
  setTimeout(mount, 300);
}());
