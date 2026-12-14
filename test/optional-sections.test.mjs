import assert from 'node:assert/strict';
import test from 'node:test';
import { optionalSectionIssues } from '../scripts/lib/optional-sections.mjs';

const start = '# 作者《书》\n\n## 三、每章情节梗概\n\n正文。\n\n';
const cover = '\n\n---\n\n![《书》微信公众号封面](cover.jpg)\n';
const check = body => optionalSectionIssues(start + body + cover);

test('没有书摘和读后感时可直接接封面，保留短摘录、感想及只有阅读目的的情况', () => {
  for (const valid of [
    '', '## 四、书摘\n\n### 第2章\n\n> 耐虐肌',
    '## 四、读后感\n\n无感。', '## 四、阅读目的\n\n名著扫盲。',
    '## 四、书摘\n\n◆ 一行书摘。\n\n## 五、读后感\n\n### 1. 阅读目的\n\n重读。\n\n### 2. 读后感\n\n喜欢。',
    '## 四、书摘\n\n![原书摘录](page.jpg)', '## 四、读后感\n\n~~~\n我的想法。\n~~~'
  ]) assert.deepEqual(check(valid), [], valid);
});

test('封面、空标题、未查到划线的说明和写作问题都不能充当内容', () => {
  for (const empty of [
    '## 四、书评\n\n---', '## 四、书摘\n\n待补充。',
    '## 四、书摘\n\n在核实到的微信读书版本中，未见本人的划线或笔记。',
    '## 四、读后感\n\n个人读后感留待补写。\n\n### 回看这本书\n\n- 记住了什么？',
    '## 四、读后感\n\n### 1. 阅读目的\n\n名著扫盲。',
    '## 四、读后感\n\n### 1. 阅读目的\n\n待补充。\n\n### 2. 读后感\n\n有意思。'
  ]) assert.ok(check(empty).length > 0, empty);
});

test('检查栏目和读后感小节编号，原书章号和无关字段保持独立', () => {
  assert.match(check('## 五、读后感\n\n不错。').join(), /编号/);
  assert.match(check('## 四、读后感\n\n### 1. 阅读目的\n\n重读。\n\n### 3. 我的想法\n\n不错。').join(), /编号/);
  assert.deepEqual(check('## 四、书摘\n\n### 第2章\n\n> 甲\n\n### 第8章\n\n> 乙'), []);
  assert.deepEqual(check('- 字数：待补充\n\n~~~\n## 四、书摘\n待补充。\n~~~'), []);
});
