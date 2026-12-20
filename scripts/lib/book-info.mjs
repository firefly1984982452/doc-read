// Validate the displayed metadata, leaving personal ratings in reading records alone.
export function bookInfoIssues(markdown) {
  const issues = [];
  for (const line of markdown.split(/\r?\n/)) {
    const item = line.match(/^\s*[-*+]\s+(.+?)\s*$/)?.[1];
    if (!item) continue;
    if (/^(?:副标题|原作名)\s*[：:]\s*(?:无|暂无|待补充|未提供|不详|[-—]+)?$/.test(item)) {
      issues.push('无副标题或原作名时请省略该行');
    }
    if (/^\[?(?:[上下中]册|第[一二三四五六七八九十\d]+[册部卷])?\s*豆瓣评分/.test(item) &&
        !/^\[(?:[上下中]册|第[一二三四五六七八九十\d]+[册部卷])?豆瓣评分：(?:[0-9](?:\.\d)?|10(?:\.0)?)\]\(https:\/\/book\.douban\.com\/subject\/[1-9]\d*\/\)$/.test(item)) {
      issues.push('请把豆瓣评分和分数一起链接到对应版本的豆瓣读书详情页');
    }
  }
  return issues;
}
