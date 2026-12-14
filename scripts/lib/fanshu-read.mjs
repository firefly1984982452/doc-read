import { backfillHeadingYear, matchAnnualBook, normalizeReadingPath, pendingBackfillYear } from './reading-data.mjs';

const sameWorkById = new Map([
  ['588', 'docs/read/托马斯·弗里德曼《谢谢你迟到了》'],
  ['400000104', 'docs/read/布赖恩·费瑟斯通豪《远见：如何规划职业生涯3大阶段》'],
  ['400053110', 'docs/read/曹雪芹《红楼梦》'],
  ['400053111', 'docs/read/曹雪芹《红楼梦》'],
  ['400053112', 'docs/read/曹雪芹《红楼梦》'],
  ['400053113', 'docs/read/曹雪芹《红楼梦》'],
  ['400059252', 'docs/read/莫言《红高粱家族》'],
  ['400113790', 'docs/read/王安忆《长恨歌》'],
  ['400137192', 'docs/read/李睿秋《打开心智》']
]);
const differentWorkIds = new Set([
  // 白居易《长恨歌》 and 王安忆's novel are different works.
  '400138316', '400053103', '400053104',
  // The note is on 徐文兵 and 梁冬's 《黄帝内经说什么》.
  '400137947', '400137988'
]);
// The first-person reflection on 《主角》 explicitly recalls reading and rereading 《活着》.
const verifiedReadMentions = new Map([['活着', 'docs/read/陈彦《主角》']]);
// Preserve the evidence behind the Fanshu list separately from the public notes.
// These retrospective notes have confirmed dates but no regular annual entry.
// The last three annual entries record book lengths, not confirmed completions.
const supplementalEvidence = new Map([
  ['docs/read/刘慈欣《三体》', true],
  ['docs/read/卫蓝《反本能》', true],
  ['docs/read/古典《跃迁》', true],
  ['docs/read/安托万·德·圣埃克苏佩里《小王子》', true],
  ['docs/read/斯蒂芬·茨威格《一个陌生女人的来信》', true],
  ['docs/read/林海音《城南旧事》', true],
  ['docs/read/祈祷君《开端》', true],
  ['docs/read/马伯庸《显微镜下的大明》', true],
  ['docs/read/冯至《杜甫传》', false],
  ['docs/read/吉川忠夫《颜真卿传》', false],
  ['docs/read/彼得·德鲁克《卓有成效的管理者》', false]
]);
const incomplete = /(?:未读|没读完|未完成|尚未|在读|待阅读|弃读|已弃|停止阅读|暂停阅读)/;

export function noteReadingEvidence(markdown) {
  const status = markdown.match(/^[ \t]*[-*][ \t]+阅读状态[：:][ \t]*([^\r\n]+)/m)?.[1].trim();
  if (/^(?:已读完?|读完了?|已完成)(?:$|[，。；（\s])/.test(status ?? '')) return { complete: true };
  if (incomplete.test(status ?? '')) return { complete: false };

  const progress = markdown.match(/^[ \t]*[-*][ \t]+阅读进度[：:][ \t]*([^\r\n]+)/m)?.[1] ?? '';
  const percent = progress.match(/^(\d+(?:\.\d+)?)\s*[%％]/);
  if (percent) return { complete: Number(percent[1]) >= 100 };
  const fraction = progress.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
  if (fraction) return { complete: Number(fraction[1]) >= Number(fraction[2]) };
  if (/^[ \t]*[-*][ \t]+阅读日期[：:][ \t]*(?:待补充|待确定|未开始)/m.test(markdown)) return { complete: false };

  return { datedSession: /^[-*][ \t]+\d{4}-\d{2}-\d{2}[^\r\n]*[一二三四]阅(?:阶段)?\s*\d+\s*天/m.test(markdown) };
}

export function addAnnualReadingEvidence(markdown, annualReads) {
  if (pendingBackfillYear(markdown) !== null) return;
  let inBackfills = false;
  for (const line of markdown.split('\n')) {
    if (/^##(?:\s|$)/.test(line)) inBackfills = backfillHeadingYear(line) !== null;
    // A link to a retrospective note does not establish that its book was finished.
    if (inBackfills) continue;
    const match = matchAnnualBook(line);
    if (!match) continue;
    const [, label, path] = match;
    const id = normalizeReadingPath(path);
    const fraction = label.match(/【\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*万/);
    const words = label.match(/【([^】]*)】/)?.[1] ?? '';
    const complete = !incomplete.test(words) && (!fraction || Number(fraction[1]) >= Number(fraction[2]));
    annualReads.set(id, complete || annualReads.get(id) === true);
  }
}

function normalizeTitle(title) {
  return title.normalize('NFKC').replace(/[\s\u200b]+/g, '').replace(/^《|》$/g, '');
}

export function buildFanshuReadIds(books, noteEvidence, annualReads) {
  const completedNotes = new Set();
  const completedTitles = new Set();

  for (const [id, { complete, datedSession }] of noteEvidence) {
    if (!(complete ?? supplementalEvidence.get(id) ?? annualReads.get(id) ?? datedSession)) continue;
    completedNotes.add(id);
    const title = id.split('/').at(-1).match(/《([^》]+)》/)?.[1];
    if (title) completedTitles.add(normalizeTitle(title));
  }
  for (const [title, source] of verifiedReadMentions) {
    if (noteEvidence.has(source)) completedTitles.add(normalizeTitle(title));
  }

  const ids = new Set();
  for (const book of books) {
    const id = String(book.bookId);
    if (differentWorkIds.has(id)) continue;
    const source = sameWorkById.get(id);
    const title = normalizeTitle(book.title);
    const splitVolumeTitle = title.replace(/\([上下中](?:集|篇)?\)$/, '');
    if (source ? completedNotes.has(source) : completedTitles.has(title) || completedTitles.has(splitVolumeTitle)) ids.add(id);
  }
  return [...ids].sort();
}
