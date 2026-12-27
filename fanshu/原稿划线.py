"""给已核对的帆书原文添加虚线，保留原有分段、字重和链接。"""
import hashlib
import html
import json
import re
from collections import Counter

PARAGRAPH = re.compile(r"(<p(?: [^>]*)?>)(.*?)(</p>)", re.S)
TAG = re.compile(r"(<[^>]*>)")


def paragraph_key(content):
    # 忽略换行以及 Markdown 在粗体标记旁需要的空白。正文改变时不套用旧坐标。
    text = html.unescape(TAG.sub("", content))
    return hashlib.sha256("".join(text.split()).encode()).hexdigest()


def _decorate(content, ranges):
    # 坐标按可见字符计数，左闭右开。遇到已有标签时关掉虚线，在下个文本节点接续。
    pieces = TAG.split(content)
    offset = 0
    for i in range(0, len(pieces), 2):
        value = html.unescape(pieces[i])
        positions = [j for j, ch in enumerate(value) if not ch.isspace()]
        end = offset + len(positions)
        cuts = []
        for start, stop in ranges:
            lo, hi = max(offset, start), min(end, stop)
            if lo < hi:
                cuts.append((positions[lo-offset], positions[hi-offset-1]+1))
        if cuts:
            result, cursor = [], 0
            for lo, hi in cuts:
                result.append(html.escape(value[cursor:lo], quote=False))
                result.append('<span class="source-underline">' +
                              html.escape(value[lo:hi], quote=False) + '</span>')
                cursor = hi
            result.append(html.escape(value[cursor:], quote=False))
            pieces[i] = "".join(result)
        offset = end
    return "".join(pieces)


def with_underlines(body, record):
    try:
        marks = json.loads(record.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return body
    if not isinstance(marks, dict):
        return body
    # 同样的一段出现多次时，不能把一处划线复制到每一处。
    counts = Counter(paragraph_key(m[2]) for m in PARAGRAPH.finditer(body))

    def replace(match):
        key = paragraph_key(match[2])
        spans = marks.get(key)
        if counts[key] != 1 or not isinstance(spans, list) or not spans:
            return match[0]
        size = len("".join(html.unescape(TAG.sub("", match[2])).split()))
        last = 0
        for pair in spans:
            if not (isinstance(pair, list) and len(pair) == 2 and
                    all(type(n) is int for n in pair) and last <= pair[0] < pair[1] <= size):
                return match[0]
            last = pair[1]
        return match[1] + _decorate(match[2], spans) + match[3]

    return PARAGRAPH.sub(replace, body)
