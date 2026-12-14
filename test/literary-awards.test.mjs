import assert from 'node:assert/strict';
import test from 'node:test';
import { literaryAwards, markBookAwards } from '../scripts/lib/literary-awards.mjs';
import { parseLibraryPreferences, parseYear } from '../scripts/lib/reading-data.mjs';

test('茅奖按作者和作品，诺奖按作者，避免同名作品和非文学奖得主', () => {
  assert.equal(literaryAwards('王安忆', '《长恨歌》'), '[茅]');
  assert.equal(literaryAwards('白居易', '《长恨歌》'), '');
  assert.equal(literaryAwards('刘震云', '《一地鸡毛》'), '');
  assert.equal(literaryAwards('刘亮程', '《本巴》'), '[茅]');
  assert.equal(literaryAwards('刘亮程', '《捎话》'), '');
  assert.equal(literaryAwards('莫言', '《蛙》'), '[茅][诺]');
  assert.equal(literaryAwards('莫言', '《生死疲劳》'), '[诺]');
  assert.equal(literaryAwards('石黑一雄', '《长日将尽》'), '[诺]');
  assert.equal(literaryAwards('丹尼尔·卡尼曼', '《思考，快与慢》'), '');
});

test('每次生成只在笔记主标题前加一次，保留副标题、书名资料和正文', () => {
  const path = 'docs/read/毕飞宇《推拿》.md';
  const text = '# 毕飞宇《推拿》思维导图 | 副标题\n\n- 书名：《推拿》\n\n## 《推拿》\n';
  const marked = markBookAwards(path, text);
  assert.equal(marked, text.replace('# 毕飞宇', '# [茅]毕飞宇'));
  assert.equal(markBookAwards(path, marked), marked);
  assert.equal(markBookAwards('docs/think/update.md', text), text);
});

test('同一分类行可有多本书，作者省略也按各自的路径标，嵌套方括号不丢分类', () => {
  const path = 'docs/library.md';
  const source = '## 中国文学\n- [莫言《蛙》](/docs/read/莫言《蛙》.md) · [《晚熟的人》](/docs/read/莫言《晚熟的人》.md)';
  const marked = markBookAwards(path, source);
  assert.equal(marked, '## 中国文学\n- [[茅][诺]莫言《蛙》](/docs/read/莫言《蛙》.md) · [[诺]《晚熟的人》](/docs/read/莫言《晚熟的人》.md)');
  assert.equal(markBookAwards(path, marked), marked);
  const categories = parseLibraryPreferences(marked);
  assert.equal(categories.size, 2);
  assert.equal(categories.get('docs/read/莫言《蛙》'), '文学类');
  assert.equal(categories.get('docs/read/莫言《晚熟的人》'), '文学类');
});

test('年表保留编号星号和已读字数，动态页面读取独立的标记字段', () => {
  const path = 'docs/years/2027.md';
  const source = '## 2027-01\n- [① 📖⭐️《蛙》莫言【12/27万】](/docs/read/莫言《蛙》.md)';
  const marked = markBookAwards(path, source);
  assert.equal(marked, source.replace('⭐️', '⭐️[茅][诺]'));
  assert.equal(markBookAwards(path, marked), marked);
  const year = parseYear(marked, 2027);
  assert.equal(year.records[0].awardPrefix, '[茅][诺]');
  delete year.records[0].awardPrefix;
  assert.deepEqual(year, parseYear(source, 2027));
});

test('专题表格支持译名和简称，无作者资料的正文不猜测', () => {
  const path = 'docs/booklists/书单.md';
  const text = '| 《霍乱时期的爱情》 | 马尔克斯 | 9.0 |\n| 《主角》 | 陈彦 | — |\n\n《主角》';
  const marked = markBookAwards(path, text);
  assert.equal(marked, '| [诺]《霍乱时期的爱情》 | 马尔克斯 | 9.0 |\n| [茅]《主角》 | 陈彦 | — |\n\n《主角》');
  assert.equal(markBookAwards(path, marked), marked);
});
