"""把帆书离线双视图 HTML 中已校对的文字同步到共用的本地阅读页。"""
import argparse
import base64
from datetime import datetime, timedelta, timezone
import gzip
from hashlib import sha256
import html
import itertools
import json
import os
from pathlib import Path
import re
import tempfile

import 本地预览 as site
import 原屏排版 as layout
from 阅读定位 import paragraphs

BLOCK = re.compile(r'<(p|h2|h3|figure) id="t(\d+)"(?: class="([^"]*)")?>(.*?)</\1>', re.S)
TOKEN = re.compile(r'<[^>]+>|[^<]+')
STYLE = {'<strong>':'bold', '<em>':'italic', '<span class="dash">':'dash',
         '<span class="pale">':153, '<span class="quote-credit">':None, '<mark>':None,
         '<mark class="inline-mark">':'inline-mark', '<u>':'solid','<span class="phone-blue">':255}
PREFIX = re.compile(r'^(?:[一二三四五六七八九十]+、|（[0-9]+）|[0-9]+[.． ]+)\s*')

def check(ok, detail):
    if not ok:
        raise ValueError(detail)

def encode(value):
    return (json.dumps(value, ensure_ascii=False, separators=(',', ':'))+'\n').encode()

def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.is_symlink() or path.parent.resolve() != path.parent:
        raise ValueError(f'文件位置不符 {path}')
    if path.exists() and path.read_bytes()==data:
        return
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as tmp:
        tmp.write(data)
    try:
        os.replace(tmp.name, path)
        check(path.read_bytes()==data, path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)

def escape(text):
    # GFM 中可能被解读为链接、代码、脚注或块标记的字符。
    return re.sub(r'([\\`*_\[\]<>~#])',r'\\\1',text.replace('&','&amp;'))

def paragraph(value, classes):
    stack=[]
    chars=[]
    active=[]
    base=[153] if 'pale' in classes.split() else []
    for token in TOKEN.findall(value):
        if token in STYLE:
            stack.append((re.match(r'<(\w+)',token)[1],STYLE[token]))
        elif token=='<br>':
            chars.append(('\n',frozenset()))
        elif token.startswith('</'):
            check(stack and stack.pop()[0]==token[2:-1],token)
        else:
            check(not token.startswith('<'),token[:60])
            marks=frozenset(base+[kind for tag,kind in stack if kind])
            chars.extend((c,marks) for c in html.unescape(token))
    check(not stack,'格式未闭合')
    breaks=[]
    text=''
    for c,styles in chars:
        if c=='\n':
            breaks.append([len(text),1])
        elif not c.isspace():
            text+=c
            active.append(styles)
    check(text,'正文为空')
    ranges=[]
    for kind in ['bold','dash',153,'italic','inline-mark','solid',255]:
        for enabled,positions in itertools.groupby(range(len(text)),lambda i:kind in active[i]):
            if enabled:
                indices=list(positions)
                ranges.append([indices[0],indices[-1]+1,kind])
    record=[layout.fingerprint(text)]
    if ranges or breaks:
        record.extend([text,ranges,breaks])
    markdown=''
    for style,part in itertools.groupby(chars,lambda row:('bold' in row[1], 'italic' in row[1])):
        part=''.join(c for c,_ in part)
        stars='*'*(2*style[0]+style[1])
        if stars and part.strip():
            left=len(part)-len(part.lstrip())
            markdown+=part[:left]+stars+escape(part.strip())+stars+part[len(part.rstrip()):]
        else:
            markdown+=escape(part)
    return (record, text, markdown.replace('\n','  \n'),escape(''.join(c for c,_ in chars)).replace('\n','  \n'))

def prepare(book, content):
    bid=str(book['bookId'])
    head=content.split('<article>',1)[1].split('<div id="paper"',1)[0]
    title=html.unescape(re.search('<h1>(.*?)</h1>',head)[1])
    check(title=='《'+book['title']+'》' and ('dushu365.com/book/'+bid+'"') in content, '书名或编号不符')
    speaker=html.unescape(re.search('主讲　([^<]+)',head)[1])
    day=datetime.fromtimestamp(book['publishTime']/1000,timezone(timedelta(hours=8)))
    check(book['speakerName']==speaker and day.strftime('%Y.%m.%d')+' 上新' in head,'讲书人或日期不符')
    number=re.search('第 [0-9]+ 本',head)
    number=number[0] if number else None
    meta='帆书 · 非凡精读馆'+(' · '+number if number else '')
    body=content.split('<div id="copy" hidden>',1)[1].split('</div>',1)[0]
    check(BLOCK.sub('',body).strip()=='','存在未处理的正文结构')
    blocks=list(BLOCK.findall(body))
    # 个别分集在时长前另有一段接续提示。提示保留在正文，时长只用于文稿资料。
    time_at=1 if len(blocks)>1 and 'time' not in blocks[0][2] and 'time' in blocks[1][2] else 0
    # 有些旧稿原屏没有时长。仅允许把明确标注了推算口径的时长放进阅读资料栏。
    check(len(blocks)>2 and 'time' in blocks[time_at][2] and re.fullmatch(r'(?:(?:读完本文约(?:需要?)?|读完本文需要|读完(?:全文|本书)约需|本文读完约需要)[0-9]+分钟|按每分钟300字估算，约[0-9]+分钟)',blocks[time_at][3]),'请核对首屏阅读时长')
    header=f'# {title}解读稿\n\n{meta}  \n主讲人　{speaker}　｜　{day.year} 年 {day.month} 月 {day.day} 日上新　｜　{blocks[time_at][3]}'
    images={}
    rows=[]
    values=[header]
    plain={}
    headings=[]
    for i,(tag,index,classes,value) in enumerate(blocks):
        check(i==int(index),'正文顺序异常')
        if i==time_at:
            continue
        if tag=='figure':
            data=re.fullmatch(r'<img [^>]*src="data:image/webp;base64,([A-Za-z0-9+/=]+)">',value)
            check(data,'请核对插图')
            raw=base64.b64decode(data[1],validate=True)
            check(raw[:4]==b'RIFF' and raw[8:12]==b'WEBP','插图格式不符')
            # 补入或转写原屏里的图时，保留已发放的附件路径。
            asset=re.search(r' data-asset="([0-9]{3})"',value)
            seq=int(asset[1]) if asset else len(images)+1
            name=f'附件/{bid}/{seq:03}.webp'
            check(seq>0 and name not in images,'图文稿附件编号重复或为零')
            images[name]=raw
            image=f'![原稿插图 {len(images)}](./{name})'
            values.append(image)
            continue
        record,text,marked,basic=paragraph(value,classes)
        # 独立的网页链接无需转义其中的下划线。
        if re.fullmatch(r'https?://[^\s<>]+',text):
            marked=basic=text
        prefix={'p':'','h2':'## ','h3':'### '}[tag]
        if 'source-quote' in classes.split():
            check(tag=='p','引文必须独立成段')
            marked='> '+marked.replace('\n','\n> ')
            basic='> '+basic.replace('\n','\n> ')
        if prefix:
            # GFM 的井号标题只占一行。换行位置已记录在原屏排版中，阅读页仍分行显示。
            # 标题末行只有单个汉字时，通常是手机自动折行。继续保留原屏断点，
            # 但 Markdown 中把词接回去，以便全文检索。
            if 'soft-wrap' in classes.split():
                _,_,marked,basic=paragraph(value.replace('<br>',''),classes)
            elif re.search(r'<br>(?:<\w+>)*[一-鿿](?:</\w+>)*$',value):
                left,_,right=value.rpartition('<br>')
                _,_,marked,basic=paragraph(left+right,classes)
            marked=marked.replace('  \n',' ')
            basic=basic.replace('  \n',' ')
            label=PREFIX.sub('',html.unescape(re.sub(r'<[^>]*>','',value)))
            headings.append([1 if tag=='h2' or not headings else 2,label,i])
        else:
            # 手机原稿的数字序号也是正文，避免 GFM 把同段的分行变成自动编号的列表。
            def literal_number(m):
                return m[1] + '\\' + m[2]
            number_start = r'(?m)^([ ]{0,3}[0-9]{1,9})([.)])(?=[ \t]|$)'
            marked = re.sub(number_start, literal_number, marked)
            basic = re.sub(number_start, literal_number, basic)
        values.append(prefix+marked)
        plain[i]=prefix+basic
        rows.append((i,record,text))
    for attempt in range(2):
        md=('\n\n'.join(values)+'\n').encode()
        rendered=site.markdown_html(md)
        parsed=layout.blocks(rendered)
        check(len(parsed)==len(rows),'段落数量与原稿不符')
        changed=[i for m,(i,record,text) in zip(parsed,rows) if layout.compact(m[3])!=text]
        if not changed:
            break
        # 相邻中文标点使个别强调标记无法由 GFM 解析时，由原屏排版记录恢复。
        for i in changed:
            values[i+int(i<time_at)]=plain[i]
    check(not changed,f'正文未通过逐段比对 {changed}')
    records=[r[1] for r in rows]
    article=layout.overlay(rendered,records)
    paras=list(paragraphs(article))
    check(len(paras)==len(rows) and article.count('<img ')==len(images),'文稿与附件数量不符')
    pos={}
    for j,((i,record,text),(_,visible)) in enumerate(zip(rows,paras)):
        check(''.join(visible.split())==text, f'第 {i} 段原屏文字不符')
        pos[i]=(j,visible[:24])
    return md, images, records, pos, headings

def sync_one(book_id, outline=None, *, root=None, project=None, source=None):
    key=str(book_id)
    check(key.isdecimal(),'书籍编号不符')
    root=root or site.FEIFAN_ROOT
    project=project or site.PROJECT
    catalog=project/'非凡精读馆.json'
    books=[b for group in json.loads(catalog.read_bytes()) for b in group if str(b['bookId'])==key]
    check(len(books)==1,'请先把书籍编号同步到非凡精读馆书单 '+key)
    dest=site.transcript_paths(catalog.stat().st_mtime_ns,catalog,root)[key]
    src=source or dest.with_suffix('.html')
    check(src.name==dest.with_suffix('.html').name and site.available(src),'HTML 文件或书籍编号不符')
    content=src.read_bytes()
    origin=sha256(content).hexdigest()
    style=project/'解读稿排版'/'非凡精读馆'/(key+'.json.gz')
    nav=project/'导图目录'/'非凡精读馆'/(key+'.json')
    old=json.loads(gzip.decompress(style.read_bytes())) if style.exists() else {}
    previous=json.loads(nav.read_bytes()) if nav.exists() else {}
    if dest.exists() and sha256(dest.read_bytes()).hexdigest()!=old.get('markdown'):
        raise ValueError(f'文件已单独校订，需先比对原稿再同步 {dest}')
    md,images,records,positions,headings=prepare(books[0],content.decode())
    if outline is not None:
        nodes=[]
        last=0
        for level,title,i in outline:
            check(1<=level<=min(last+1,3) and title.strip() and i in positions,'无效导图定位')
            nodes.append([level,title,*positions[i]])
            last=level
        directory={'nodes':nodes,'kind':'map'}
        # 分集编号等逐书选项只从本机已确认的目录中读取。
        for option in ('starIntro','rootOffset','firstChildOffset'):
            if option in previous:
                directory[option]=previous[option]
    elif previous.get('kind')=='map':
        directory=previous
    else:
        # 后续新稿优先使用经核对的导图节点。整理期间先允许按原文标题跳转。
        if not headings:
            headings=[[1,label[:16]+'…',i] for i,(j,label) in positions.items() if j%18==0]
        directory={'nodes':[[level,title,*positions[i]] for level,title,i in headings],'kind':'article'}
    check(directory['nodes'],'目录为空')
    recipe={'version':1,'bookId':key,'original':origin,'markdown':sha256(md).hexdigest(),'records':records}
    check(sha256(src.read_bytes()).hexdigest()==origin,'同步时原文件有改动')
    for name,data in images.items():
        write(root/name,data)
    write(nav,encode(directory))
    write(style,gzip.compress(encode(recipe),mtime=0))
    # 书单只显示真实存在的 Markdown。待附件、样式、目录齐备再一次移入正式路径。
    write(dest,md)
    print(key,dest.name,len(positions),'段',len(images),'张插图',len(directory['nodes']),'个定位点',flush=True)
    return dest

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('book_id',nargs='+')
    parser.add_argument('--outline',type=Path)
    parser.add_argument('--source',type=Path,help='工作区中已校对的同名 HTML，仅用于一篇文稿')
    args=parser.parse_args()
    if args.source is not None and len(args.book_id)!=1:
        parser.error('--source 只适用于单篇文稿')
    if args.outline and len(args.book_id)!=1:
        parser.error('逐本指定导图目录')
    for key in args.book_id:
        sync_one(key,json.loads(args.outline.read_bytes()) if args.outline else None,source=args.source)
