"""按实际网页段落编址，只在本机播放器请求时生成时间轴。"""
import hashlib
import html
import json
import os
import re
import subprocess
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path.home() / 'Library' / 'Application Support' / '帆书本地书单' / '音文同步'
PYTHON = ROOT / '.venv/bin/python'
WORKER = Path(__file__).resolve().with_name('对齐语音.py')
LOCK = threading.Lock()
CHILDREN = {}
PARAGRAPH = re.compile(r'(<(p|li)\b[^>]*>)(.*?)(</\2>)', re.S)


def publish(file, data):
    with tempfile.NamedTemporaryFile('w', dir=file.parent, encoding='utf-8',delete=False) as tmp:
        json.dump(data, tmp, ensure_ascii=False, separators=(',',':'))
    os.replace(tmp.name,file)


def mark_paragraphs(body):
    # 跳过书名、上新日期、导图标题和仅含图片的段落。格式及原文件保持原样。
    texts = []
    def mark(m):
        raw = html.unescape(re.sub(r'<[^>]*>', '', m[3])).strip()
        if not raw or not re.search(r'[\w]', raw) or 'class="units"' in m[1]:
            return m[0]
        texts.append(raw)
        return m[1][:-1] + f' data-voice="{len(texts)-1}">' + m[3] + m[4]
    head, sep, text = body.partition('</p>')
    return head + sep + PARAGRAPH.sub(mark, text), texts


def revision(path, texts):
    st = path.stat()
    value = [3, path.name, st.st_size, st.st_mtime_ns, texts]
    return hashlib.sha256(json.dumps(value,ensure_ascii=False).encode()).hexdigest()[:24]


def timing_job(book_id, path, texts):
    token = revision(path, texts)
    directory = ROOT/'timelines'/book_id/token
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    job = directory/'job.json'
    if not job.exists():
        publish(job, {'file':str(path), 'token':token, 'texts':texts})
    return token


def reap(key, proc):
    try:
        proc.wait(timeout=1800)
    except subprocess.TimeoutExpired:
        proc.terminate()
        proc.wait()
    finally:
        with LOCK:
            if CHILDREN.get(key) is proc:
                CHILDREN.pop(key, None)


def timing_request(book_id, token, at=None, paragraph=None, active=False):
    """前台以小间隔更新当前需要的位置。只响应已有详情页的版本，不接受文件路径。"""
    if not re.fullmatch(r'[a-f0-9]{24}', token):
        raise ValueError('invalid revision')
    folder = ROOT/'timelines'/book_id/token
    if not (folder/'job.json').is_file():
        raise FileNotFoundError(token)
    try:
        status = json.loads((folder/'times.json').read_bytes())
    except FileNotFoundError:
        status = {'progress':0}
    if active and not status.get('done'):
        with LOCK:
            if at is not None or paragraph is not None:
                publish(folder/'focus.json', {'at':at, 'paragraph':paragraph, 'stamp':time.time()})
            (folder/'active').touch()
            if folder not in CHILDREN and len(CHILDREN) < 2:
                if not PYTHON.is_file():
                    return {'error':True}
                log = folder/'process.log'
                if not log.exists() or time.time()-log.stat().st_mtime>12:
                    with log.open('wb') as out:
                        proc = subprocess.Popen(['/usr/bin/nice','-n','12',str(PYTHON),'-B','-u',str(WORKER),str(folder)],
                                                stdin=subprocess.DEVNULL,stdout=out,stderr=out,cwd=ROOT)
                    CHILDREN[folder] = proc
                    threading.Thread(target=reap,args=(folder,proc),daemon=True).start()
    return status
