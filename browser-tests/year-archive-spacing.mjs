import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Docsify generates <li><p><a> for loose Markdown and <li><a> for tight lists.
// Measure the gap between item boxes so wrapped titles can span any number of lines.
export function registerYearArchiveSpacing({ test, pageFor, origin }) {
  for (const width of [1280, 390, 320]) {
    test('annual book lists keep November spacing at ' + width + 'px', async t => {
      const page = await pageFor(t, { width, height: 900 });
      const years = JSON.parse(await readFile(new URL('../assets/data/reading-years.json', import.meta.url)));
      let referenceGap, wrapped = false;
      const archives = [2026, ...years.filter(y => y !== 2026)].map(year => ({ route: 'docs/years/' + year, title: String(year) }));
      archives.push({ route: 'docs/pending-archive', title: '待发布' });
      for (const { route, title } of archives) {
        await page.goto(origin() + '/#/' + route);
        await page.waitForFunction(({ route, title }) => document.body.dataset.page === route + '.md' &&
          document.querySelector('.markdown-section h1')?.textContent.includes(title) &&
          document.querySelector('.markdown-section li a'), { route, title });
        const measures = await page.locator('.markdown-section').evaluate(article => {
          const lists = [];
          let title = '';
          for (const node of article.children) {
            if (node.tagName === 'H2') title = node.textContent;
            if (!['OL', 'UL'].includes(node.tagName)) continue;
            // Select entries by their displayed contents, independently of the CSS under test.
            const items = [...node.children].filter(li =>
              li.tagName === 'LI' && li.querySelector('a')?.textContent.includes('《'));
            if (!items.length) continue;
            const lineHeight = parseFloat(getComputedStyle(items[0]).lineHeight);
            const boxes = items.map(li => li.getBoundingClientRect());
            lists.push({
              title,
              font: parseFloat(getComputedStyle(items[0]).fontSize),
              gaps: boxes.slice(1).map((box, i) => box.top - boxes[i].bottom),
              overflows: items.some(li => li.scrollWidth > li.clientWidth + 1),
              wraps: boxes.some(box => box.height > lineHeight * 1.5)
            });
          }
          return lists;
        });
        assert.ok(measures.length, 'book lists found for ' + title);
        if (route === 'docs/years/2026') {
          const november = measures.find(list => list.title.startsWith('2026-11'));
          assert.ok(november?.gaps.length, 'November reference exists');
          referenceGap = november.gaps[0];
          assert.ok(Math.abs(referenceGap - november.font * 0.6) < 0.1, 'original November paragraph gap');
          assert.ok(measures.every(list => !list.title.includes('往年阅读补记')), 'pending list has its own page');
        }
        for (const list of measures) {
          for (const gap of list.gaps) {
            assert.ok(Math.abs(gap - referenceGap) < 0.1, list.title + ' gap ' + gap + ' ≠ ' + referenceGap);
          }
          assert.equal(list.overflows, false, list.title + ' fits the viewport');
          wrapped ||= list.wraps;
        }
      }
      if (width <= 390) assert.ok(wrapped, 'narrow measurements included wrapped titles');

      // The annual dropdown and regular reading notes retain their own list metrics.
      const navSelector = width > 768 ? '.archive-year-menu li + li' :
        '.sidebar-nav li:has(> a[href="#/docs/years/2025"])';
      const navItem = page.locator(navSelector).first();
      await navItem.waitFor({ state: 'attached' });
      const navSpacing = await navItem.evaluate(li => getComputedStyle(li).marginBlockStart);
      const route = 'docs/read/胡适等《怎样读书好》';
      await page.goto(origin() + '/#/' + encodeURI(route));
      await page.waitForFunction(path => window.DOC_READ_PAGE_SOURCE?.path === path + '.md' &&
        document.body.classList.contains('reading-note-page'), route);
      await navItem.waitFor({ state: 'attached' });
      assert.equal(await navItem.evaluate(li => getComputedStyle(li).marginBlockStart), navSpacing);
      const metadata = page.locator('.markdown-section li').filter({ hasText: '出版社：' }).first();
      assert.equal(await metadata.evaluate(li => getComputedStyle(li).marginBlockStart), '0px');
    });
  }
}
