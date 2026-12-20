import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachPendingBackfills, buildBookMetadata, noteMetadata, parseLibraryPreferences, parseYear } from './lib/reading-data.mjs';
import { typoRules } from './lib/typo-rules.mjs';
import { optionalSectionIssues } from './lib/optional-sections.mjs';
import { bookInfoIssues } from './lib/book-info.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ignoredDirectories = new Set(['.git', 'node_modules', 'reports']);
const ignoredFiles = new Set(['docs/demo.md']);
const excludedPublicNames = new Set(['demo.md', 'pdd.md', '《1》.md']);

async function walk(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(fullPath));
    if (entry.isFile()) files.push(fullPath);
  }
  return files;
}

const allFiles = await walk(root);
const textFiles = allFiles.filter((file) => /\.(md|html)$/.test(file));
const errors = [];
const warnings = [];

for (const file of textFiles) {
  const relative = path.relative(root, file).split(path.sep).join('/');
  if (ignoredFiles.has(relative)) continue;
  const contents = await fs.readFile(file, 'utf8');
  const lines = contents.split('\n');
  lines.forEach((line, index) => {
    for (const match of line.matchAll(/\]\((\/[^)#?]+)(?:[?#][^)]*)?\)/g)) {
      const linked = decodeURI(match[1]).replace(/^\//, '');
      const target = path.join(root, linked);
      const candidates = [target, `${target}.md`, path.join(target, 'README.md')];
      const exists = candidates.some((candidate) => allFiles.includes(candidate));
      if (!exists) errors.push(`${relative}:${index + 1} missing ${match[1]}`);
    }
  });
}

const readingFiles = textFiles.filter((file) => {
  const relative = path.relative(root, file).split(path.sep).join('/');
  return /^docs\/(?:read|read-history)\/.+\.md$/.test(relative) && !excludedPublicNames.has(path.basename(relative));
});

for (const file of readingFiles) {
  const relative = path.relative(root, file).split(path.sep).join('/');
  const contents = await fs.readFile(file, 'utf8');
  for (const issue of optionalSectionIssues(contents)) errors.push(relative + ' ' + issue);
  for (const issue of bookInfoIssues(contents)) errors.push(relative + ' ' + issue);
  const h1Count = contents.split('\n').filter((line) => /^#\s+/.test(line)).length;
  for (const match of contents.matchAll(/^[ \t]*[-*+][ \t]+阅读状态[ \t]*[：:]([^\r\n]*)/gm)) {
    if (match[1].trim() !== '弃读') errors.push(`${relative} 仅明确弃读时保留“阅读状态：弃读”，其他情况请删除整行`);
  }
  if (/^[ \t]*[-*+][ \t]+字数[ \t]*[：:][^\r\n]*[（(]/m.test(contents)) {
    errors.push(`${relative} 字数栏只保留数值和单位，删除括号说明及来源链接`);
  }
  if (h1Count === 0) errors.push(`${relative} must contain a level-one heading`);
  if (h1Count > 1) warnings.push(`${relative} contains ${h1Count} level-one headings; keep the legacy structure unless intentionally reorganizing it`);
  if (!/^date:[ \t]*(?:\d{4}-\d{2}(?:-\d{2})?(?:[ \t]+\d{2}:\d{2}:\d{2})?|unknown)[ \t]*$/mi.test(contents)) warnings.push(`${relative} has no standard date metadata`);
  if (/<!--\s*(?:\d{4}-\d{2}-\d{2}\s+)?(?:版本与字数依据|书目与字数核对|字数核对|字数依据|已读字数依据|版本依据|日期依据|日期与状态依据|阅读时间依据|书摘来源|note-expansion:episode-)/.test(contents)) {
    errors.push(`${relative} 请移除笔记中的核对说明，保留统计和定位标记`);
  }
}

const libraryMarkdown = await fs.readFile(path.join(root, 'docs/library.md'), 'utf8');
const libraryPreferences = parseLibraryPreferences(libraryMarkdown);
const parsedYears = [];
for (const file of allFiles.filter((item) => /^\d{4}\.md$/.test(path.basename(item)) && path.dirname(item) === path.join(root, 'docs/years'))) {
  const year = Number(path.basename(file, '.md'));
  const relative = path.relative(root, file).split(path.sep).join('/');
  try {
    const parsed = parseYear(await fs.readFile(file, 'utf8'), year, libraryPreferences);
    parsedYears.push(parsed);
    if (!parsed.records.length && !parsed.backfills?.length) errors.push(`${relative} contains no readable book records`);
    if (parsed.records.length && typeof parsed.wordWan !== 'number') errors.push(`${relative} has no readable annual word total`);
    if (typeof parsed.calculatedWordWan === 'number' && parsed.wordWan !== parsed.calculatedWordWan) {
      errors.push(`${relative} declares ${parsed.wordWan}万字 but monthly data totals ${parsed.calculatedWordWan}万字`);
    }
  } catch (error) {
    errors.push(`${relative} cannot be parsed: ${error.message}`);
  }
}

let genericAltCount = 0;
for (const file of textFiles.filter((item) => item.endsWith('.md'))) {
  const contents = await fs.readFile(file, 'utf8');
  for (const match of contents.matchAll(/!\[([^\]]*)\]\([^)]+\)/g)) {
    if (!match[1].trim() || /^(?:image|img|图片|截图|思维导图|banner)\d*$/i.test(match[1].trim())) genericAltCount += 1;
  }
}
if (genericAltCount) warnings.push(`${genericAltCount} Markdown images still use generic alt text`);

const indexHtml = await fs.readFile(path.join(root, 'index.html'), 'utf8');
const navbarMarkdown = await fs.readFile(path.join(root, '_navbar.md'), 'utf8');
const archiveNavSource = await fs.readFile(path.join(root, 'assets/js/archive-nav.js'), 'utf8');
if (!indexHtml.includes('<html lang="zh-CN">')) errors.push('index.html must declare lang="zh-CN"');
if (indexHtml.includes('content="Description"')) errors.push('index.html still contains placeholder description');
if (indexHtml.includes('cdn.jsdelivr.net')) errors.push('index.html must use local pinned frontend dependencies');
if (indexHtml.includes('plugins/search.min.js')) errors.push('index.html must use the lazy local search implementation');
if (!indexHtml.includes('assets/js/route-loader.js')) errors.push('index.html must load route-aware assets');
if (!indexHtml.includes('id="typo-check"') || !indexHtml.includes('id="typo-dialog"')) errors.push('index.html must include the typo review controls');
for (const control of ['wechat-copy', 'zhihu-copy', 'xhs-export', 'random-reading']) {
  if (!indexHtml.includes(`id="${control}"`)) errors.push(`index.html must include the ${control} article control`);
}
for (const control of ['xhs-export-toast', 'xhs-export-status-text', 'xhs-export-progress']) {
  if (!indexHtml.includes(`id="${control}"`)) errors.push(`index.html is missing Xiaohongshu progress control #${control}`);
}
if (!indexHtml.includes('data-tooltip="复制到公众号"') || !indexHtml.includes('data-tooltip="复制到知乎"') || !indexHtml.includes('data-tooltip="发布到小红书"') || !indexHtml.includes('data-tooltip="随机一篇内容"')) {
  errors.push('article tools must expose visible hover and keyboard-focus labels');
}
if (!indexHtml.includes('assets/data/typo-rules.js')) errors.push('index.html must preload typo rules for file and Docsify compatibility');
if (!/- \[年度归档\]\([^\n]+\)\n\s{2,}- \[待发布\]\(\/docs\/pending-archive\.md\)\n\s{2,}- \[正在读取年份/.test(navbarMarkdown)) {
  errors.push('_navbar.md must provide a nested annual archive menu fallback');
}
if (!archiveNavSource.includes('archive-year-menu') || !archiveNavSource.includes("assets/data/reading-years.json")) {
  errors.push('annual archive navigation must build its submenu from generated reading years');
}
const routeLoader = await fs.readFile(path.join(root, 'assets/js/route-loader.js'), 'utf8');
if (!routeLoader.includes('assets/js/section-fold.js')) errors.push('document routes must load the section folding interaction');
if (!routeLoader.includes('assets/js/year-word-total.js')) errors.push('annual archive routes must load the dynamic word-total interaction');
if (!routeLoader.includes('assets/js/wechat-copy.js')) errors.push('reading routes must load the article copy interaction');
if (!routeLoader.includes('assets/js/xhs-export.js')) errors.push('reading routes must load the Xiaohongshu export interaction');
if (!routeLoader.includes('assets/js/random-reading.js')) errors.push('reading routes must load the random reading interaction');
if (!routeLoader.includes('assets/js/title-copy.js')) errors.push('reading routes must load the compact title and copy interaction');
const articleCopy = await fs.readFile(path.join(root, 'assets/js/wechat-copy.js'), 'utf8');
if (!articleCopy.includes("getElementById('zhihu-copy')") || !articleCopy.includes('buildZhihuPayload')) {
  errors.push('article copy interaction must provide a Zhihu rich-text payload');
}
if (/assets\/js\/(?:reading-data|reading-years|search-index)\.js/.test(indexHtml)) {
  errors.push('index.html must not load generated content as JavaScript globals');
}
if (/\?v=(?:build|\d{8})(?=["'&#\s>]|$)/.test(indexHtml)) errors.push('index.html must use the generated content-based asset version');
const generatedDataFiles = [
  'assets/data/reading-data.json',
  'assets/data/reading-years.json',
  'assets/data/book-metadata.json',
  'assets/data/typo-rules.json',
  'assets/data/search-index.json'
];
for (const relative of generatedDataFiles) {
  const file = path.join(root, relative);
  if (!allFiles.includes(file)) {
    errors.push(`missing generated data file ${relative}`);
    continue;
  }
  try {
    JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    errors.push(`${relative} is not valid JSON: ${error.message}`);
  }
}
try {
  const generatedReadingData = JSON.parse(await fs.readFile(path.join(root, 'assets/data/reading-data.json'), 'utf8'));
  const generatedReadingYears = JSON.parse(await fs.readFile(path.join(root, 'assets/data/reading-years.json'), 'utf8'));
  const generatedBooks = JSON.parse(await fs.readFile(path.join(root, 'assets/data/book-metadata.json'), 'utf8'));
  const generatedTypoRules = JSON.parse(await fs.readFile(path.join(root, 'assets/data/typo-rules.json'), 'utf8'));
  const expectedNotes = await Promise.all(readingFiles.map(async (file) => noteMetadata(
    await fs.readFile(file, 'utf8'),
    path.relative(root, file).split(path.sep).join('/'),
    libraryPreferences
  )));
  parsedYears.sort((a, b) => a.year - b.year);
  const pendingArchive = await fs.readFile(path.join(root, 'docs/pending-archive.md'), 'utf8');
  attachPendingBackfills(parsedYears, pendingArchive, libraryPreferences);
  const expectedBooks = buildBookMetadata(expectedNotes, parsedYears);
  if (JSON.stringify(generatedReadingData.years) !== JSON.stringify(parsedYears)) {
    errors.push('assets/data/reading-data.json is stale; run npm run generate');
  }
  if (JSON.stringify(generatedReadingYears) !== JSON.stringify(parsedYears.map(item => item.year))) {
    errors.push('assets/data/reading-years.json is stale; run npm run generate');
  }
  if (JSON.stringify(generatedBooks) !== JSON.stringify(expectedBooks) || JSON.stringify(generatedReadingData.books) !== JSON.stringify(expectedBooks)) {
    errors.push('generated book metadata is stale or inconsistent; run npm run generate');
  }
  if (JSON.stringify(generatedTypoRules) !== JSON.stringify(typoRules)) {
    errors.push('assets/data/typo-rules.json is stale; run npm run generate');
  }
  const generatedTypoScript = await fs.readFile(path.join(root, 'assets/data/typo-rules.js'), 'utf8');
  if (!generatedTypoScript.includes(`DOC_READ_TYPO_RULES = ${JSON.stringify(typoRules)}`)) {
    errors.push('assets/data/typo-rules.js is stale; run npm run generate');
  }
  const bookIds = new Set(generatedBooks.map(book => book.id));
  for (const annual of generatedReadingData.years || []) {
    for (const record of [...(annual.records || []), ...(annual.backfills || [])]) {
      if (!bookIds.has(record.bookId)) errors.push(`reading record references missing book metadata: ${record.bookId}`);
    }
  }
} catch (error) {
  errors.push(`failed to validate generated reading data: ${error.message}`);
}
for (const legacy of ['reading-data.js', 'reading-years.js', 'search-index.js']) {
  if (allFiles.includes(path.join(root, 'assets/js', legacy))) {
    errors.push(`legacy generated JavaScript data must be removed: assets/js/${legacy}`);
  }
}
const searchChunkDirectory = path.join(root, 'assets/data/search-chunks');
const searchChunkFiles = allFiles.filter((file) => path.dirname(file) === searchChunkDirectory && file.endsWith('.json'));
if (!searchChunkFiles.length) {
  errors.push('generated search index chunks are missing');
}
for (const file of searchChunkFiles) {
  try {
    JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    errors.push(`${path.relative(root, file)} is not valid JSON: ${error.message}`);
  }
}
for (const vendorFile of ['vue.css', 'docsify.min.js', 'zoom-image.min.js', 'docsify-pagination.min.js', 'countable.min.js']) {
  if (!allFiles.includes(path.join(root, 'assets/vendor/docsify', vendorFile))) errors.push(`missing local vendor asset ${vendorFile}`);
}

if (errors.length) {
  console.error(`Site check failed with ${errors.length} problem(s):`);
  errors.forEach((error) => console.error(`- ${error}`));
  process.exit(1);
}

if (warnings.length) {
  console.warn(`Site check warnings (${warnings.length}):`);
  warnings.forEach((warning) => console.warn(`- ${warning}`));
}

console.log(`Site check passed: ${textFiles.length} text files and all internal links are valid.`);
