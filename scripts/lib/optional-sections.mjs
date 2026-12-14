// Only flag empty optional sections. Never infer that a short excerpt is missing,
// or delete anything from a manuscript while checking it.
const optional = /^(?:书摘|摘录|摘抄|(?:个人)?读后感|书评|阅读目的|我的想法|其他想法|第[一二三四五六七八九十]+次阅读后的想法)$/u;
const placeholder = /^(?:待补充|待补写|暂无(?:书摘|读后感)?|个人读后感留待补写|尚未找到以前的读后感|尚未取得可核验的本人书摘|◆\s*读完本书给自己带来的改变)[。！]?$/u;
const noExcerpt = /^(?:微信读书|已查到的同书微信读书|在核实到的微信读书).*(?:未见|没有|未找到)本人.*(?:划线|笔记|文字评论)[。.]?$/u;
const numbers = '〇一二三四五六七八九十';

export function optionalSectionIssues(markdown) {
  const issues = [];
  const stack = [];
  let fence = '';
  const close = depth => {
    while (stack.length && stack.at(-1).depth >= depth) {
      const section = stack.pop();
      if (section.checked && !section.filled) issues.push('请移除空栏目「' + section.title + '」');
    }
  };
  for (const raw of markdown.replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
    const line = raw.trim();
    const delimiter = line.match(/^(\x60{3,}|~{3,})/u)?.[1];
    if (delimiter && !fence) { fence = delimiter; continue; }
    if (fence && line.startsWith(fence) && !line.replace(/^[\x60~]+/, '')) { fence = ''; continue; }
    const heading = !fence && /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      const depth = heading[1].length;
      close(depth);
      const title = heading[2];
      const prefix = /^(?:([〇一二三四五六七八九十])、|(\d+)[.、])\s*/.exec(title);
      const name = title.slice(prefix?.[0].length || 0);
      const checked = depth > 1 && optional.test(name);
      const parent = stack.at(-1);
      if (parent && prefix) {
        const position = prefix[1] ? numbers.indexOf(prefix[1]) : Number(prefix[2]);
        const prior = parent.previous;
        if (prior?.depth === depth && (checked || prior.checked) && position !== prior.position + 1) {
          issues.push('请检查「' + title + '」前的同级编号');
        }
        parent.previous = { depth, checked, position };
      } else if (parent) parent.previous = null;
      stack.push({ depth, title, checked, filled: false, name });
      continue;
    }
    if (!line || !stack.length) continue;
    if (!fence && (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line) ||
      /^!\[[^\]]*封面[^\]]*\]\([^)]+\)$/.test(line) || placeholder.test(line) || noExcerpt.test(line))) continue;
    // Neither reading goals nor writing prompts count as a personal review.
    const supporting = stack.some(item => /^(阅读目的|回看这本书|核对资料|读后感提示)$/.test(item.name));
    for (const section of stack) {
      if (supporting && /^(个人读后感|读后感|书评)$/.test(section.name)) continue;
      section.filled = true;
    }
  }
  close(1);
  return issues;
}
