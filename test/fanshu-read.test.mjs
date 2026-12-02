import assert from 'node:assert/strict';
import test from 'node:test';
import { addAnnualReadingEvidence, buildFanshuReadIds, noteReadingEvidence } from '../scripts/lib/fanshu-read.mjs';

test('reading notes distinguish completed, partial and planned books', () => {
  assert.deepEqual(noteReadingEvidence('- 阅读状态：读完\n- 阅读进度：20%'), { complete: true });
  assert.deepEqual(noteReadingEvidence('- 阅读状态：在读，已弃'), { complete: false });
  assert.deepEqual(noteReadingEvidence('- 阅读进度：1/3'), { complete: false });
  assert.deepEqual(noteReadingEvidence('- 阅读日期：待补充'), { complete: false });
  assert.deepEqual(noteReadingEvidence('- 2023-12-15 ~ 2023-12-16：一阅2天'), { datedSession: true });
});

test('Fanshu marks completed works and verified split episodes without conflating unrelated works', () => {
  const notes = new Map([
    ['docs/read/某作者《全本》', {}],
    ['docs/read/某作者《还在读》', noteReadingEvidence('- 阅读状态：在读')],
    ['docs/read/某作者《读了一部分》', noteReadingEvidence('- 2026-01-01：一阅1天')],
    ['docs/read/王安忆《长恨歌》', { complete: true }],
    ['docs/read/陈彦《主角》', {}]
  ]);
  const annual = new Map();
  addAnnualReadingEvidence([
    '- [《全本》某作者【8万】](/docs/read/某作者《全本》.md)',
    '- [《还在读》某作者【12万】](/docs/read/某作者《还在读》.md)',
    '- [《读了一部分》某作者【2/5万】](/docs/read/某作者《读了一部分》.md)'
  ].join('\n'), annual);

  const books = [
    { bookId: 1, title: '全本（上）' },
    { bookId: 2, title: '还在读' },
    { bookId: 3, title: '读了一部分' },
    { bookId: 4, title: '全本导读' },
    { bookId: 400053103, title: '长恨歌（上）' },
    { bookId: 400113790, title: '王安忆：长恨歌' },
    { bookId: 400138454, title: '活着' }
  ];
  assert.deepEqual(buildFanshuReadIds(books, notes, annual), ['1', '400113790', '400138454']);
});
