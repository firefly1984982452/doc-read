// 中国作家协会历届获奖作品，包括荣誉奖。作者和书名一起匹配，避免同名作品或同一作者的其他作品误标。
// https://www.chinawriter.com.cn/n1/2019/0816/c405645-31300293.html
const maoDun = new Set(`
周克芹《许茂和他的女儿们》 魏巍《东方》 莫应丰《将军吟》 姚雪垠《李自成》第二卷 古华《芙蓉镇》
李国文《冬天里的春天》
李准《黄河东流去》 张洁《沉重的翅膀》 刘心武《钟鼓楼》
路遥《平凡的世界》 凌力《少年天子》 孙力、余小惠《都市风流》 刘白羽《第二个太阳》 霍达《穆斯林的葬礼》 萧克《浴血罗霄》
徐兴业《金瓯缺》
王火《战争和人》 陈忠实《白鹿原》 刘斯奋《白门柳》 刘玉民《骚动之秋》
张平《抉择》 阿来《尘埃落定》 王安忆《长恨歌》 王旭烽《茶人三部曲》
熊召政《张居正》 张洁《无字》 徐贵祥《历史的天空》 柳建伟《英雄时代》 宗璞《东藏记》
贾平凹《秦腔》 迟子建《额尔古纳河右岸》 周大新《湖光山色》 麦家《暗算》
张炜《你在高原》 刘醒龙《天行者》 莫言《蛙》 毕飞宇《推拿》 刘震云《一句顶一万句》
格非《江南三部曲》 王蒙《这边风景》 李佩甫《生命册》 金宇澄《繁花》 苏童《黄雀记》
梁晓声《人世间》 徐怀中《牵风记》 徐则臣《北上》 陈彦《主角》 李洱《应物兄》
杨志军《雪山大地》 乔叶《宝水》 刘亮程《本巴》 孙甘露《千里江山图》 东西《回响》
`.trim().split(/\s+/));

// 瑞典文学院历届得主的中文译名及常用笔名、简称。按完整作者字段匹配，不在标题或简介内模糊搜索。
// https://www.svenskaakademien.se/nobelpriset/nobelpristagare-i-litteratur
const nobel = new Set(`
苏利·普吕多姆 特奥多尔·蒙森 比约恩斯彻纳·比约恩松 弗雷德里克·米斯特拉尔 何塞·埃切加赖 亨利克·显克维奇 显克维奇 乔苏埃·卡尔杜齐 鲁德亚德·吉卜林
吉卜林 鲁道夫·奥伊肯 塞尔玛·拉格洛夫
保罗·海泽 莫里斯·梅特林克 梅特林克 盖哈特·豪普特曼 泰戈尔 拉宾德拉纳特·泰戈尔 罗曼·罗兰 海登斯塔姆 亨里克·彭托皮丹 卡尔·耶勒鲁普
卡尔·施皮特勒
克努特·汉姆生 克努特·哈姆生 阿纳托尔·法朗士 哈辛托·贝纳文特 叶芝 威廉·巴特勒·叶芝 弗拉迪斯拉夫·雷蒙特 萧伯纳 乔治·萧伯纳 格拉齐娅·黛莱达
亨利·柏格森 柏格森 西格丽德·温塞特 托马斯·曼
辛克莱·刘易斯 埃里克·卡尔费尔德 约翰·高尔斯华绥 高尔斯华绥 伊万·布宁 布宁 路易吉·皮兰德娄 尤金·奥尼尔 罗杰·马丁·杜加尔 赛珍珠
弗兰斯·埃米尔·西兰佩
约翰内斯·延森 加夫列拉·米斯特拉尔 赫尔曼·黑塞 赫尔曼·黑瑟 黑塞 安德烈·纪德 纪德 T.S.艾略特 T·S·艾略特 托马斯·斯特恩斯·艾略特
威廉·福克纳 福克纳
伯特兰·罗素 罗素 帕尔·拉格奎斯特 弗朗索瓦·莫里亚克 莫里亚克 温斯顿·丘吉尔 丘吉尔 欧内斯特·海明威 海明威 哈尔多尔·拉克斯内斯
胡安·拉蒙·希门尼斯 阿尔贝·加缪 阿尔贝·卡缪 加缪 鲍里斯·帕斯捷尔纳克 帕斯捷尔纳克 萨尔瓦托雷·夸西莫多
圣琼·佩斯 伊沃·安德里奇 约翰·斯坦贝克 斯坦贝克 乔治·塞菲里斯 让-保罗·萨特 让·保罗·萨特 萨特 米哈伊尔·肖洛霍夫 肖洛霍夫 内莉·萨克斯
萨缪尔·约瑟夫·阿格农 米格尔·安赫尔·阿斯图里亚斯 川端康成 塞缪尔·贝克特 萨缪尔·贝克特 贝克特
亚历山大·索尔仁尼琴 索尔仁尼琴 巴勃罗·聂鲁达 巴勃鲁·聂鲁达 聂鲁达 海因里希·伯尔 帕特里克·怀特 埃温德·约翰逊 哈里·马丁松 欧金尼奥·蒙塔莱
索尔·贝娄 维森特·阿莱克桑德雷 维森特·阿莱桑德雷 艾萨克·巴什维斯·辛格 奥德修斯·埃利蒂斯
切斯瓦夫·米沃什 米沃什 埃利亚斯·卡内蒂 加夫列尔·加西亚·马尔克斯 加布里埃尔·加西亚·马尔克斯 加西亚·马尔克斯 马尔克斯 威廉·戈尔丁 戈尔丁
雅罗斯拉夫·塞弗尔特 克洛德·西蒙 沃莱·索因卡 约瑟夫·布罗茨基 布罗茨基 纳吉布·马哈福兹 卡米洛·何塞·塞拉
奥克塔维奥·帕斯 娜丁·戈迪默 德里克·沃尔科特 托妮·莫里森 托尼·莫里森 大江健三郎 谢默斯·希尼 维斯瓦娃·辛波斯卡 辛波斯卡 达里奥·福
若泽·萨拉马戈 萨拉马戈 君特·格拉斯
高行健 V.S.奈保尔 奈保尔 凯尔泰斯·伊姆雷 伊姆雷·凯尔泰斯 J.M.库切 库切 埃尔弗里德·耶利内克 哈罗德·品特 奥尔罕·帕慕克 奥尔罕·帕穆克
帕慕克 帕穆克 多丽丝·莱辛 勒克莱齐奥 赫塔·米勒
马里奥·巴尔加斯·略萨 巴尔加斯·略萨 略萨 托马斯·特朗斯特罗默 莫言 艾丽丝·门罗 爱丽丝·门罗 门罗 帕特里克·莫迪亚诺 莫迪亚诺
斯维特兰娜·阿列克谢耶维奇 斯韦特兰娜·阿列克谢耶维奇 阿列克谢耶维奇 鲍勃·迪伦 石黑一雄 奥尔加·托卡尔丘克 托卡尔丘克
彼得·汉德克
露易丝·格丽克 阿卜杜勒拉扎克·古尔纳 古尔纳 安妮·埃尔诺 埃尔诺 约恩·福瑟 约翰·福瑟 韩江 拉斯洛·克拉斯诺霍尔卡伊 克拉斯诺霍尔卡伊·拉斯洛
安妮·卡森
`.trim().split(/\s+/));

export function literaryAwards(author, title) {
  const name = author.normalize('NFKC').replace(/[\s\u200b]/g, '').replace(/[•‧・]/g, '·');
  const book = title.replace(/\s/g, '');
  return (maoDun.has(name + book) ? '[茅]' : '') + (nobel.has(name) ? '[诺]' : '');
}

function awardsForNote(path) {
  const file = path.split('/').at(-1);
  const match = file.match(/^([^《]+)(《[^》]+》(?:第二卷)?)/);
  return match ? literaryAwards(match[1], match[2]) : '';
}

export function withoutAwards(title) {
  return title.replace(/^(?:\[[茅诺]\])+/, '');
}

function mark(label, awards) {
  if (!awards) return label;
  const lead = label.match(/^[\s\u200b①-⑳㉑-㉟㊱-㊿📖⭐️※]*/u)[0];
  return lead + awards + withoutAwards(label.slice(lead.length));
}

// 只处理笔记主标题及书单中的书名。链接路径、原有编号、书摘和普通段落保持原样。
export function markBookAwards(relative, markdown) {
  if (/^docs\/(?:read|read-history)\//.test(relative)) {
    const awards = awardsForNote(relative);
    return markdown.replace(/^(#[ \t]+)(.+)$/m, (_, h1, title) => h1 + mark(title, awards));
  }
  if (!/^docs\/(?:library\.md$|pending-archive\.md$|years\/|booklists\/)/.test(relative)) return markdown;
  const links = markdown.replace(
    /\[((?:[^\[\]\r\n]|\[[^\[\]\r\n]*\])*)\](\(\/docs\/(?:read|read-history)\/[^)\r\n]+\))/g,
    (link, label, target) => '[' + mark(label, awardsForNote(decodeURI(target))) + ']' + target
  );
  if (!relative.startsWith('docs/booklists/')) return links;
  return links.replace(/^(\|[ \t]*)((?:\[[茅诺]\])*《[^》\r\n]+》)([ \t]*\|[ \t]*)([^|\r\n]+)\|/gm,
    (_, left, title, middle, author) => left + mark(title, literaryAwards(author, withoutAwards(title))) + middle + author + '|');
}
