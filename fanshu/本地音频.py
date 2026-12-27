"""只读非凡精读成品。仅从栏目下的音频目录读取已校验的文件，临时和待检查子目录均不进入。"""
import os
import re
import stat
import unicodedata
from functools import lru_cache
from pathlib import Path

AUDIO_ROOT = Path.home() / "Downloads" / "帆书" / "非凡精读馆" / "音频"


def filename_title(text):
    # 与开放平台版的 macOS 文件名替换规则一致。
    text = unicodedata.normalize("NFC", text.strip()).replace(": ", "：")
    return text.translate(str.maketrans("\n/|:'\t", "  -：’ "))


def tag_length(data):
    if len(data) != 4 or max(data) > 127:
        raise ValueError("无效 ID3 长度")
    return sum(n << (7 * i) for i, n in enumerate(reversed(data)))


@lru_cache(maxsize=1200)
def inspect_mp3(path, size, inode, modified):
    """读取下载器写入的 ID3v2 标签和首帧。只缓存文字，不缓存音频或图片。"""
    tags = {}
    with path.open("rb") as f:
        header = f.read(10)
        if header[:4] not in (b"ID3\x03", b"ID3\x04") or len(header) != 10:
            return None
        end = 10 + tag_length(header[6:])
        if end > size - 64 or end > 16 * 1024 * 1024:
            return None
        while f.tell() + 10 <= end:
            frame = f.read(10)
            if len(frame) < 10 or not frame[0]:
                break
            kind = frame[:4]
            length = tag_length(frame[4:8]) if header[3] == 4 else int.from_bytes(frame[4:8], "big")
            start = f.tell()
            if start + length > end:
                return None
            if kind in (b"TIT2", b"TPE1", b"TALB") and 1 < length <= 4096:
                raw = f.read(length)
                if raw and raw[0] < 4:
                    charset = ("latin1", "utf-16", "utf-16-be", "utf-8")[raw[0]]
                    tags[kind] = raw[1:].decode(charset).rstrip("\0").strip()
            elif kind == b'APIC':
                # 有的 PNG 封面在标签内标成了 JPEG，按真实文件头处理。
                prefix = f.read(min(length, 2048))
                for magic, mime in ((b'\x89PNG\r\n\x1a\n','image/png'),(b'\xff\xd8\xff','image/jpeg')):
                    pos = prefix.find(magic)
                    if pos >= 0:
                        tags['cover'] = (mime, start + pos, length - pos)
                        break
            f.seek(start + length)
        if header[3] == 4 and header[5] & 16:
            end += 10
        f.seek(end)
        data = f.read(64)
    if len(data) < 64 or data[0] != 255 or data[1] & 0xe0 != 0xe0:
        return None
    # Info/Xing 的字节数不含 ID3。排除只有文件头或拷贝尚未结束的文件。
    for offset in (13, 15, 21, 23, 36, 38):
        if data[offset:offset + 4] in (b"Info", b"Xing"):
            flags = data[offset + 7]
            pos = offset + (12 if flags & 1 else 8)
            if flags & 2 and int.from_bytes(data[pos:pos + 4], "big") > size - end:
                return None
            break
    return tags


def local_audio(book_id, book):
    """只读与指定书籍同编号的一份成品，同时核对文件名、书单和内嵌标题。"""
    if book and book.get("businessType") != 2:
        return None
    try:
        if AUDIO_ROOT.resolve(strict=True) != AUDIO_ROOT:
            return None
        pattern = re.compile(re.escape(book_id) + r"\.(.+)\.mp3", re.I)
        files = [p for p in AUDIO_ROOT.iterdir() if pattern.fullmatch(p.name)
                 and stat.S_ISREG(p.lstat().st_mode)]
        if len(files) != 1:
            return None
        path = files[0]
        st = path.lstat()
        tags = inspect_mp3(path, st.st_size, st.st_ino, st.st_mtime_ns)
        if not tags or tags.get(b"TALB") != "非凡精读":
            return None
        title = tags.get(b"TIT2", "")
        if not title or filename_title(pattern.fullmatch(path.name)[1]) != filename_title(title):
            return None
        if book and filename_title(book["title"]) != filename_title(title):
            return None
        # 书单更新前，新书仍可通过编号打开详情，不猜测其他书卡。
        return path, {"title": title, "speakerName": tags.get(b"TPE1"), "businessType": 2}, tags.get("cover")
    except (OSError, ValueError, RuntimeError):
        return None


def stream_mp3(handler, source):
    """浏览器播放和跳转使用单段 Range。支持从指定字节开始、指定区间和末尾区间。"""
    size = os.fstat(source.fileno()).st_size
    start, end = 0, size - 1
    requested = handler.headers.get("Range")
    if requested:
        match = re.fullmatch(r"bytes=([0-9]{0,20})-([0-9]{0,20})", requested.strip(), re.I)
        if not match or not any(match.groups()):
            start = size
        elif match[1]:
            start = int(match[1])
            if match[2]:
                end = min(end, int(match[2]))
        else:
            start = max(0, size - int(match[2]))
        if start > end:
            handler.send_response(416)
            handler.send_header("Content-Range", f"bytes */{size}")
            handler.send_header("Content-Length", "0")
            handler.end_headers()
            return
    remaining = end - start + 1
    handler.send_response(206 if requested else 200)
    handler.send_header("Content-Type", "audio/mpeg")
    handler.send_header("Accept-Ranges", "bytes")
    if requested:
        handler.send_header("Content-Range", f"bytes {start}-{end}/{size}")
    handler.send_header("Content-Length", str(remaining))
    handler.send_header("Cache-Control", "private, no-store")
    handler.send_header("Cross-Origin-Resource-Policy", "same-origin")
    handler.send_header("X-Content-Type-Options", "nosniff")
    handler.end_headers()
    if handler.command == "HEAD":
        return
    source.seek(start)
    try:
        while remaining:
            chunk = source.read(min(128 * 1024, remaining))
            if not chunk:
                break
            handler.wfile.write(chunk)
            remaining -= len(chunk)
    except (BrokenPipeError, ConnectionResetError):
        pass  # 拖动进度条或关闭页面时浏览器会主动中止上一次请求。
