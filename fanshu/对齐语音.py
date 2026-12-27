"""本地中文语音识别与原稿对齐。只保存原稿位置和秒数，不输出转写稿、音频或书封。"""
import bisect
import fcntl
import functools
import json
import math
import os
import re
import subprocess
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path
from 音文定位 import ROOT, publish, revision
from 本地音频 import AUDIO_ROOT

os.environ['OPENBLAS_NUM_THREADS']='1'
os.environ['OMP_NUM_THREADS']='1'
import numpy as np
from pypinyin import lazy_pinyin
from rapidfuzz import fuzz
from rapidfuzz.distance import Levenshtein

FF=Path.home()/'.local/bin/ffmpeg'
# 小段优先定位用户正在听的部分。前后各留 2 秒避免句首被截断。
BLOCK=22

@functools.lru_cache(maxsize=1)
def recognizer():
    import sherpa_onnx
    return sherpa_onnx.OnlineRecognizer.from_zipformer2_ctc(
        tokens=str(ROOT/'model/tokens.txt'), model=str(ROOT/'model/model.int8.onnx'), num_threads=1)

def recognize(path, i):
    start=max(0,i*BLOCK-2)
    data=subprocess.check_output([str(FF),'-nostdin','-v','error','-threads','1','-ss',str(start),
        '-i',str(path),'-map','0:a:0','-vn','-t',str((i+1)*BLOCK+2-start),'-ar','16000','-ac','1',
        '-threads','1','-f','f32le','-'],timeout=25)
    model=recognizer()
    stream=model.create_stream()
    stream.accept_waveform(16000,np.frombuffer(data,dtype='<f4'))
    stream.input_finished()
    while model.is_ready(stream):
        model.decode_stream(stream)
    times=[t for tk,t in zip(model.tokens(stream),model.timestamps(stream)) if tk.startswith('▁')]
    return start,model.get_result(stream),times

@functools.lru_cache(maxsize=16384)
def syllable(ch):
    if ch.isdigit() and ch in '0123456789':
        ch='零一二三四五六七八九'[int(ch)]
    return lazy_pinyin(ch)[0] if '\u3400' <= ch <= '\u9fff' else ch.lower()

class Alignment:
    def __init__(self, texts, duration):
        self.alphabet={}
        self.duration=duration
        # 不让书面脚注打断两侧实际口述内容的匹配；保留原段落编号。
        self.notes={i for i,s in enumerate(texts) if re.match(r'^[*＊]\s*(数据来源|资料来源|图片来源|风险提示|来源|注)[：:]',s)}
        groups=[re.findall(r'[a-zA-Z]+|[0-9]|[\u3400-\u9fff]',s) if i not in self.notes else []
                for i,s in enumerate(texts)]
        self.lengths=[max(1,len(chars)) for chars in groups]
        self.begins=np.cumsum([0]+self.lengths[:-1]).tolist()
        self.ref=''.join(self.phonetic(chars) or '?' for chars in groups)
        self.grams=defaultdict(list)
        for i in range(len(self.ref)-3):
            self.grams[self.ref[i:i+4]].append(i)

    def phonetic(self, chars):
        return ''.join(self.alphabet.setdefault(syllable(ch),chr(4096+len(self.alphabet))) for ch in chars)

    def match(self, start, text, times):
        # 识别结果与原文允许同音字、增删句和不同数字写法。在全文中找连续同音片段，再对局部做编辑距离匹配。
        chars=re.sub(r'\s+','',text.replace('<unk>','?'))
        spoken=self.phonetic(chars)
        if len(spoken)<7 or len(times)<6:
            return []
        if len(times)!=len(spoken):
            times=np.interp(np.linspace(0,len(times)-1,len(spoken)),np.arange(len(times)),times).tolist()
        offsets=Counter()
        for j in range(len(spoken)-3):
            for k in self.grams.get(spoken[j:j+4],()):
                offsets[k-j]+=1
        expected=round(len(self.ref)*start/self.duration)
        candidates=[x for x,n in offsets.most_common(5) if abs(x-expected)<max(900,len(self.ref)*.24)]
        loc=candidates[0] if candidates else expected
        radius=110 if candidates else max(500,len(self.ref)//10)
        left=max(0,loc-radius)
        window=self.ref[left:loc+len(spoken)+radius]
        hit=fuzz.partial_ratio_alignment(spoken,window,score_cutoff=49)
        if not hit:return []
        left+=hit.dest_start
        mapped=[]
        for op in Levenshtein.opcodes(spoken,window[hit.dest_start:hit.dest_end]):
            if op.tag!='equal' or op.src_end-op.src_start<2:continue
            for j in range(op.src_start,op.src_end):
                if j==0 and start>0:continue
                mapped.append((left+op.dest_start+j-op.src_start,round(start+times[j],3)))
        return mapped

    def times(self, pieces):
        # 最长单调子序列去除重复句误配和分块重叠处的回跳。
        raw=defaultdict(list)
        for piece in pieces:
            for i,t in piece:
                if 0<=t<=self.duration:raw[i].append(t)
        pts=sorted((i,sorted(vals)[len(vals)//2]) for i,vals in raw.items())
        tails=[];ends=[];prev=[]
        for n,(_,t) in enumerate(pts):
            pos=bisect.bisect_left(tails,t)
            prev.append(ends[pos-1] if pos else -1)
            if pos==len(tails):
                tails.append(t);ends.append(n)
            else:tails[pos]=t;ends[pos]=n
        idx=ends[-1] if ends else -1
        pairs=[]
        while idx>=0:
            pairs.append(pts[idx]);idx=prev[idx]
        pairs.reverse()
        speed=self.duration/max(1,len(self.ref))
        x=[i for i,t in pairs];y=[t for i,t in pairs]
        if not x or x[0]>0:
            initial=min(9, max(0,y[0]-speed*x[0])) if x else 9
            x.insert(0,0);y.insert(0,initial)
        x.append(len(self.ref));y.append(max(y[-1],self.duration-11))
        values=np.interp(self.begins,x,y)
        strong=[]
        skipped=set(self.notes)
        for j,pos in enumerate(self.begins):
            k=bisect.bisect_left(x,pos)
            if not k and pos not in raw:
                k+=1  # 插值用的起点并非语音识别结果。
            end=bisect.bisect_left(x,pos+self.lengths[j])
            if end<=k and k and y[k]-y[k-1]<1.65 and x[k]-x[k-1]>=3:
                skipped.add(j)  # 两处紧邻的发音之间夹着未读的文字标题。
            # 优先用本段开头匹配的语音，避免把段间停顿分摊给第一句。
            if k<end and x[k]-pos<min(9,self.lengths[j]):
                values[j]=max(y[k-1] if k else 0,y[k]-min(.25,speed)*(x[k]-pos))
                strong.append(j)
        values=np.clip(values-.16,0,self.duration-.1)
        for j in range(1,len(values)):
            values[j]=max(values[j-1]+.05,values[j])
        return [round(float(t),2) for t in values],strong,len(pairs),sorted(skipped)

def build(folder,seed=None):
    job=json.loads((folder/'job.json').read_bytes())
    path=Path(job['file'])
    if path.resolve(strict=True)!=path or path.parent!=AUDIO_ROOT:
        raise ValueError('音频路径不符')
    if revision(path,job['texts'])!=job['token']:return
    # 锁内再检查一次，避免最后一次轮询刚好落在上一任务完成的瞬间。
    if not seed and (folder/'times.json').is_file():
        saved=json.loads((folder/'times.json').read_bytes())
        if saved.get('done') and len(saved['times'])==len(job['texts']):
            return saved
    duration=float(subprocess.check_output([str(FF.with_name('ffprobe')),'-v','error','-of','csv=p=0',
                                            '-show_entries','format=duration',str(path)],timeout=20))
    align=Alignment(job['texts'],duration)
    count=math.ceil(duration/BLOCK)
    parts={}
    cache=folder/'partial.json'
    if cache.is_file():parts={int(k):v for k,v in json.loads(cache.read_bytes()).items()}
    def save():
        values,verified,matches,skipped=align.times(parts.values())
        done=len(parts)==count
        data=dict(times=values,matched=verified,skipped=skipped,progress=round(100*len(parts)/count,1),
                  done=done,duration=round(duration,2),anchors=matches)
        if done:
            data['coverage']=round(matches/len(align.ref),3)
        if not done:publish(cache,parts)
        publish(folder/'times.json',data)
        if done:cache.unlink(missing_ok=True)
        return data
    if seed:
        for file in sorted(seed.glob('[0-9]*.json')):
            parts[int(file.stem)]=align.match(*json.loads(file.read_bytes()))
        count=math.ceil(duration/48)
        assert len(parts)==count and set(parts)==set(range(count))
        return save()
    status=save()
    if status['done']:return
    focus=folder/'focus.json'
    # 只为仍在查看或播放的详情页工作，失去心跳后退出。再次打开时从已有进度继续。
    while len(parts)<count and time.time()-(folder/'active').stat().st_mtime < 32:
        target=0
        wanted=None
        if focus.is_file():
            f=json.loads(focus.read_bytes())
            wanted=f.get('paragraph')
            if wanted is not None and 0<=wanted<len(status['times']):
                target=status['times'][wanted]
            else:
                target=f.get('at') or 0
        pos=min(count-1,max(0,int(target/BLOCK)))
        # 点段首时由估算时间向前后交替搜索，播放时优先往后处理。
        choices=[pos]
        if wanted is not None:
            direction=-1 if target%BLOCK<BLOCK/2 else 1
            for n in range(1,count):
                choices.extend((pos+n*direction,pos-n*direction))
        else:
            choices.extend([pos-1,pos+1,0,count-1])
            choices.extend(range(pos+2,count))
            choices.extend(range(pos-2,-1,-1))
        i=next(v for v in choices if 0<=v<count and v not in parts)
        parts[i]=align.match(*recognize(path,i))
        status=save()

if __name__=='__main__':
    folder=Path(sys.argv[1])
    print('pid',os.getpid(),time.ctime(),folder.parent.name)
    with (folder/'lock').open('a') as handle:
        fcntl.flock(handle,fcntl.LOCK_EX|fcntl.LOCK_NB)
        build(folder)
    print('finished',time.ctime())
