import base64
import hashlib
import html
import json
import mimetypes
import re
import shutil
import subprocess
import unicodedata
from collections import Counter
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from string import Template
from urllib.parse import unquote, urlsplit, parse_qs

from 阅读定位 import with_navigation
from 原稿划线 import with_underlines
from 原屏排版 import with_phone_layout
from 本地音频 import local_audio, stream_mp3
from 音文定位 import mark_paragraphs, timing_job, timing_request

PROJECT = Path(__file__).resolve().parent
# 只让阅读页执行随模板提供的这一段脚本，原文和附件的策略保持不变。
READER_SCRIPT = (PROJECT / "阅读进度.js").read_text(encoding="utf-8")
READER_HASH = base64.b64encode(hashlib.sha256(READER_SCRIPT.encode("utf-8")).digest()).decode("ascii")
MAP_ROOT = (Path.home() / "Downloads" / "帆书").resolve()
CATALOGS = ("樊登讲书", "非凡精读馆", "李蕾讲经典")
TRANSCRIPT_ROOT = MAP_ROOT / "樊登讲书" / "解读稿"
PREVIEW_ROOT = Path.home() / "Downloads" / "codex-图片生成" / "帆书导图预览"
CATALOG = PROJECT / "樊登讲书.json"
FEIFAN_CATALOG = PROJECT / "非凡精读馆.json"
FEIFAN_ROOT = MAP_ROOT / "非凡精读馆" / "解读稿"
PANDOC = shutil.which("pandoc") or "/usr/local/bin/pandoc"


@lru_cache(maxsize=4)
def transcript_paths(catalog_mtime, catalog=CATALOG, root=TRANSCRIPT_ROOT):
    """按下载时的命名规则匹配书名，专题和总书单共用同一个 bookId。"""
    books = [book for page in json.loads(catalog.read_text(encoding="utf-8")) for book in page]
    titles = [unicodedata.normalize("NFC", b["title"].strip()).replace("/", "／").replace(":", "：")
              for b in books]
    cst = timezone(timedelta(hours=8))
    dates = [datetime.fromtimestamp(b["publishTime"] / 1000, cst).date().isoformat() for b in books]
    counts = Counter(title.casefold() for title in titles)
    dated = Counter((title.casefold(), day) for title, day in zip(titles, dates))
    paths = {}
    for book, title, day in zip(books, titles, dates):
        key = title.casefold()
        book_id = str(book["bookId"])
        suffix = "-" + day if counts[key] > 1 else ""
        if dated[key, day] > 1:
            suffix += "-" + book_id
        paths[book_id] = root / f"《{title}》解读稿{suffix}.md"
    return paths


def site_transcripts():
    # 保留 transcript_paths(mtime) 的单栏目语义，樊登 EPUB 和校对工具仍使用原集合。
    paths = transcript_paths(CATALOG.stat().st_mtime_ns)
    extra = transcript_paths(FEIFAN_CATALOG.stat().st_mtime_ns, FEIFAN_CATALOG, FEIFAN_ROOT)
    if not paths.keys().isdisjoint(extra):
        raise ValueError("两个栏目的书籍编号重复")
    return {**paths, **extra}


def available(path):
    try:
        return path.is_file() and path.stat().st_size > 0 and path.resolve(strict=True) == path
    except (OSError, RuntimeError):
        return False


def preview_path(book_id, path):
    title = path.stem.removesuffix("解读稿")
    return PREVIEW_ROOT / f"{book_id}-{title}思维导图.png"


# 私有导图路径与可发布书单分开存放。
MAP_INDEX = PROJECT / "本机导图索引.json"


@lru_cache(maxsize=2)
def _indexed_maps(revision):
    return json.loads(MAP_INDEX.read_text(encoding="utf-8"))


def current_maps():
    try:
        return _indexed_maps(MAP_INDEX.stat().st_mtime_ns)
    except FileNotFoundError:
        return {}


def local_map(book_id, index):
    try:
        path = Path(current_maps()[book_id][index]).resolve(strict=True)
        if (path.is_relative_to(MAP_ROOT) and path.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}
                and available(path)):
            return path
    except (KeyError, IndexError, OSError, RuntimeError):
        pass
    return None


def map_panel(book_id, path):
    """复用书卡的原图地址。官网节选单独标记，不混入完整导图库。"""
    urls = [f"/mind-map/{book_id}/{i}" for i in range(len(current_maps().get(book_id, [])))
            if local_map(book_id, i)]
    preview = not urls
    if preview:
        if path is None or not available(preview_path(book_id, path)):
            return ""
        urls.append(f"/transcripts/{book_id}/preview.png")
    name = "思维导图" + (" · 帆书预览" if preview else "")
    badge = "<small>帆书预览</small>" if preview else ""
    label = path.stem.removesuffix("解读稿") if path else "《" + find_book(book_id)["title"] + "》"
    title = html.escape(label) + name
    images = []
    for i, url in enumerate(urls, 1):
        alt = title + (f"（{i}/{len(urls)}）" if len(urls) > 1 else "")
        images.append(
            f'<a href="{url}" target="_blank" rel="noopener noreferrer" title="放大查看{alt}">'
            f'<img src="{url}" alt="{alt}" loading="lazy" decoding="async"></a>'
        )
    content = '<div class="map-scroll" tabindex="0" role="region" aria-label="导图内容">' + "".join(images) + '</div>'
    return (
        f'<aside class="map-panel" aria-label="{name}">'
        f'<div class="map-heading"><b>思维导图{badge}</b>'
        f'<a href="{urls[0]}" target="_blank" rel="noopener noreferrer">放大 ↗</a></div>{content}</aside>'
        f'<details class="mobile-map"><summary>{name}</summary>{content}</details>'
    )


def with_word_count(body):
    """只统计正文可见文字。此时已去除会员提示，尚未插入导图标题。"""
    header, end, article = body.partition("</p>")
    match = re.search(r"(主讲人　.+?)　｜　([^<｜\n]+上新)(?:　｜　([^<｜\n]+分钟))?$", header)
    if not end or not match:
        return body
    text = html.unescape(re.sub(r"<[^>]+>", "", article))
    # 汉字逐字计，连续的英文字母和数字（例如 3R）计一个，忽略空白和标点。
    count = len(re.findall(r"[A-Za-z0-9Ａ-Ｚａ-ｚ０-９]+|[^\W_]", text))
    speaker, date, duration = match.groups()
    line = (f'<span class="meta-line"><span>{speaker}</span><span>{date}</span>'
            f'<span class="reading-info"><span class="word-count">全文 {count:,} 字</span>')
    if duration:
        line += f'<span class="read">{duration}</span>'
    return header[:match.start()] + line + "</span></span>" + end + article


def markdown_html(source):
    return subprocess.run(
        [PANDOC, "--sandbox", "-f", "gfm-raw_html", "-t", "html5", "--wrap=none"],
        # 牛顿公式中的星号表示乘法，避免 Markdown 把两个星号间的 m1 排成斜体。
        input=source.replace(b"G*m1*m2", rb"G\*m1\*m2"),
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True, timeout=10,
    ).stdout.decode("utf-8")


def render_transcript(path, source, book_id=None, *, detail=None, audio=False):
    try:
        body = markdown_html(source)
    except (OSError, subprocess.SubprocessError):
        body = "<pre>" + html.escape(source.decode("utf-8")) + "</pre>"
    body = re.sub(
        r"<blockquote>\s*<p>以下为《[^<>\n]+》音视频演讲实录的部分内容，成为樊登讲书VIP即可获得全部内容。</p>\s*</blockquote>\n?",
        "", body, count=1,
    )
    body = body.replace("<table>", '<div class="wide"><table>').replace("</table>", "</table></div>")
    body = re.sub(r"<p>(（单位：[^<>]+）)</p>", r'<p class="units">\1</p>', body)
    body = with_word_count(body)
    # 按栏目和书籍编号分开，避免两位讲书人讲同名书时串用导图、排版和附件。
    feifan = path.parent == FEIFAN_ROOT
    outline = None
    if feifan:
        layout = PROJECT / "解读稿排版" / "非凡精读馆" / f"{book_id}.json.gz"
        outline = PROJECT / "导图目录" / "非凡精读馆" / f"{book_id}.json"
    else:
        layout = PROJECT / "解读稿排版" / path.with_suffix(".json.gz").name
    if layout.is_file():
        body = with_phone_layout(body, layout)
    elif not feifan:
        body = with_underlines(body, PROJECT / "解读稿划线" / path.with_suffix(".json").name)
    # 导图定位以分段后的正文为准，不影响原屏排版。
    links, body = with_navigation(path.stem, body, outline)
    if feifan:
        # 保留原稿独有的章名，同时避免把原稿序号与导图编号并排显示成两套目录。
        body = re.sub(r'<(h[23])(?![^>]*class="map-title")([^>]*)>', r'<\1 class="source-title"\2>', body)
    # 导出电子书时仍使用原书稿标题和正文，播放器只出现在网页里。
    title = path.stem
    if detail:
        title = f'《{detail["title"]}》详情页'
        body = re.sub(r"(<h1\b[^>]*>).*?</h1>", lambda m: m[1] + html.escape(title) + "</h1>",
                      body, count=1, flags=re.S)
    return render_page(title, body, book_id, path, links, audio)


def render_page(title, body, book_id, path, links, audio):
    template = Template((PROJECT / "解读稿模板.html").read_text(encoding="utf-8"))
    panel = ""
    if audio:
        mp3, meta, cover = audio
        player = Template((PROJECT / "播放器.html").read_text(encoding="utf-8"))
        panel = player.substitute(book_id=book_id, title=html.escape(meta["title"]),
                                  speaker=html.escape(meta.get("speakerName") or ""),
                                  cover=f"/audio/{book_id}/cover" if cover else "/favicon-dan.png")
        if path:
            marked, texts = mark_paragraphs(body)
            if texts:
                try:
                    token = timing_job(book_id, mp3, texts)
                    panel = panel.replace('<aside ', f'<aside data-sync="/audio/{book_id}/sync/{token}" ', 1)
                    body = marked
                except OSError:
                    pass  # 磁盘不可写时仍可听音频和看原文。
    return template.substitute(
        title=html.escape(title), links=links, body=body, reader_script=READER_SCRIPT,
        layout=' class="summary-only"' if path is None else "",
        map_panel=map_panel(book_id, path) if book_id else "", audio_panel=panel,
        source_link='<a href="source.md">查看 Markdown 原文</a>' if path else "",
    ).encode("utf-8")


@lru_cache(maxsize=2)
def _books(revisions):
    return {str(book["bookId"]): book for name in CATALOGS
            for page in json.loads((PROJECT / f"{name}.json").read_bytes()) for book in page}


def find_book(book_id):
    return _books(tuple((PROJECT / f"{name}.json").stat().st_mtime_ns for name in CATALOGS)).get(book_id)


def render_detail(book_id, path):
    book = find_book(book_id)
    audio = local_audio(book_id, book)
    if not book:
        if not audio:
            raise KeyError(book_id)
        book = audio[1]
    if path and available(path):
        return render_transcript(path, path.read_bytes(), book_id, detail=book, audio=audio)
    # 无文稿时照常展示书目信息和真实可用的导图、音频，不创建空目录和原文链接。
    title = f'《{book["title"]}》详情页'
    meta = [CATALOGS[book["businessType"] - 1]]
    if book.get("speakerName"):
        meta.append("主讲人　" + html.escape(book["speakerName"]))
    if book.get("publishTime"):
        day = datetime.fromtimestamp(book["publishTime"] / 1000, timezone(timedelta(hours=8)))
        meta.append(day.strftime("%Y.%m.%d 上新"))
    body = f'<h1>{html.escape(title)}</h1><p>{"　｜　".join(meta)}</p>'
    if book.get("summary"):
        body += '<p class="intro">' + html.escape(book["summary"]) + '</p>'
    return render_page(title, body, book_id, None, "", audio)


class PreviewHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PROJECT, **kwargs)

    def do_HEAD(self):
        if urlsplit(self.path).path.startswith(("/audio/", "/details/", "/transcripts/")):
            return self.do_GET()
        return super().do_HEAD()

    def do_GET(self):
        route_path = urlsplit(self.path).path
        if route_path.startswith("/audio/"):
            return self.audio(route_path)
        if route_path == "/transcripts.json" or route_path.startswith(("/transcripts/", "/details/")):
            return self.transcript(unquote(route_path))
        if not route_path.startswith("/mind-map/"):
            return super().do_GET()
        route = re.fullmatch(r"/mind-map/([0-9]{1,20})/([0-9]{1,4})", route_path)
        if not route:
            return self.send_error(404)
        try:
            book, index = route.groups()
            path = local_map(book, int(index))
            if not path:
                return self.send_error(404)
            image = path.open("rb")
        except OSError:
            return self.send_error(404, "Local mind map not found")
        with image:
            self.send_response(200)
            self.send_header("Content-Type", mimetypes.guess_type(path.name)[0])
            self.send_header("Content-Length", str(path.stat().st_size))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            shutil.copyfileobj(image, self.wfile)

    def do_POST(self):
        # 只有同源详情页可提交定位请求，不接受外部路径、正文或音频。
        url = urlsplit(self.path)
        match = re.fullmatch(r"/audio/([0-9]{1,20})/sync/([0-9a-f]{24})", url.path)
        if not match or self.headers.get("X-Local-Reader") != "1":
            return self.send_error(404)
        try:
            args = parse_qs(url.query)
            at = min(86400, max(0, float(args["at"][0]))) if "at" in args else None
            paragraph = int(args["p"][0]) if "p" in args else None
            status = timing_request(*match.groups(), at, paragraph, active=True)
            return self.send_content("application/json", json.dumps(status).encode())
        except (ValueError, OSError):
            return self.send_error(404, "Local timing data unavailable")

    def audio(self, route):
        match = re.fullmatch(r"/audio/([0-9]{1,20})(\.mp3|/cover)", route)
        if not match:
            return self.send_error(404)
        track = local_audio(match[1], find_book(match[1]))
        if not track:
            return self.send_error(404, "Local MP3 not found")
        try:
            source = track[0].open("rb")
        except OSError:
            return self.send_error(404, "Local MP3 not found")
        with source:
            if match[2] == "/cover":
                if not track[2]:
                    return self.send_error(404)
                mime, offset, length = track[2]
                source.seek(offset)
                return self.send_content(mime, source.read(length))
            stream_mp3(self, source)

    def transcript(self, route):
        try:
            paths = site_transcripts()
            if route == "/transcripts.json":
                ids = [key for key, path in paths.items() if available(path)]
                return self.send_content("application/json", json.dumps(ids).encode("utf-8"))
            match = re.fullmatch(r"/(?:details|transcripts)/([0-9]{1,20})/(source\.md|preview\.png|附件/\1/([0-9]{1,6}\.(?:png|webp)))?", route)
            if not match:
                return self.send_error(404)
            book_id, item, image = match.groups()
            if not item:
                if route.startswith("/transcripts/") and not available(paths[book_id]):
                    return self.send_error(404, "Transcript not found")
                return self.send_content("text/html; charset=utf-8", render_detail(book_id, paths.get(book_id)))
            path = paths[book_id]
            if not available(path):
                return self.send_error(404, "Transcript not found")
            if image or item == "preview.png":
                attachment = path.parent / "附件" / book_id / image if image else preview_path(book_id, path)
                if not available(attachment):
                    return self.send_error(404, "Attachment not found")
                return self.send_content("image/webp" if attachment.suffix == ".webp" else "image/png", attachment.read_bytes())
            return self.send_content("text/plain; charset=utf-8", path.read_bytes())
        except (KeyError, OSError, ValueError):
            return self.send_error(404, "Local transcript not found")

    def send_content(self, content_type, data):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        policy = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'"
        if content_type.startswith("text/html"):
            policy += f"; script-src 'sha256-{READER_HASH}'; media-src 'self'; connect-src 'self'"
        self.send_header("Content-Security-Policy", policy)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)


if __name__ == "__main__":
    current_maps()
    with ThreadingHTTPServer(("127.0.0.1", 18765), PreviewHandler) as server:
        print("http://127.0.0.1:18765/", flush=True)
        server.serve_forever()
