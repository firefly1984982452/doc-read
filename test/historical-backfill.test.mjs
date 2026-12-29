import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { attachPendingBackfills, buildBookMetadata, noteMetadata, parseYear } from '../scripts/lib/reading-data.mjs';
import { addAnnualReadingEvidence, buildFanshuReadIds, noteReadingEvidence } from '../scripts/lib/fanshu-read.mjs';

const section = '## 2026 年往年阅读补记（月份未记）';
const oldNote = 'docs/read/某作者《旧书》';
const oldLink = `- [《旧书》某作者【90万】](/${oldNote}.md)`;
const marked = noteMetadata('# 旧书\ndate: 2026-12-10\n\n<!-- reading-stats: historical-backfill -->\n\n- 阅读日期：2026 年', oldNote);
const monthBook = '## 2026-12\n- [《新书》作者乙【7万】](/docs/read/作者乙《新书》.md)';
const janBook = '## 2026-1【4万字】\n- [《一月》作者甲【4万】](/docs/read/作者甲《一月》.md)';
const baseline = parseYear(monthBook + '\n' + janBook, 2026);

test('an unknown month stays separate from monthly records and word totals regardless of section order', () => {
  for (const chunks of [[section+'\n'+oldLink, monthBook, janBook], [monthBook, section+'\n'+oldLink, janBook], [monthBook, janBook, section+'\n'+oldLink]]) {
    const { backfills, ...regular } = parseYear(chunks.join('\n'), 2026);
    assert.deepEqual(regular, baseline);
    assert.equal(backfills.length, 1);
    assert.deepEqual([backfills[0].month, backfills[0].wordWan], [null, null]);
    assert.equal(backfills[0].bookId, oldNote);
  }
});

test('printed backfill totals and 25 numbered book lengths stay out of all reading statistics', () => {
  const numbers = Array.from('①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳㉑㉒㉓㉔㉕');
  const books = numbers.map((number, i) => {
    // A number inside the actual title is part of the title, not list decoration.
    const title = i === 24 ? '书中㉕' : '书' + (i + 1);
    return { number, title, author: '[英]作者' + (i + 1), id: 'docs/read/作者《' + title + '》' };
  });
  const items = books.map(({number,title,author,id}) => `- [${number} 📖《${title}》${author}【14万】](/${id}.md)`);
  const notes = books.map(book => ({...marked, id:book.id, title:book.title}));
  for (const heading of [section, section+'【446万字】', section+' 【 446.5 万字 】']) {
    const text = [monthBook, heading, ...items, janBook].join('\n');
    const annual = parseYear(text, 2026);
    const {backfills, ...regular} = annual;
    assert.deepEqual(regular, baseline); // includes annual count, monthly counts and word equation
    assert.deepEqual(backfills.map(r => [r.bookId,r.title,r.author,r.month,r.wordWan]),
      books.map(b => [b.id,'《'+b.title+'》',b.author,null,null]));
    for (const book of buildBookMetadata(notes,[annual]).filter(b => b.readingStats)) {
      assert.deepEqual([book.backfillYears,book.readings,book.wordWan], [[2026],[],null]);
    }
    const evidence = new Map();
    addAnnualReadingEvidence(text,evidence);
    assert.deepEqual([...evidence.keys()], baseline.records.map(r => r.bookId));
  }
  assert.throws(() => parseYear(['## 2025 年往年阅读补记（月份未记）【446万字】',...items].join('\n'),2026),
    /补记年份与年页不符/);
});

test('publication checkboxes preserve archive metadata and literary awards', () => {
  const link = '[📖[茅][诺]《蛙》莫言【27万】](/docs/read/莫言《蛙》.md)';
  const read = prefix => {
    const annual = parseYear(monthBook, 2026);
    attachPendingBackfills([annual], section + '\n1. ' + prefix + link);
    return annual.backfills;
  };
  assert.equal(read('')[0].awardPrefix, '[茅][诺]');
  assert.deepEqual(read('[x] '), read(''));
});

test('reading-year groups and an undated group keep their original backfill year', () => {
  const annual = parseYear(monthBook, 2026);
  const legacy = parseYear(monthBook, 2026);
  const secondLink = '- [《另一本》乙【8万】](/docs/read/乙《另一本》.md)';
  const grouped = [
    '# 待发布', '<!-- backfill-year: 2026 -->',
    '## 2014 年', oldLink.replace('- [', '1. [📖'),
    '## 阅读年份待核', secondLink.replace('- [', '1. [📖')
  ].join('\n');
  attachPendingBackfills([annual], grouped);
  attachPendingBackfills([legacy], [section, oldLink, secondLink].join('\n'));
  assert.deepEqual(annual, legacy);
  assert.equal(annual.backfills.length, 2);
  const notes = [marked, noteMetadata('<!-- reading-stats: historical-backfill -->', 'docs/read/乙《另一本》')];
  for (const book of buildBookMetadata(notes, [annual]).filter(book => book.readingStats)) {
    assert.deepEqual([book.backfillYears, book.readings, book.wordWan], [[2026], [], null]);
  }
  const evidence = new Map();
  addAnnualReadingEvidence(grouped, evidence);
  assert.equal(evidence.size, 0);
});

test('keep note creation date and archive year without producing a monthly reading event', () => {
  const annual = parseYear([monthBook, section, oldLink].join('\n'), 2026);
  const book = buildBookMetadata([marked], [annual]).find(item => item.id === oldNote);
  assert.equal(book.date, '2026-12-10');
  assert.equal(book.readingStats, 'historical-backfill');
  assert.equal(book.author, '某作者');
  assert.deepEqual(book.backfillYears, [2026]);
  assert.deepEqual(book.readings, []);
  assert.equal(book.wordWan, null);
  const only = parseYear(section+'\n'+oldLink, 2026);
  assert.equal(only.entries, 0);
  assert.equal(only.wordWan, null);
  assert.equal(only.months.reduce((a,b) => a+b), 0);
});

test('detect a misplaced note, double counting or a list item under an unrelated heading', () => {
  assert.throws(() => buildBookMetadata([marked], [parseYear('## 2026-12\n'+oldLink, 2026)]), /不能列入普通月份/);
  assert.throws(() => buildBookMetadata([marked], [parseYear([section, oldLink, oldLink].join('\n'), 2026)]), /重复收录/);
  assert.throws(() => parseYear([monthBook, '## 其他说明', oldLink].join('\n'), 2026), /未归入有效月份/);
  assert.throws(() => buildBookMetadata([], [parseYear(section+'\n'+oldLink, 2026)]), /补记标记/);
  const reread = parseYear('## 2027-2\n'+oldLink, 2027);
  const archived = parseYear(section+'\n'+oldLink, 2026);
  for (const years of [[archived,reread],[reread,archived]]) {
    const [book] = buildBookMetadata([marked], years);
    assert.deepEqual(book.readings, [{year:2027,month:2,wordWan:90}]);
  }
});

test('an archive link alone cannot turn partial or unknown progress into a finished Fanshu book', () => {
  const evidence = new Map();
  addAnnualReadingEvidence([section, oldLink, monthBook].join('\n'), evidence);
  assert.equal(evidence.has(oldNote), false);
  assert.equal(evidence.get('docs/read/作者乙《新书》'), true);
  const book = [{bookId:123,title:'旧书'}];
  for (const status of ['读过，是否读完未记', '在读', '听过解读']) {
    assert.deepEqual(buildFanshuReadIds(book, new Map([[oldNote, noteReadingEvidence('- 阅读状态：'+status)]]), evidence), []);
  }
  assert.deepEqual(buildFanshuReadIds(book, new Map([[oldNote,noteReadingEvidence('- 阅读状态：已读完')]]), evidence), ['123']);
});

test('dashboard counts retrospective notes separately and excludes them from recent readings, details and heatmap', async () => {
  const js = await fs.readFile(new URL('../assets/js/reading-dashboard.js', import.meta.url),'utf8');
  const elements = new Map();
  const root = {querySelector(selector) {
    if (!elements.has(selector)) elements.set(selector,{style:{setProperty(){}},textContent:'',innerHTML:''});
    return elements.get(selector);
  },querySelectorAll(){return [];}};
  const window = {addEventListener(){}};
  vm.runInNewContext(js.replace(/\}\(\)\);\s*$/, 'window.testApi={latestRecords,update,select:function(year){state.year=year;}};}());'),
    {window,document:{addEventListener(){}},setTimeout(){},performance:{now(){return 0;}},requestAnimationFrame(fn){fn(500);}});
  const data = {years:[parseYear([monthBook,section,oldLink].join('\n'),2026)]};
  window.testApi.select('all');
  window.testApi.update(root,data);
  assert.equal(root.querySelector('[data-metric="entries"]').textContent,'1');
  assert.equal(root.querySelector('[data-metric="words"]').textContent,'7');
  assert.equal(root.querySelector('[data-metric="active"]').textContent,'1');
  assert.match(root.querySelector('[data-entry-caption]').textContent,/另有 1 本往年阅读补记/);
  assert.deepEqual(Array.from(window.testApi.latestRecords(data,4), r=>r.title), ['《新书》']);
  assert.doesNotMatch(root.querySelector('.reading-preference-legend').innerHTML,/旧书/);
  assert.match(root.querySelector('.reading-heatmap').innerHTML,/12 月：1 次记录/);
});

test('a generated site indexes the article and produces consistent archive-only metadata', async t => {
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const {fileURLToPath} = await import('node:url');
  const {execFile} = await import('node:child_process');
  const {promisify} = await import('node:util');
  const source = fileURLToPath(new URL('../',import.meta.url));
  const tmp = await fs.mkdtemp(join(tmpdir(),'doc-read-backfill-'));
  t.after(() => fs.rm(tmp,{recursive:true,force:true}));
  for (const part of ['scripts','assets/js','assets/css']) {
    await fs.cp(join(source,part),join(tmp,part),{recursive:true});
  }
  for (const part of ['assets/data','docs/years','docs/read']) await fs.mkdir(join(tmp,part),{recursive:true});
  await fs.symlink(join(source,'node_modules'),join(tmp,'node_modules'),'dir');
  await fs.copyFile(join(source,'assets/data/legacy-routes.js'),join(tmp,'assets/data/legacy-routes.js'));
  await fs.writeFile(join(tmp,'index.html'),'<html lang="zh-CN"></html>');
  await fs.writeFile(join(tmp,'docs/library.md'),'# 书库');
  await fs.writeFile(join(tmp,'docs/catalog.md'),'# 目录');
  await fs.writeFile(join(tmp,oldNote+'.md'),'# 某作者《旧书》\n\ndate: 2026-12-10\n\n<!-- reading-stats: historical-backfill -->\n\n- 阅读日期：2026 年\n\n独特检索词');
  await fs.writeFile(join(tmp,'docs/read/作者乙《新书》.md'),'# 作者乙《新书》\n\ndate: 2026-12-02\n');
  await fs.writeFile(join(tmp,'docs/years/2026.md'),monthBook);
  await fs.writeFile(join(tmp,'docs/pending-archive.md'),['# 待发布',section,oldLink].join('\n'));
  await promisify(execFile)(process.execPath,['scripts/generate-site.mjs'],{cwd:tmp});
  await assert.rejects(fs.lstat(join(tmp,'fanshu')), {code:'ENOENT'});
  const read = name => fs.readFile(join(tmp,name),'utf8');
  assert.match(await read('docs/catalog.md'),/某作者《旧书》/);
  const idx = JSON.parse(await read('assets/data/search-index.json'));
  assert.ok(idx.items.some(b=>b.path==='/'+oldNote));
  assert.ok(idx.items.some(b=>b.path==='/docs/pending-archive' && b.title==='待发布'));
  const chunks = await Promise.all(Array.from({length:idx.chunkCount},(_,i)=>read('assets/data/search-chunks/'+i+'.json')));
  assert.ok(chunks.flatMap(s=>JSON.parse(s)).some(b=>b.path==='/'+oldNote && b.text.includes('独特检索词')));
  const {years,books} = JSON.parse(await read('assets/data/reading-data.json'));
  assert.deepEqual(books,JSON.parse(await read('assets/data/book-metadata.json')));
  assert.deepEqual(years[0].months,[0,0,0,0,0,0,0,0,0,0,0,1]);
  assert.deepEqual([years[0].entries,years[0].wordWan,years[0].backfills.length],[1,7,1]);
  assert.deepEqual(books.find(b=>b.id===oldNote).readings,[]);
  assert.match(await read('sitemap.xml'),new RegExp(encodeURI(oldNote)));
});

test('an archive with verified dates is kept out of the yearly totals', () => {
  const annual = parseYear(['## 2026 年往年阅读补记【1852万字】', oldLink].join('\n'), 2026);
  assert.equal(annual.backfills.length, 1);
  assert.equal(annual.records.length, 0);
  assert.equal(annual.backfills[0].month, null);
});
