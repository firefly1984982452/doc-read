import {readFileSync, writeFileSync, renameSync} from 'node:fs';

const files=['樊登讲书','非凡精读馆','李蕾讲经典','专题分类'];
const path=name=>new URL(name,import.meta.url);
const read=name=>JSON.parse(readFileSync(path(name+'.json'),'utf8'));
const verified=read('豆瓣核验');
const fallback=Object.fromEntries(Object.entries(read('豆瓣参考版本')).filter(([id])=>!Object.hasOwn(verified,id)));
const entries={...fallback,...verified};
const used=new Set();
const all=new Set();
const outputs=files.map(name=>{
  const data=read(name);
  const pages=name==='专题分类'?Object.values(data).flatMap(entries=>entries.flatMap(entry=>entry.pages)):data;
  for(const book of pages.flat()){
    if(Object.hasOwn(book,'mindMapPath')||Object.hasOwn(book,'mindMapPaths')){
      throw Error('检测到本机导图字段，先从公开书单中移除这些字段。');
    }
    const entry=entries[book.bookId];
    all.add(book.bookId);
    if(entry){
      if(entry.title!==book.title||!/^\d+$/.test(entry.subjectId)||(entry.rating!==null&&(!Number.isFinite(entry.rating)||entry.rating<0||entry.rating>10)))throw Error(`核验记录无效：${book.bookId} ${book.title}`);
      used.add(String(book.bookId));
    }
    if(fallback[book.bookId])book.doubanMatch='most_rated';
    else delete book.doubanMatch;
    book.doubanRating=entry?.rating??null;
    book.doubanUrl=entry?`https://book.douban.com/subject/${entry.subjectId}/`:null;
  }
  return [name,JSON.stringify(data)+'\n'];
});
if(used.size!==Object.keys(entries).length)throw Error('核验表存在未关联的书目');
for(const [name,value] of outputs){
  const temp=path(name+'.json.tmp');
  writeFileSync(temp,value,{flag:'wx',mode:0o600});
  renameSync(temp,path(name+'.json'));
}
const scored=Object.values(verified).filter(entry=>Number.isFinite(entry.rating)).length;
console.log(`书目 ${all.size} 条，已核实评分 ${scored} 条，已确认同版但暂无评分 ${Object.keys(verified).length-scored} 条，按评价人数填入参考版本 ${Object.keys(fallback).length} 条，尚未填入 ${all.size-used.size} 条。`);
