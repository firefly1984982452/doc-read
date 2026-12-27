import {readFileSync, readdirSync, realpathSync, statSync, writeFileSync, renameSync} from 'node:fs';
import {homedir} from 'node:os';
import {join, sep} from 'node:path';

const modules=['樊登讲书','非凡精读馆','李蕾讲经典'];
const folders=modules.slice(0,2).map(name=>join(name,'思维导图'));
const source=realpathSync(join(homedir(),'Downloads','帆书'));
const apply=process.argv.includes('--write');
const normalize=title=>title.normalize('NFKC').replace(/[《》〈〉\s]/gu,'');
const file=name=>new URL(name+'.json',import.meta.url);
const read=name=>JSON.parse(readFileSync(file(name),'utf8'));
const key=(type,title)=>JSON.stringify([type,normalize(title)]);
const catalogs=modules.map(read);
const topics=read('专题分类');
const byId=new Map();
const speakerById=new Map();
const byTitle=new Map();
const byMainTitle=new Map();
const maps=new Map();
const unused=[];
const ambiguous=[];

function collect(book){
  const identity=key(book.businessType,book.title);
  const previous=byId.get(book.bookId);
  if(previous&&previous!==identity)throw Error(`书目 ID 对应不同标题或模块：${book.bookId}`);
  byId.set(book.bookId,identity);
  speakerById.set(book.bookId,book.speakerName);
  if(!byTitle.has(identity))byTitle.set(identity,new Set());
  byTitle.get(identity).add(book.bookId);
  const title=normalize(book.title);
  const colon=title.indexOf(':');
  if(colon>0){
    const main=key(book.businessType,title.slice(0,colon));
    if(!byMainTitle.has(main))byMainTitle.set(main,new Set());
    byMainTitle.get(main).add(book.bookId);
  }
}
const records=[...catalogs.flat(2),...Object.values(topics).flatMap(entries=>entries.flatMap(entry=>entry.pages.flat()))];
records.forEach(collect);

for(const [index,folder] of folders.entries()){
  for(const entry of readdirSync(join(source,folder),{withFileTypes:true})){
    if(!entry.isFile())continue;
    const match=/^(?:[^《]+[-－–—]\s*)?《(.+)》思维导图(?:[（(](.+)[）)])?\.(?:png|jpe?g|webp)$/iu.exec(entry.name);
    if(!match||match[2]==='副本')continue;
    const [,title,part]=match;
    const bookPart=part?.replace(/^第(?=\d)/u,'');
    const identity=key(index+1,title);
    let candidates=(bookPart&&byTitle.get(key(index+1,`${title}（${bookPart}）`)))||byTitle.get(identity)||byMainTitle.get(identity);
    // 这期的官方书名为“不能”，同页导图写作“不会”。只匹配已核实的相册文件。
    if(folder===folders[1] && title==='谁说大象不会跳舞' && !part && entry.name.startsWith('郭士纳-') &&
       byId.get(400141232)===key(2,'谁说大象不能跳舞') && speakerById.get(400141232)==='刘蔚涛'){
      candidates=new Set([400141232]);
    }
    // 这期的官方书名为“火遍”，同页导图写作“火爆”。只匹配已核实的相册文件。
    if(folder===folders[1] && title==='因为独特：泡泡玛特为何火爆全球' && !part && entry.name.startsWith('李翔-') &&
       byId.get(400140521)===key(2,'因为独特：泡泡玛特为何火遍全球') && speakerById.get(400140521)==='谭琦'){
      candidates=new Set([400140521]);
    }
    // 这期导图保留了副标题，书卡使用主标题。只匹配已核实的相册文件。
    if(folder===folders[1] && title==='身心觉醒：五次重置你的压力倦怠' && !part && entry.name.startsWith('阿迪提·内鲁卡-') &&
       byId.get(400139304)===key(2,'身心觉醒') && speakerById.get(400139304)==='刘蔚涛'){
      candidates=new Set([400139304]);
    }
    // 这期导图标题用空格分隔，书卡使用顿号。只匹配已核实的相册文件。
    if(folder===folders[1] && title==='更富有 更睿智 更快乐' && !part && entry.name.startsWith('威廉·格林-') &&
       byId.get(400138575)===key(2,'更富有、更睿智、更快乐') && speakerById.get(400138575)==='谭琦'){
      candidates=new Set([400138575]);
    }
    // 以下三本的原图标题与书单标题不同，已按帆书编号、原图及预览核对。
    if(folder===folders[1] && title==='少有人走的路4' && !part && entry.name.startsWith('斯科特·派克-') &&
       byId.get(400136676)===key(2,'在焦虑的年代获得精神的成长') && speakerById.get(400136676)==='路一鸣'){
      candidates=new Set([400136676]);
    }
    if(folder===folders[1] && title==='6%俱乐部：普通人逆袭的底层逻辑' && !part && entry.name.startsWith('米歇尔·罗森-') &&
       byId.get(400136575)===key(2,'6%俱乐部') && speakerById.get(400136575)==='路一鸣'){
      candidates=new Set([400136575]);
    }
    if(folder===folders[1] && title==='原则：应对变化中的世界秩序' && !part && entry.name.startsWith('瑞·达利欧-') &&
       byId.get(400135706)===key(2,'原则2：应对变化中的世界秩序') && speakerById.get(400135706)==='温义飞'){
      candidates=new Set([400135706]);
    }
    // 以下两本的原图标题与书单标题不同，已按帆书编号、原图及预览核对。
    if(folder===folders[1] && title==='乌合之众' && !part && entry.name.startsWith('古斯塔夫·勒庞-') &&
       byId.get(400135013)===key(2,'乌合之众（重磅升级版）') && speakerById.get(400135013)==='魏知超'){
      candidates=new Set([400135013]);
    }
    if(folder===folders[1] && title==='即兴沟通：6步成为当众发言的高手' && !part && entry.name.startsWith('马特·亚伯拉罕斯-') &&
       byId.get(400133900)===key(2,'即兴沟通：6步成为发言高手') && speakerById.get(400133900)==='路一鸣'){
      candidates=new Set([400133900]);
    }
    // 《早安，怪物》的官方导图题名为《疗愈与超越：摆脱内心的怪物》。
    if(folder===folders[1] && title==='疗愈与超越：摆脱内心的怪物' && !part && entry.name.startsWith('凯瑟琳·吉尔迪纳-') &&
       byId.get(400122722)===key(2,'早安，怪物') && speakerById.get(400122722)==='梁秋阳'){
      candidates=new Set([400122722]);
    }
    // 《我的骨头没有忘记》上下两集同图，按两条书目编号分别链接同一份原图。
    const sharedBonesMap=folder===folders[1] && title==='我的骨头没有忘记' && !part && entry.name.startsWith('斯蒂芬妮·胡-') &&
      byId.get(400137072)===key(2,'我的骨头没有忘记') &&
      byId.get(400137073)===key(2,'我的骨头没有忘记（下）') &&
      [400137072,400137073].every(id=>speakerById.get(id)==='黄峥');
    if(sharedBonesMap)candidates=new Set([400137072,400137073]);
    // 两期官方预览一致，均为《君幸食》总图。保留上下两期各自的书籍编号。
    const sharedMealMap=folder===folders[1] && title==='君幸食' && !part && entry.name.startsWith('扶霞·邓洛普-') &&
      byId.get(400137579)===key(2,'君幸食：请你好好吃饭（上）') &&
      byId.get(400137787)===key(2,'君幸食：请你好好吃饭（下）') &&
      [400137579,400137787].every(id=>speakerById.get(id)==='王弘治');
    if(sharedMealMap)candidates=new Set([400137579,400137787]);
    if(!candidates){unused.push([index+1,entry.name]);continue;}
    if(candidates.size>1 && part?.endsWith('版')){
      const speaker=part.slice(0,-1);
      const matches=[...candidates].filter(id=>speakerById.get(id)===speaker);
      if(matches.length===1)candidates=new Set(matches);
    }
    if(candidates.size!==1&&!sharedMealMap&&!sharedBonesMap){ambiguous.push([entry.name,[...candidates]]);continue;}
    const absolute=realpathSync(join(source,folder,entry.name));
    if(!absolute.startsWith(source+sep)||!statSync(absolute).size)throw Error(`无效导图：${entry.name}`);
    for(const id of candidates){
      if(!maps.has(id))maps.set(id,[]);
      maps.get(id).push({path:absolute,part});
    }
  }
}

const partsOrder=new Intl.Collator('zh-CN',{numeric:true});
for(const entries of maps.values()){
  entries.sort((left,right)=>Number(Boolean(left.part))-Number(Boolean(right.part))||
    Number(right.part==='导读篇')-Number(left.part==='导读篇')||
    partsOrder.compare(left.part??'',right.part??'')||partsOrder.compare(left.path,right.path));
}
if(apply){
  // 只写本机索引，避免把绝对路径写入用于在线展示的栏目及专题文件。
  const index=Object.fromEntries([...maps].map(([id,entries])=>[id,entries.map(entry=>entry.path)]));
  const temp=file('本机导图索引.tmp');
  writeFileSync(temp,JSON.stringify(index)+'\n',{flag:'wx',mode:0o600});
  renameSync(temp,file('本机导图索引'));
}
const totals=modules.map((name,index)=>{
  const ids=[...byId].filter(([,identity])=>JSON.parse(identity)[0]===index+1).map(([id])=>id);
  const matched=ids.filter(id=>maps.has(id)).length;
  return [name,{matched,missing:ids.length-matched}];
});
console.log(JSON.stringify({totals:Object.fromEntries(totals),unused,ambiguous},null,2));
