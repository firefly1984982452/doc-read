"""在本地阅读页叠加手机原稿排版。使用页面当前位置的文字，不用排版记录替换原文。"""
import gzip
import html
import json
import re
import zlib
from difflib import SequenceMatcher
from hashlib import sha256

BLOCK = re.compile(r'(<(p|li|h[2-6]|th|td)\b[^>]*>)(.*?)(</\2>)', re.S)
TAG = re.compile(r'<[^>]*>')
SPACE = re.compile(r'\s+')
BREAK = re.compile(r'<br\s*/?>\n?')
WEIGHT = re.compile(r'</?strong>')


def compact(value):
    return SPACE.sub('', html.unescape(TAG.sub('', value)))


def blocks(body):
    # 第一段是本地书单的主讲人、上新时间等资料，不能套用正文排版。
    return [m for m in BLOCK.finditer(body, body.find('</p>')+4) if '<img ' not in m[3]]

# 段内坐标按可见字符计算。空白、标签不计入，原有英文单词间隔仍照常输出。
COLORS = {0: 'source-ink', 80: 'gray-80', 162: 'gray-162', 96: 'gray-96', 102: 'gray-102', 119: 'gray-119',
          128: 'gray-128', 153: 'gray-153', 178: 'gray-178', 253: 'notice-ink', 254: 'speaker-navy', 255: 'speaker-blue'}
TAGS = {
    'bold': ('<strong>', '</strong>'),
    'inline-mark': ('<mark class="inline-mark">', '</mark>'),
    'solid': ('<u>', '</u>'),
    'italic': ('<em>', '</em>'),
    'dash': ('<span class="source-underline">', '</span>'),
    **{n: (f'<span class="{cls}">', '</span>') for n, cls in COLORS.items()}
}


def fingerprint(text):
    return sha256(text.encode()).hexdigest()[:24]


def adjusted(record, text):
    """少量校字后，仅将样式移到仍可定位的文字上。"""
    _, base, styles, breaks = record
    if text == base:
        return styles, breaks
    # 短句只校正了一个错字、字数未变时，后续样式坐标也没有移动。
    if len(base) == len(text) and len(base) >= 6 and sum(a != b for a,b in zip(base,text)) == 1:
        return styles, breaks
    if abs(len(text)-len(base)) > 18 or max(len(text), len(base)) > 6000:
        return None
    matcher = SequenceMatcher(None, base, text, autojunk=False)
    if matcher.ratio() < .88:
        return None
    # 插入文字恰好位于一处标记的边界时，不主动向外延伸。
    starts, ends = {}, {}
    for tag, a, b, c, d in matcher.get_opcodes():
        if tag == 'insert':
            continue
        starts[a], ends[b] = c, d
        if b-a == d-c:
            for j in range(a+1, b):
                starts[j] = ends[j] = c+j-a
    spans = [[starts[a], ends[b], kind] for a,b,kind in styles
             if a in starts and b in ends and starts[a] < ends[b]]
    points = [[starts[k], how] for k,how in breaks if k in starts and starts[k] < len(text)]
    return spans, points


def decorate(m, text, styles, breaks):
    """按边界分段，嵌套粗体、灰字、虚线。保留原段 id、链接和其他内联元素。"""
    op, tag, content, close = m.groups()
    n = len(text)
    lines = dict(breaks)
    active = {}
    for a,b,kind in styles:
        if kind not in TAGS or not (0 <= a < b <= n):
            raise ValueError('排版范围与正文不符')
        active.setdefault(a, []).append((kind, True))
        active.setdefault(b, []).append((kind, False))
    if any(not (0 <= k < n and v in (1,2)) for k,v in lines.items()):
        raise ValueError('分行坐标与正文不符')
    parts = WEIGHT.sub('', content)
    if any(key == 'italic' for _, _, key in styles):
        parts = re.sub(r'</?em>', '', parts)
    # 原有超链接、斜体及表格结构不能因补分段而破坏。
    inline = bool(TAG.search(BREAK.sub('', parts)))
    split_paragraph = tag == 'p' and not inline
    def p_open(k):
        original = op if k == 0 else '<p>'
        if k not in lines or not split_paragraph:
            return original
        css = 'source-line' if lines[k] == 1 else 'source-paragraph'
        return original[:-1] + ' class="' + css + '">'
    out = [p_open(0)]
    # 标记交叠时只关闭发生变化的内层，确保标签正确嵌套。
    stack = []
    def switch(next_stack):
        common = 0
        for a,b in zip(stack, next_stack):
            if a != b:
                break
            common += 1
        out.extend(TAGS[key][1] for key in reversed(stack[common:]))
        out.extend(TAGS[key][0] for key in next_stack[common:])
        stack[:] = next_stack
    def emit(fragment):
        visible = fragment.rstrip()
        out.append(html.escape(visible, quote=False))
        if len(visible) < len(fragment):
            switch([])
            out.append(fragment[len(visible):])

    offset, enabled = 0, set()
    parts = BREAK.sub('', parts)
    for part in re.split(r'(<[^>]*>)', parts):
        if part.startswith('<'):
            switch([])
            out.append(part)
            continue
        value = html.unescape(part)
        indices = [j for j,c in enumerate(value) if not c.isspace()]
        if indices and enabled and offset not in active and offset not in lines:
            switch([key for key in TAGS if key in enabled])
        end = offset + len(indices)
        cuts = sorted(k for k in active.keys() | lines.keys() if offset <= k < end)
        last = 0
        for k in cuts:
            stop = indices[k-offset]
            if last < stop:
                emit(value[last:stop])
            if k in lines and k:
                switch([])
                out.append('</p>\n'+p_open(k) if split_paragraph else '<br />\n')
            for kind,on in active.get(k, ()):
                if on:
                    enabled.add(kind)
                else:
                    enabled.discard(kind)
            switch([key for key in TAGS if key in enabled])
            last = stop
        emit(value[last:])
        offset = end
    switch([])
    out.append(close)
    return ''.join(out)


def overlay(body, records):
    matches = blocks(body)
    texts = [compact(m[3]) for m in matches]
    old_keys = [r[0] for r in records]
    new_keys = [fingerprint(t) for t in texts]
    if old_keys == new_keys:
        pairs = enumerate(records)
    else:
        # 先对齐整段再核对局部。新插入的段落不会把后文的位置整体推偏。
        pairs = ((j, records[a+j-c])
                 for _,a,b,c,d in SequenceMatcher(None, old_keys, new_keys, autojunk=False).get_opcodes()
                 if b-a == d-c for j in range(c,d))
    cursor = 0
    out = []
    for j, row in pairs:
        if len(row) == 1:
            continue
        plan = adjusted(row, texts[j])
        if plan is None:
            continue
        m = matches[j]
        out.append(body[cursor:m.start()])
        out.append(decorate(m, texts[j], *plan))
        cursor = m.end()
    out.append(body[cursor:])
    return ''.join(out)


def with_phone_layout(body, path):
    try:
        data = json.loads(gzip.decompress(path.read_bytes()))
        if data.get('version') == 1:
            return overlay(body, data['records'])
    except (OSError, EOFError, zlib.error, ValueError, KeyError, TypeError, IndexError, AttributeError):
        pass
    return body
