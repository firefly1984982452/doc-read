import assert from 'node:assert/strict';
import test from 'node:test';
import { bookInfoIssues } from '../scripts/lib/book-info.mjs';

test('book metadata allows omitted subtitles, original titles and scores, and separate volume links', () => {
  assert.deepEqual(bookInfoIssues('- 书名：活着\n- 作者：余华'), []);
  assert.deepEqual(bookInfoIssues([
    '- 副标题：用外向思维打造恰到好处的人际关系',
    '- [豆瓣评分：7.5](https://book.douban.com/subject/35964127/)',
    '- [第一部豆瓣评分：8.9](https://book.douban.com/subject/2567698/)',
    '- 豆瓣标记：本人评分 5/5'
  ].join('\n')), []);
});

test('empty metadata, unlinked ratings and non-book destinations are rejected', () => {
  for (const line of [
    '副标题：', '副标题：无', '原作名：待补充', '豆瓣评分：7.5',
    '豆瓣评分：[7.5](https://book.douban.com/subject/35964127/)',
    '[豆瓣评分：7.5](https://book.douban.com/subject_search?search_text=书名)',
    '[豆瓣评分：7.5](https://movie.douban.com/subject/123/)',
    '[豆瓣评分：7.5](https://book.douban.com/subject/123/reviews/)'
  ]) assert.equal(bookInfoIssues('- ' + line).length, 1, line);
});
