"""从本书的帆书导图目录生成嵌套导航和阅读页标题，不改动 Markdown 原稿。"""
import html
import json
import re
from collections import Counter, defaultdict
from itertools import groupby
from pathlib import Path

OUTLINES = Path(__file__).resolve().parent / "导图目录"
BLOCK = re.compile(r'<(blockquote|ol|ul|p|h[2-6])\b[^>]*>(.*?)</\1>', re.S)


def readable(value):
    return " ".join(html.unescape(re.sub(r'<[^>]*>', '', value)).split())


def paragraphs(body):
    # 跳过书名、主讲人信息和段内换行。保留整段引文和列表，不在内部插入标题。
    start = None
    content = []
    for m in BLOCK.finditer(body, body.find('</p>') + 4):
        text = readable(m[2])
        if not text or 'class="units"' in m[0]:
            continue
        # 访谈的说话人与对白可能在同一逻辑段的不同显示行。
        if m[1] == 'p' and 'class="source-line"' in m[0].split('>', 1)[0]:
            if start is not None:
                content.append(text)
            continue
        if start is not None:
            yield start, ''.join(content)
        start, content = m.start(), [text]
    if start is not None:
        yield start, ''.join(content)


# 只替换与当前序号相符的列表前缀，保留年龄、年份和小数等内容数字。
def heading_label(name, number):
    ordinal = number.split('.')[-1]
    digits = '一二三四五六七八九'
    chinese = [*digits, '十', *('十' + digit for digit in digits)]
    prefixes = [ordinal + '.', ordinal + '．']
    if int(ordinal) <= len(chinese):
        cn = chinese[int(ordinal) - 1]
        prefixes.extend((cn + '、', '（' + cn + '）'))
    for prefix in prefixes:
        if name.startswith(prefix):
            rest = name[len(prefix):].lstrip()
            if rest and not rest[0].isdigit():
                name = rest
            break
    return f'<span class="map-number">{number}</span> {html.escape(name)}'


def directory(branches):
    out = ['<ol>']
    for anchor, label, children in branches:
        out.append(f'<li><a href="#{anchor}">{label}</a>')
        if children:
            out.append(directory(children))
        out.append('</li>')
    out.append('</ol>')
    return ''.join(out)


def restore_bookmarks(body, bookmarks):
    """旧版页面的段落书签仍可使用，不参与新目录的选题或跳转。"""
    seen = Counter()

    def restore(m):
        prefix = readable(m[2])[:24]
        seen[prefix] += 1
        key = bookmarks.get((prefix, seen[prefix]))
        if not key:
            return m[0]
        return f'<p id="{key}"{m[1] or ""}>{m[2]}</p>'

    return re.sub(r'<p( class="[^"]*")?>(.*?)</p>', restore, body, flags=re.S) if bookmarks else body


def render_titles(entries, original):
    # 同段的相邻同级小标题可以并排，遇到新的父标题就换组，保留导图顺序。
    lines = []
    for level, group in groupby(entries, key=lambda entry: entry[0]):
        tag = f'h{level + 1}'  # 书名占用 h1
        headings = [f'<{tag} class="map-title" id="{anchor}">{label}</{tag}>'
                    for _, anchor, _, label in group]
        if level > 1 and len(headings) > 1:
            lines.append('<div class="map-subtitles">' + ''.join(headings) + '</div>')
        else:
            lines.extend(headings)
    if any(name == original for _, _, name, _ in entries):
        lines.append('<span class="map-existing"></span>')
    return '\n'.join(lines) + '\n'


def with_navigation(title, body, outline_path=None):
    try:
        data = json.loads((outline_path or OUTLINES / (title + '.json')).read_text(encoding='utf-8'))
    except (FileNotFoundError, ValueError):
        return '<small>暂无导图目录</small>', body
    marks = {(prefix, count): key for prefix, key, count in data.get('bookmarks', [])
             if re.fullmatch('[ps][0-9]+', key)}
    body = restore_bookmarks(body, marks)
    blocks = list(paragraphs(body))
    if not blocks:
        return '', body
    # 优先按段首文字定位，校字或增删段落后仍可找到原位置。
    index = defaultdict(list)
    for i, (_, text) in enumerate(blocks):
        index[text[:24]].append(i)
    text_at = dict(blocks)
    headings = defaultdict(list)
    roots = []
    levels = [roots]
    for number, entry in enumerate(data['nodes'], 1):
        level, name, pos, prefix = entry
        if not 1 <= level <= min(3, len(levels)):
            continue
        candidates = index.get(prefix)
        if candidates:
            pos = min(candidates, key=lambda i: abs(i - pos))
        offset = blocks[min(pos, len(blocks) - 1)][0]
        anchor = f'map-{number}'
        children = []
        # 在导图顺序中只编号一次。正文可能按不同的讲述顺序排列。
        siblings = levels[level - 1]
        path = [len(branch) for branch in levels[:level - 1]]
        path.append(len(siblings) + 1)
        # 分集共用一张导图时，一级及各级子节点都沿用整张图的章号。
        # 分集从一章中途继续时，该章的二级和三级目录接续上集编号。
        if len(path)>1 and path[0]==1:
            path[1]+=data.get('firstChildOffset',0)
        path[0] += data.get('rootOffset', 0)
        # 有些导图将背景介绍标为星号，后面的正文从 1 开始。
        if data.get('starIntro'):
            path[0] -= 1
        label = heading_label(name, '.'.join(map(str, path)))
        if path[0] == 0 and data.get('starIntro'):
            label = label.replace('class="map-number">0', 'class="map-number">★', 1)
        siblings.append((anchor, label, children))
        levels[level:] = [children]
        headings[offset].append((level, anchor, name, label))

    pieces = []
    cursor = 0
    for offset in sorted(headings):
        pieces.append(body[cursor:offset])
        original = text_at[offset]
        if outline_path and re.match(r'<h[2-6]\b', body[offset:offset+8]):
            # 原稿和导图同名时，原有的“一、”及“01 ”不算作标题差异。
            plain = re.sub(r'^(?:[一二三四五六七八九十]+、|（[0-9]+）|[0-9]+[.． ]+)\s*', '', original)
            def clean_heading(value):
                value = re.sub('^讨论会[一二三四五六七八九十]+：', '讨论：', value)
                return re.sub(r'[^\w]', '', value)
            for _, _, name, _ in headings[offset]:
                if clean_heading(plain) in (clean_heading(name), clean_heading(name.split('：')[-1])):
                    original = name
                    break
        pieces.append(render_titles(headings[offset], original))
        cursor = offset
    pieces.append(body[cursor:])
    note = '<small>仅列出预览图中可定位的标题</small>' if data.get('preview') else ''
    if data.get('interview'):
        note = '<small>仅列出访谈涉及的导图主题</small>'
    return note + directory(roots), ''.join(pieces)
