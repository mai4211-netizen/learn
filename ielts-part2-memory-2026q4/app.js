const GROUPS=window.P2_2026Q4_GROUPS||[];
const storage={get:k=>{try{return localStorage.getItem(k)}catch(e){return null}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}}};
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const BOLD_KEY='p2-2026q4-bold-ranges';
let selectedGroup=storage.get('p2-2026q4-group')||GROUPS[0]?.id;
let selectedQ=storage.get('p2-2026q4-q')||GROUPS[0]?.topics?.[0]?.q;
// If a topic has moved between story groups, preserve the saved topic instead
// of silently falling back to the former group's first Cue Card.
if(!GROUPS.find(g=>g.id===selectedGroup)?.topics.some(t=>t.q===selectedQ)){
  const actualGroup=GROUPS.find(g=>g.topics.some(t=>t.q===selectedQ));
  if(actualGroup)selectedGroup=actualGroup.id;
}
const linkedQuestion=new URLSearchParams(window.location.search).get('q');
if(linkedQuestion){
  const matched=GROUPS.find(g=>g.topics.some(t=>t.q===linkedQuestion));
  if(matched){selectedGroup=matched.id;selectedQ=linkedQuestion}
}
let boldOnly=false,boldSource=storage.get('p2-2026q4-bold-source')||'mine',selectionInfo=null,boldState={},selectionTimer=null,selectionToolsMutedUntil=0;
try{boldState=JSON.parse(storage.get(BOLD_KEY)||'{}')||{}}catch(e){boldState={}}

function group(){return GROUPS.find(g=>g.id===selectedGroup)||GROUPS[0]}
function topic(){const g=group();return g.topics.find(t=>t.q===selectedQ)||g.topics[0]}
function save(){storage.set('p2-2026q4-group',selectedGroup);storage.set('p2-2026q4-q',selectedQ);storage.set('p2-2026q4-bold-source',boldSource)}
function parts(g,t){
  let out;
  if(Array.isArray(t.reviewed)&&t.reviewed.length){
    out=t.reviewed.filter(p=>p?.text).map((p,i)=>({
      text:p.text,
      type:p.type||'own',
      adjusted:!!p.adjusted,
      source:'reviewed-'+i
    }));
  }else{
    const omit=new Set(t.omit||[]);
    out=[{text:t.intro,type:'own',source:'intro'}];
    g.shared.forEach((baseText,i)=>{
      if(omit.has(i))return;
      const changed=t.overrides&&Object.prototype.hasOwnProperty.call(t.overrides,i);
      out.push({text:changed?t.overrides[i]:baseText,type:'shared',adjusted:changed,source:'shared-'+i});
      if(i===0&&t.middle)out.push({text:t.middle,type:'own',source:'middle'});
    });
    (t.extra||[]).forEach((text,i)=>out.push({text,type:'own',source:'extra-'+i}));
    if(t.ending)out.push({text:t.ending,type:'own',source:'ending'});
    out=out.filter(p=>p.text);
  }
  return out;
}
function fullText(g,t){return parts(g,t).map(x=>x.text).join(' ')}
function wordCount(g,t){return (fullText(g,t).match(/[A-Za-z]+(?:'[A-Za-z]+)?/g)||[]).length}
function uniqueStories(){return new Set(GROUPS.map(g=>g.story.split('·')[0].trim())).size}

function normalizeRanges(ranges,len){
  const clean=(ranges||[]).map(([a,b])=>[Math.max(0,Math.min(a,len)),Math.max(0,Math.min(b,len))]).filter(([a,b])=>b>a).sort((a,b)=>a[0]-b[0]);
  const merged=[];for(const r of clean){const last=merged[merged.length-1];if(last&&r[0]<=last[1])last[1]=Math.max(last[1],r[1]);else merged.push([...r])}return merged;
}
function mineRanges(key,len){return normalizeRanges(boldState[key]||[],len)}
const RECALL_STOP=new Set(("a an the and or but so because if when while where who which that this these those i you he she it we they me him her us them my your his our their is am are was were be been being do does did have has had can could will would should may might must to of in on at for from with by as than then very really just also still only much more most some any one two there here about into over after before during each every own same other another something anything someone people person place thing time way part kind good bad nice big small new old first last later now today yesterday tomorrow get got getting make made making go went gone going come came coming see saw seen seeing know knew known think thought thinking feel felt feeling like liked liking want wanted wanting need needed needing use used using look looked looking say said saying tell told telling talk talked talking work worked working").split(/\s+/));
const RECALL_WEAK=new Set(("friend friends group place thing person people story movie film activity experience idea problem reason result way part time day week year area city home work").split(/\s+/));
function sentenceSpans(text){
  const out=[];let start=0;
  const re=/[^.!?]+[.!?]?/g;let m;
  while((m=re.exec(text))){
    const raw=m[0],lead=raw.search(/\S/);if(lead<0)continue;
    const s=m.index+lead,e=m.index+raw.length;
    out.push([s,e]);
  }
  return out;
}
function overlapsRange(a,b,ranges){return ranges.some(([x,y])=>Math.max(a,x)<Math.min(b,y))}
function fallbackRecallRanges(text,baseRanges){
  const ranges=[...baseRanges],sentences=sentenceSpans(text);
  for(const [s,e] of sentences){
    const sent=text.slice(s,e),words=[...sent.matchAll(/[A-Za-z][A-Za-z'-]*/g)].map(m=>({w:m[0],a:s+m.index,b:s+m.index+m[0].length}));
    const wordCount=words.length;
    const desired=wordCount>=22?4:wordCount>=11?3:wordCount>=6?2:1;
    let current=ranges.filter(([a,b])=>a<e&&b>s).length;
    if(current>=desired)continue;
    const candidates=[];
    for(let i=0;i<words.length;i++){
      const x=words[i],low=x.w.toLowerCase();
      if(low.length<3||RECALL_STOP.has(low))continue;
      const weak=RECALL_WEAK.has(low)||low.length===3;
      let a=x.a,b=x.b,label=x.w,score=weak?0.5:(low.length>=7?3:2);
      const n=words[i+1],gap=n?text.slice(x.b,n.a):'';
      if(n){
        const nl=n.w.toLowerCase();
        if(gap===' '&&!RECALL_STOP.has(nl)&&nl.length>=3&&b-a+n.w.length+1<=28){
          b=n.b;label=text.slice(a,b);score+=RECALL_WEAK.has(nl)?0.5:1.5;
        }
      }
      if(/^[A-Z]/.test(x.w))score+=2;
      if(/ing$|ed$|ly$/.test(low))score+=1;
      candidates.push({a,b,label,score,pos:(a-s)/Math.max(1,e-s)});
    }
    candidates.sort((p,q)=>q.score-p.score||Math.abs(p.pos-.5)-Math.abs(q.pos-.5));
    while(current<desired&&candidates.length){
      let pickIndex=-1,best=-1;
      for(let i=0;i<candidates.length;i++){
        const c=candidates[i];if(overlapsRange(c.a,c.b,ranges))continue;
        const local=ranges.filter(([a,b])=>a<e&&b>s);
        const minDist=local.length?Math.min(...local.map(([a,b])=>Math.abs((a+b)/2-(c.a+c.b)/2))):999;
        const spreadBonus=Math.min(4,minDist/18);
        const total=c.score+spreadBonus;
        if(total>best){best=total;pickIndex=i}
      }
      if(pickIndex<0)break;
      const c=candidates.splice(pickIndex,1)[0];ranges.push([c.a,c.b]);current++;
    }
  }
  return normalizeRanges(ranges,text.length);
}
function recommendedRanges(text,t){
  if(!text)return[];
  const lower=text.toLowerCase(),ranges=[];
  for(const raw of (t?.keywords||[])){
    const needle=String(raw||'').trim().toLowerCase();
    if(!needle)continue;
    let from=0;
    while(from<lower.length){
      const at=lower.indexOf(needle,from);
      if(at<0)break;
      const before=at===0?'':lower[at-1],after=at+needle.length>=lower.length?'':lower[at+needle.length];
      if(!/[a-z]/.test(before)&&!/[a-z]/.test(after))ranges.push([at,at+needle.length]);
      from=at+needle.length;
    }
  }
  return fallbackRecallRanges(text,normalizeRanges(ranges,text.length));
}
function sourceRanges(text,key,t){return boldSource==='recommended'?recommendedRanges(text,t):mineRanges(key,text.length)}
function marked(text,key,t){
  const ranges=sourceRanges(text,key,t);let html='',cursor=0,klass=boldSource==='recommended'?'rec-mark':'mine-mark';
  for(const [a,b] of ranges){html+=(typeof weakReuseMarkup==='function'?weakReuseMarkup(text.slice(cursor,a)):esc(text.slice(cursor,a)));html+='<strong class="'+klass+'">'+esc(text.slice(a,b))+'</strong>';cursor=b}
  return html+(typeof weakReuseMarkup==='function'?weakReuseMarkup(text.slice(cursor)):esc(text.slice(cursor)));
}
function boldOnlyHtml(text,key,t){
  const ranges=sourceRanges(text,key,t),klass=boldSource==='recommended'?'rec-mark':'mine-mark';
  return ranges.map(([a,b])=>'<strong class="'+klass+'">'+esc(text.slice(a,b))+'</strong>').join('<span class="excerpt-gap">…</span>');
}
function persist(){storage.set(BOLD_KEY,JSON.stringify(boldState))}
function closestP(node){const el=node?.nodeType===1?node:node?.parentElement;return el?.closest?.('.answer-paragraph')||null}
function captureSelection(){
  if(boldSource!=='mine'||boldOnly)return null;
  const s=window.getSelection();if(!s||s.rangeCount!==1||s.isCollapsed)return null;
  const range=s.getRangeAt(0),a=closestP(range.startContainer),b=closestP(range.endContainer),answer=$('#answer');
  if(!a||!b||!answer.contains(a)||!answer.contains(b)||!range.toString().trim())return null;
  const ps=[...answer.querySelectorAll('.answer-paragraph')],ai=ps.indexOf(a),bi=ps.indexOf(b);if(ai<0||bi<ai)return null;
  const offset=(p,n,o)=>{const r=document.createRange();r.selectNodeContents(p);r.setEnd(n,o);return r.toString().length};
  const items=[];
  for(let i=ai;i<=bi;i++){const p=ps[i],len=p.textContent.replace(/^微调\s*/,'').length,start=i===ai?offset(p,range.startContainer,range.startOffset):0,end=i===bi?offset(p,range.endContainer,range.endOffset):len;if(end>start)items.push({key:p.dataset.key,start,end,len})}
  return items.length?{items,rect:range.getBoundingClientRect()}:null;
}
function fullyBold(info){return info.items.every(it=>mineRanges(it.key,it.len).some(([a,b])=>a<=it.start&&b>=it.end))}
function hideTools(){selectionInfo=null;$('#selectionTools').hidden=true}
function showTools(){
  const info=captureSelection();if(!info){hideTools();return}selectionInfo=info;
  const tools=$('#selectionTools');$('#boldToggle').textContent=fullyBold(info)?'取消加粗':'加粗';tools.hidden=false;
  if(window.innerWidth<=850)return;
  const w=tools.offsetWidth;tools.style.left=Math.max(8,Math.min(info.rect.left+(info.rect.width-w)/2,window.innerWidth-w-8))+'px';tools.style.top=Math.min(info.rect.bottom+8,window.innerHeight-tools.offsetHeight-8)+'px';
}
function scheduleTools(delay=0){clearTimeout(selectionTimer);selectionTimer=setTimeout(showTools,delay)}
function toggleBold(info){
  if(!info)return;const remove=fullyBold(info);
  for(const it of info.items){const current=mineRanges(it.key,it.len);
    if(remove){const next=[];for(const [a,b] of current){if(b<=it.start||a>=it.end)next.push([a,b]);else{if(a<it.start)next.push([a,it.start]);if(b>it.end)next.push([it.end,b])}}boldState[it.key]=normalizeRanges(next,it.len)}
    else boldState[it.key]=normalizeRanges([...current,[it.start,it.end]],it.len);
    if(!boldState[it.key]?.length)delete boldState[it.key];
  }
  persist();window.getSelection()?.removeAllRanges();render();
}

function buildNav(filter=''){
  const nav=$('#nav');nav.innerHTML='';let last='',shown=0;
  GROUPS.forEach((g,idx)=>{
    const hay=[g.title,g.story,g.category,g.memory,...g.topics.flatMap(t=>[t.q,t.zh,t.en,t.chain||'',...(t.cue||[])])].join(' ').toLowerCase();
    if(filter&&!hay.includes(filter.toLowerCase()))return;
    if(g.category!==last){const label=document.createElement('div');label.className='nav-group';label.textContent=g.category;nav.appendChild(label);last=g.category}
    const b=document.createElement('button');b.className='nav-btn'+(g.id===selectedGroup?' on':'');
    b.innerHTML='<span class="nav-num">'+String(idx+1).padStart(2,'0')+'</span><span class="nav-title">'+esc(g.title)+'</span><span class="nav-count">'+g.topics.length+'题</span>';
    b.onclick=()=>{selectedGroup=g.id;selectedQ=g.topics[0].q;save();render()};nav.appendChild(b);shown++;
  });
  $('#empty').style.display=shown?'none':'block';$('#card').style.display=shown?'block':'none';
}

// Story recall: five short, answer-specific bilingual cues. English is the default on load.
const STORY_BACKBONES={"Q01":[["ART MALL","艺术商场","K11 · downtown Guangzhou · shops & office floors","K11、广州中心、商店和办公楼"],["DISCOVER","发现","friend · cool art · new exhibition","朋友推荐、艺术、新展览"],["LOOK","外观与内部","modern tower · landmark · artworks · colourful lights","现代高楼、地标、艺术品、彩灯"],["HANG OUT","休闲","iced coffee · big window · chat · photos","冰咖啡、大窗户、聊天、拍照"],["WHY I LIKE IT","喜欢原因","brings art into an everyday place · metro","把艺术带进日常、地铁便利"]],"Q02":[["TRIP","短途旅行","Dafu Mountain · friend · afternoon","大夫山、朋友、下午"],["WRONG TIME","时间不合适","cycling · prefer mornings · free after lunch","骑车、喜欢早上、只能午饭后去"],["RIDE","骑车","rent bikes · lake · chat · deeper into the park","租车、湖边、聊天、深入公园"],["HEAT","炎热","tired and sweaty · bugs · shade","累、出汗、虫子、阴凉"],["ESCAPE","离开","spending time with my friend · cool café","陪朋友、去凉爽的咖啡馆"]],"Q03":[["CROWDED","拥挤","K11 · weekend afternoon","K11、周末下午"],["PACKED","人挤人","stairs · lifts · food area · bumping · no seat","楼梯、电梯、餐区、碰撞、没座位"],["WANDER","闲逛","chain stores · under repair · tighter","连锁店、装修、更挤"],["WASTE TIME","耗时间","two hours · almost nothing · long line · quick coffee · loud noise","两小时、几乎没买、长队、快速喝咖啡、噪音"],["PREFER WEEKDAYS","偏好工作日","stressful · crowds slowed everything down · weekday mornings","有压力、人群拖慢一切、工作日早晨"]],"Q04":[["POTTERY HISTORY","陶艺历史","pottery history · studio · dynasties","陶艺历史、工作室、朝代"],["STUDY","学习","local museums · Song or Ming · notes · at a glance · curve & glaze","本地博物馆、宋明、笔记、一眼识别、曲线与釉色"],["CREATE","创作","own work · traditional detail · modern cup · clay figure · by hand","自己的作品、传统细节、现代杯子、泥塑、手工"],["ADMIRE","欣赏","different eras · history feels real and easy to understand","不同年代、历史变得真实易懂"]],"Q05":[["CHILDHOOD","童年","snow-skin mooncakes","冰皮月饼"],["LEARN FROM MUM","跟妈妈学","Mid-Autumn Festival · mum · kitchen","中秋节、妈妈、厨房"],["STEPS","步骤","wrap filling · mould · pattern","包馅、模具、压花"],["MISTAKE","失误","too hard · strange shape · more gently · sticky · messy","用力过猛、变形、轻轻按、粘手、弄乱"],["PROUD","自豪","neat mooncake · fridge · proud · patient","整齐的月饼、冰箱、自豪、妈妈耐心"]],"Q06":[["OLDER FRIEND","年长朋友","pottery studio · weekend workshop · older","陶艺工作室、周末体验课、年长"],["TRY","尝试","clay rabbit · too round · round ears · cute bear","泥兔子、太圆、圆耳朵、变成小熊"],["ENCOURAGE","鼓励","didn't fix it for me · try again · proud","没有替我修、再试、自豪"],["RESPECT","尊敬","drink tea · chat · never feel silly · patient · learn from mistakes","喝茶、聊天、不觉得自己笨、耐心、从错误中学习"]],"Q07":[["CONCERT","演唱会","noisy K-pop concert · Hong Kong","嘈杂的K-pop演唱会、香港"],["EXCITEMENT","兴奋","fans · quick dinner · songs · photos","粉丝、晚餐、歌曲、照片"],["LOUD","嘈杂","lights · cheering · singing along · hardly hear · clapped and shouted","灯光、欢呼、合唱、听不清、鼓掌喊叫"],["EVEN LOUDER","更响","mics · lyrics · bass shaking","麦克风、歌词、低音震动"],["FUN","开心","tired · let out stress · part of the fun","累、释放压力、乐趣的一部分"]],"Q08":[["NEW LAW","新法律","rewards · returning empty plastic bottles","奖励、归还空塑料瓶"],["IDEA","灵感","Germany · deposit · supermarket machines · money back","德国、押金、超市机器、退钱"],["MY VERSION","我的方案","scan an app · points · discount · choices","扫码、积分、折扣、不限制选择"],["WHY","原因","plastic waste · front doors · bag · weekly shopping","塑料垃圾、入口、袋子、每周购物"],["EASY HABIT","日常习惯","happy · part of everyday shopping","开心、成为日常购物的一部分"]],"Q09":[["BATTERY","电池问题","smartwatch · running out super fast","智能手表、耗电快"],["NOTICE","发现","a year ago · exercise and sleep · steps · twenty percent before dinner","一年前、运动和睡眠、步数、晚饭前剩20%"],["TRY TO FIX","排查","charging · restarting · turning off apps · free fix","充电、重启、关闭应用、免费解决"],["SOLUTION","解决","same bug · update before bed","相同故障、睡前更新"],["RELIEVED","放心","lasted all day · no new watch","续航一整天、不用买新表"]],"Q10":[["LOCAL NEWS","当地新闻","pottery market · Guangzhou","陶艺市集、广州"],["DISCOVER","发现","social media · after work · almost scrolled past · colourful pieces","社交媒体、下班后、差点划走、彩色作品吸引我"],["VIDEO DETAILS","视频细节","local makers · wet clay · colourful cups · clay figures · comments · address","本地创作者、捏泥、彩色杯子、泥塑、评论、地址"],["LOCAL IMPACT","本地影响","local people · traditional crafts · show and sell their work · weekend","当地人、传统手工艺、展示和销售作品、周末活动"],["CHANGED MY VIEW","改变看法","changed my view · sent it to a friend · supported local artists","改变看法、转发朋友、支持当地艺术家"]],"Q11":[["GOAL","目标","long-term goal · online art platform","长期目标、线上艺术平台"],["INSPIRATION","灵感","Claire · independent artists · preview on wall","Claire、独立艺术家、墙上预览"],["SOLUTION","方案","upload · living room · size and colours · real problem","上传、客厅、尺寸与颜色、解决真实问题"],["START SMALL","从小做起","five or ten artists · branding · teamwork · basic version · feedback","五至十位艺术家、品牌、合作、基础版、反馈"],["MOTIVATION","动力","art, design and tech · help independent artists","艺术、设计与科技、帮助独立艺术家"]],"Q12":[["CLASSMATE","同学","doctor · ten years · calm and patient","医生、十年、冷静耐心"],["INTEREST","兴趣","Korean medical drama · fast decisions · respect","韩剧、快速决策、尊敬"],["ACTION","行动","volunteer · health checks · health tips · older people","志愿服务、体检、健康建议、老人"],["COMMITMENT","坚持","care for people · many years · study plans · never giving up","照顾他人、多年学习、计划、不放弃"],["WHY","原因","patient · organised · help others","耐心、有条理、帮助别人"]],"Q13":[["BORING MALL","无聊商场","K11 · weekend afternoon","K11、周末下午"],["APPEARANCE","外观","art displays · modern outside · ordinary mall inside","艺术陈列、外观现代、里面像普通商场"],["DISAPPOINTED","失望","chain stores · under repair · none caught our eye","连锁店、装修、没有吸引我的东西"],["WASTED TIME","耗时间","two hours · almost nothing · long line · phones · quick coffee","两小时、几乎没买、长队、玩手机、快速喝咖啡"],["NEXT TIME","下次","shops felt the same · new exhibition","商店千篇一律、等新展"]],"Q14":[["CHANGE","改变","exercise and sleep habits","运动与睡眠习惯"],["REALISE","意识到","smartwatch · daily steps and sleep · sat for hours · went to bed too late","智能手表、步数和睡眠、久坐、晚睡"],["REMINDERS","提醒","gentle buzz · activity rings · twenty-minute walk · sleep app","轻振提醒、活动圆环、走20分钟、睡眠App"],["TINY HABITS","小习惯","walk to shops · phone on desk · easy to keep up","走路去商店、手机留桌上、容易坚持"],["HEALTHIER","更健康","sleep better · more energy at work","睡得更好、工作更有精神"]],"Q15":[["FAN PARTY","粉丝聚会","after a K-pop concert · Hong Kong","K-pop演唱会后、香港"],["FRIENDS","朋友","two close friends · same group","两位好友、同一组合"],["BREAK ICE","破冰","café · nine other fans · shy · drinks · chatting","咖啡馆、九位其他粉丝、害羞、饮料、聊天"],["CONNECT","建立联系","other cities · lost voices · concert clips · social media","其他城市、喊哑嗓子、演唱会视频、社交媒体"],["MEMORABLE","难忘","shared hobby · new friends","共同爱好、新朋友"]],"Q16":[["NATURE","自然","Dafu Mountain · lake · Guangzhou","大夫山、湖、广州"],["SCENERY","风景","once or twice a month · weekend morning · hills · trees · like a mirror","每月一两次、周末早晨、山、树、镜面湖水"],["CYCLE","骑行","rent bikes · birds · breeze · photos · bridges","租车、鸟、微风、拍照、木桥"],["SHORT TRIP","短途","hour or two · before lunch","一两小时、午饭前"],["RELAX","放松","exercise · without leaving the city · relaxing","运动、不离开城市、放松"]],"Q17":[["SHORT VIDEOS","短视频","scrolling · social media","刷短视频、社交媒体"],["ROUTINE","日常","hardly moved · walk? · sofa · phone · K-pop","几乎没动、想散步、沙发、手机、K-pop"],["TRAP","陷阱","pottery market · design ideas · random videos","陶艺市集、设计灵感、随机视频"],["LOSE TIME","忘记时间","plays by itself · curiosity · five minutes → midnight · two hours","自动播放、好奇、五分钟变午夜、两小时"],["CONTROL","控制","lose track of time · set a timer · put phone down","忘记时间、定时器、放下手机"]],"Q18":[["TEACHER","老师","shape clay · older friend · studio · patient","捏泥、年长朋友、工作室、耐心"],["TRY","尝试","rabbit · too round · round ears · cute bear","兔子、太圆、圆耳朵、变成小熊"],["GUIDANCE","指导","didn't fix it for me · hands steady · gently · soft clay · practise","没有替我修、手稳、轻按、软泥、练习"],["LESSON","收获","proud · learned basic pottery · stay patient","自豪、学会基础陶艺、保持耐心"]],"Q19":[["PHOTO FRIEND","摄影朋友","Claire · ten years · tiny details","Claire、十年、细节"],["BIKE RIDE","骑行","weekend morning · lake · hills · morning light · angle","周末早晨、湖、山、晨光、角度"],["NOTICE","观察","shadows · street signs · reflections · K11 art displays","影子、招牌、倒影、K11艺术陈列"],["MEMORIES","回忆","digital photo album · details I'd missed","电子相册、我忽略的细节"],["ADMIRE","欣赏","patience · everyday beauty","耐心、日常之美"]],"Q20":[["SAVE UP","攒钱","first smartwatch","第一块智能手表"],["PLAN","计划","exercise and sleep · fixed amount · payday","运动和睡眠、固定金额、发薪日"],["CUT COSTS","节省","cut back on online shopping · cook · less takeout","减少网购、做饭、少外卖"],["BUY","购买","Apple Store · features · choosing a model · prices · sizes · cheaper models","苹果店、功能、选型号、比价、尺寸、便宜款"],["PROUD","自豪","own savings · every single day","自己的积蓄、每天使用"]],"Q21":[["GERMANY","德国","bottle-deposit system · environmental rule","瓶子押金制度、环保规定"],["DEPOSIT","押金","read online · small deposit · machines · money back","网上得知、小额押金、机器、退钱"],["CONVENIENT","方便","no special trip · front doors · bag · weekly shopping · scans · ticket","不用专程去、入口、袋子、每周购物、扫描、小票"],["BETTER HABITS","更好的习惯","keep empty bottles · plastic waste","保留空瓶、减少塑料垃圾"],["WIN-WIN","双赢","deposit back · cleaner streets · similar system in my country","退押金、街道更干净、希望国内也有"]],"Q22":[["BOOK","故事书","picture storybook · Zootopia · after the movie","绘本、疯狂动物城、看完电影后"],["CHARACTERS","角色","Judy rabbit · police officer · size · Nick fox · judged unfairly","兔子警官、体型、狐狸尼克、被偏见对待"],["TEAM UP","合作","tough case · don't trust · argue · work together · solve the problem","棘手案件、不信任、争吵、合作、破案"],["LESSON","主题","unfair ideas · proves herself · background · colourful pages · funny jokes","偏见、证明自己、出身、彩页、笑点"],["MEMORABLE","难忘","challenge fixed ideas · true friends","打破刻板印象、真正的朋友"]],"Q23":[["WAIT","等待","over an hour · concert-ticket seller","超过一小时、演唱会门票卖家"],["PLAN","计划","Hong Kong · group chat · split up the jobs · tickets, hotel and flights","香港、群聊、分工、门票酒店机票"],["FIRST REPLY","最初回复","second-hand app · still free? · replied super fast","二手App、还有票吗、秒回"],["NO REPLY","没回复","went quiet · selling out · refreshing · new seller","突然沉默、票快卖光、刷新、换卖家"],["RESULT","结果","smoothly · super nervous · leave extra time","顺利、紧张、预留时间"]],"Q24":[["AD","广告","Mid-Autumn · Yuqi","中秋、宋雨琦"],["PRODUCT","产品","social media · DIY mooncake set · ingredients · mould with logo","社交媒体、DIY月饼盒、材料、带标志的模具"],["DEMO","展示","opened the box · sweet filling · stamp the logo · cooking class","开箱、甜馅、压标志、烹饪课"],["TRY IT","亲手尝试","watched twice · ordered · messy · smiled","看两遍、下单、手忙脚乱、笑"],["EFFECT","效果","clever · same fun activity as the singer","巧妙、体验偶像的同款活动"]],"Q25":[["TEAM","团队","two close friends · concert trip","两位好友、演唱会旅行"],["DIVIDE","分工","Hong Kong · group chat · tickets · hotel and flights","香港、群聊、门票、酒店和机票"],["FIRST REPLY","最初回复","second-hand app · still free? · replied super fast","二手App、还有票吗、秒回"],["SOLVE","解决","went quiet · refreshing · new seller · double-checked flights and hotel","突然沉默、刷新、换卖家、核对机票酒店"],["TOGETHER","合作","smoothly · splitting the work · solved together","顺利、分工、共同解决"]],"Q26":[["NEW LAW","新法律","rewards · returning empty plastic bottles","奖励、归还空塑料瓶"],["MODEL","参考","Germany · deposit · machines · money back","德国、押金、机器、退钱"],["MY VERSION","我的方案","scan an app · points · discount · choices","扫码、积分、折扣、不限制选择"],["HABIT","习惯","small reward · front doors · bag · weekly shopping","小奖励、入口、袋子、每周购物"],["IMPACT","影响","plastic waste · single-use drinks · realistic law","减少塑料垃圾、一次性饮料、切实可行"]],"Q27":[["EARLY START","早起","three in the morning · Hong Kong","凌晨三点、香港"],["PLAN","计划","overtime · might not stay together · hotel","加班、组合可能不再一起活动、酒店"],["CHANGE","变动","urgent work · day off · trains sold out · early flight","紧急工作、请假、火车票售罄、早班机"],["WAKE UP","起床","packed · three alarms · half asleep · hot coffee · tiring","打包、三个闹钟、半睡半醒、热咖啡、累"],["WORTH IT","值得","on time · work could wait · wouldn't happen again","准时、工作可以等、演出不会重来"]],"Q28":[["POPULAR FRIEND","受欢迎的朋友","Claire · ten years","Claire、十年"],["HELPFUL","乐于助人","math homework · step by step · patient","数学作业、一步一步教、耐心"],["THOUGHTFUL","体贴","hotels · listens · remembers drinks","酒店、倾听、记住饮品"],["RELAXED","自在","never the centre of attention · really busy · checks in on friends","不抢风头、忙碌时也关心朋友"],["TRUST","信任","warm · helpful · easy-going · trusts","温暖、乐于助人、随和、值得信赖"]],"Q29":[["GOOD SERVICE","优质服务","Apple Store · smartwatch","苹果店、智能手表"],["LOST","迷茫","Guangzhou · a year ago · exercise and sleep · which model?","广州、一年前、运动与睡眠、不知道选哪款"],["TRY ON","试戴","asked what I planned to use it for · features · sizes · wiped screens","询问用途、介绍功能、试戴尺寸、擦屏幕"],["NO PRESSURE","没有压力","cheaper models · didn't push or rush · explained clearly · no hard tech words","推荐便宜款、不推销不催促、清楚解释、不用难懂术语"],["SET UP","设置","basic settings · sleep data · first smartwatch","基础设置、睡眠数据、第一块智能手表"],["HAPPY","满意","well looked after · happy and confident","被照顾得周到、开心且有信心"]],"Q30":[["EVENING","夜晚","K-pop concert · Hong Kong · two close friends","K-pop演唱会、香港、两位好友"],["BEFORE","演出前","three of us · fans · dinner · light sticks · photos","我们三人、粉丝、晚餐、应援棒、照片"],["CONCERT","演出","lights · cheering · singing along · old hit","灯光、欢呼、合唱、老歌"],["AFTER","演出后","nine other fans · café · videos · cheeks hurt","九位其他粉丝、咖啡馆、视频、笑到脸疼"],["MEMORABLE","难忘","tired yet happy · new friends","累但开心、新朋友"]],"Q31":[["MOVIE","电影","Zootopia 2 · weekend evening · loved the first movie","疯狂动物城2、周末晚上、喜欢第一部"],["HIGH HOPES","高期待","new case · new characters · fresh and warm first film","新案件、新角色、第一部新鲜温暖"],["CONFUSED","困惑","old history · new names · lost track","旧历史、新名字、跟不上"],["LESS FUN","不够有趣","missed funny jokes · argument · split up · fewer jokes","怀念笑点、争吵、分开、笑点少"],["DISAPPOINTED","失望","colourful city · too slow · wouldn't watch again","色彩丰富的城市、节奏慢、不想重看"]],"Q32":[["TECHNICAL TALK","专业话题","pottery · technical details · wasn't interested","陶艺、技术细节、不感兴趣"],["HARD TO FOLLOW","难跟上","creative pieces · clay types · oven temperatures · finished pieces","创意作品、泥土种类、窑炉温度、成品"],["POLITE LISTENING","礼貌倾听","eyes lit up · nodding · mind drifted · phone photos","对方兴奋、点头、走神、手机照片"],["RELIEVED","松口气","impatient · waited · sip of water · admitted · weekend plans","不耐烦、礼貌等待、喝水、坦白、换成周末话题"]],"Q33":[["ORGANISED","有条理","Claire · ten years · group projects","Claire、十年、小组项目"],["CHECKLIST","清单","tiny steps · drawings · ticked off · on time","小步骤、图稿、勾选、准时"],["FLEXIBLE PLANS","灵活计划","to-do list · trains and hotels · never packs every hour · must-do · open time","待办清单、火车酒店、不排满时间、必做事项、留白"],["CALM","冷静","delayed · rain · adjusts · flexible","延误、下雨、调整、灵活"]],"Q34":[["CHALLENGE","挑战","younger sister · solo trip abroad · shy","妹妹、独自出国、害羞"],["FEAR","担忧","K-pop fan meeting · South Korea · nervous · airport alone","K-pop见面会、韩国、紧张、独自去机场"],["PREPARE","准备","safe hotel · visa · route · Korean address · folder · customs","安全酒店、签证、路线、韩文地址、文件夹、海关"],["SUCCEED","成功","map apps · selfie · dealt with problems calmly","地图App、自拍、冷静处理问题"],["PROUD","自豪","more confident · facing her fear","更自信、直面恐惧"]],"Q35":[["VISIT","拜访","Claire's apartment · Guangzhou · wouldn't live there","Claire的公寓、广州、不想住"],["COZY","舒适","one-bedroom · balcony · tomato plants · drawings","一居室、阳台、番茄、画作"],["HANG OUT","相聚","cold drink · sketches · tomato photos","冷饮、草图、番茄照片"],["TOO TIGHT","太小","crowded · sketchbooks · paintbrushes · hardly any closet space","拥挤、速写本、画笔、几乎没衣柜空间"],["MY NEEDS","我的需求","relax and catch up · bigger · storage · separate desk","放松聊天、更大、收纳、独立书桌"]],"Q36":[["LANGUAGES","语言","Claire · English · Japanese","Claire、英语、日语"],["ENGLISH","英语","not just word lists · Friends · out loud · chats online · hotel check-in","不只背单词、老友记、大声练、线上聊天、酒店入住"],["JAPANESE","日语","app · fifteen minutes · notebook · ordering ramen","App、15分钟、笔记本、点拉面"],["MISTAKES","错误","misses a word · asks them to say it again","没听懂、请对方再说一遍"],["HABIT","习惯","connect with people · fun daily habit","与人交流、有趣的每日习惯"]],"Q37":[["MATCH","比赛","women's ice hockey · Canada vs US · Vancouver","女子冰球、加拿大对美国、温哥华"],["ATMOSPHERE","气氛","chilly · thick coats · hot chocolate · jerseys · cheered","寒冷、厚外套、热巧克力、球衣、欢呼"],["LEARN RULES","了解规则","first time · black puck · fast · basic rules","第一次、黑色冰球、速度快、基本规则"],["DRAMA","赛况","falling behind · calm captain · cheering on · lost · never give up","落后、冷静队长、鼓励队友、输了、不放弃"],["IMPRESSION","印象","amazing energy · watch more ice hockey","活力、想看更多冰球"]],"Q38":[["PLAN","计划","last-minute change · Hong Kong K-pop concert","临时变更、香港演唱会"],["REASON","动机","overtime · might not stay together · hotel","加班、组合可能不再一起活动、酒店"],["CHANGE","变动","urgent work · day off · trains sold out · early flight","紧急工作、请假、火车票售罄、早班机"],["EARLY START","早起","three in the morning · three alarms · half asleep · tiring","凌晨三点、三个闹钟、半睡半醒、累"],["RESULT","结果","on time · remaining work later · worth it","准时、之后完成剩余工作、值得"]],"Q39":[["GARDENER","种菜的人","Claire · tomatoes · balcony · green corner","Claire、番茄、阳台、绿色角落"],["FIRST FRUIT","首次结果","photo · size of grapes · proud","拍照、葡萄大小、自豪"],["ROUTINE","日常","watering can · leaves · morning sun · red tomatoes · salad","浇水壶、叶子、晨光、红番茄、沙拉"],["JOY","快乐","tiny seed · cold drinks · chat","小种子、冷饮、聊天"],["PEACEFUL","平静","peaceful daily hobby · little rewards","平静的日常爱好、小收获"]],"Q40":[["VIDEO","视频","local pottery market · Guangzhou","当地陶艺市集、广州"],["HOOK","吸引","social media · after work · almost scrolled past · colourful pieces","社交媒体、下班后、差点划走、彩色作品"],["DETAILS","细节","local makers · wet clay · cups · clay figures · background music","本地创作者、捏泥、杯子、泥塑、背景音乐"],["REWATCH","重看","shiny cup · makers' hands · watched twice · favourites","闪亮的杯子、创作者的手、看两遍、收藏"],["INSPIRED","启发","old bowls · young makers · visit in person","老碗、年轻创作者、想亲自去"]],"Q41":[["INTERVIEW","采访","Soyeon · YouTube","田小娟、YouTube"],["BACKGROUND","背景","Hong Kong concert · fans for years · behind the scenes","香港演唱会、多年粉丝、幕后"],["PRESSURE","压力","2022 comeback · late at night · subtitles · member left · new album","2022回归、深夜、字幕、成员离开、新专辑"],["REBUILD","重建","calm and steady · from zero · stayed strong · honest","冷静稳定、从零开始、坚强、真诚"],["RESPECT","敬佩","stage shows · real story · more meaningful","舞台、真实故事、更有意义"]],"Q42":[["CRAFTSWOMAN","手工艺人","pottery studio · by hand · traditional pottery","陶艺工作室、手工、传统陶艺"],["CREATE","制作","old Chinese bowls · colourful cups · clay figures · modern colours","中国老碗、彩色杯子、泥塑、现代色彩"],["SKILL","技巧","shapes · glaze · hot oven · flat bottom · fix a bad shape","造型、釉色、窑炉、平底、修正形状"],["LEARN","学习","local museums · never just copies · fresh shapes and colours","本地博物馆、不照搬、新造型与色彩"],["ADMIRE","欣赏","skilled and careful · simple clay into something special","熟练细心、化普通为特别"]],"Q43":[["HAPPY FRIEND","快乐的朋友","Claire · ten years · simple things","Claire、十年、小事"],["SMALL JOYS","小快乐","first tomatoes · photo · really happy","第一批番茄、照片、开心"],["EVERYDAY","日常","big smile · coffee · bike ride · bus delayed · warm-tea stop","大笑容、咖啡、骑行、公交延误、喝热茶"],["ATTITUDE","态度","not huge events · draws · tomato plants · stickers","不等大事、画画、番茄、贴纸"],["WHY","喜欢原因","good mood spreads · feel lighter","好心情传递、感觉轻松"]],"Q44":[["DIFFICULT TASK","困难任务","younger sister · solo trip abroad · shy","妹妹、独自出国、害羞"],["WORRY","担忧","K-pop fan meeting · South Korea · nervous · alone","K-pop见面会、韩国、紧张、独自旅行"],["PREPARE","准备","safe hotel · visa · route · Korean address · neat folder","安全酒店、签证、路线、韩文地址、文件夹"],["SUCCESS","成功","map apps · selfie · dealt with problems calmly","地图App、自拍、冷静处理问题"],["BRAVE","勇敢","more confident · prepared carefully · brave enough to try","更自信、仔细准备、勇于尝试"]],"Q45":[["DECISION","决定","day off · Hong Kong concert · happy","请假、香港演唱会、开心"],["PLAN","计划","overtime · might not stay together · hotel","加班、组合可能不再一起活动、酒店"],["PROBLEM","问题","urgent work · day off · trains sold out · early flight","紧急工作、请假、火车票售罄、早班机"],["EARLY START","早起","three in the morning · three alarms · half asleep · tiring","凌晨三点、三个闹钟、半睡半醒、累"],["HAPPY RESULT","开心结果","on time · caught up on work · glad","准时、补完工作、庆幸"]],"Q46":[["OLD BELIEF","旧想法","important opinion · taking time off work","重要想法、休假"],["CONFLICT","冲突","work first · felt wrong · might not stay together · hotel","工作优先、觉得请假不对、组合可能不再一起活动、酒店"],["DECISION","决定","urgent work · day off · trains sold out · early flight · three in the morning","紧急工作、请假、火车票售罄、早班机、凌晨三点"],["EXPERIENCE","体验","tiring · on time · lights · cheering · singing along","累、准时、灯光、欢呼、合唱"],["NEW BELIEF","新想法","remaining work · wasn't wrong · happy plans outside work","完成剩余工作、休假没错、工作之外的快乐计划"]],"Q47":[["RECOMMEND","推荐","Dafu Mountain · lake · Guangzhou","大夫山、湖、广州"],["SCENERY","风景","weekend morning · cool · hills · trees · like a mirror","周末早晨、凉快、山、树、镜面湖水"],["ACTIVITIES","活动","rent bikes · birds · breeze · photos","租车、鸟、微风、拍照"],["GENTLE WALK","散步","shady benches · gentle walk · chatting","阴凉长椅、散步、聊天"],["YOUR PACE","自己的节奏","go early · bottle of water · no need to rush · at your own pace","早去、带水、不用赶、自己的节奏"]],"Q48":[["DECISION","决定","day off · Hong Kong concert","请假、香港演唱会"],["PLAN","计划","overtime · might not stay together · hotel","加班、组合可能不再一起活动、酒店"],["PROBLEM","问题","urgent work · day off · trains sold out · early flight","紧急工作、请假、火车票售罄、早班机"],["EARLY START","早起","three in the morning · three alarms · half asleep · tiring","凌晨三点、三个闹钟、半睡半醒、累"],["LESSON","收获","on time · not to say no right away · shakes up my routine","准时、不要马上拒绝、打乱日常安排"]],"Q49":[["FESTIVAL FOOD","节日食物","snow-skin mooncakes · Mid-Autumn","冰皮月饼、中秋"],["TASTE","口味","soft cool skin · red bean · mango · mould · family reunion","柔软冰凉外皮、红豆、芒果、模具、团圆"],["MAKE","制作","mum · wrap filling · mould · too hard · strange shape · more gently","妈妈、包馅、模具、用力过猛、变形、轻按"],["SHARE","分享","small pieces · hot tea · not too sweet","小块、热茶、不太甜"],["MEMORY","回忆","warm evenings with my family","与家人共度的温暖夜晚"]],"Q50":[["BUSINESS","生意","Claire · online art platform · ten years","Claire、线上艺术平台、十年"],["SOLUTION","方案","picture on wall · independent artists · upload a room photo · preview","墙上挂画、独立艺术家、上传房间照片、预览"],["START SMALL","从小做起","few artists · social media · late at night · young painter's very first piece","少数艺术家、社交媒体、深夜回复、年轻画家售出第一件作品"],["GROWTH","成长","grew the team · art shows overseas · user feedback","扩大团队、海外艺术展、用户反馈"],["SUCCESS","成功","artists and buyers · real problem · never stops improving","艺术家与买家、解决真实问题、持续改善"]],"Q51":[["CHILDHOOD FRIEND","发小","Claire · ten years · draw after class","Claire、十年、课后画画"],["SCHOOL","学校","art projects · snacks · pencils · checklist · drawings","艺术项目、零食、铅笔、清单、图稿"],["NOW","现在","busy jobs · coffee · cycling · lake · photo album","工作忙、咖啡、骑行、湖、相册"],["CATCH UP","叙旧","don't see each other often · never awkward · old school photos","见面少、从不尴尬、旧校园照片"],["BOND","感情","creating together · sharing new moments","一起创作、分享新时刻"]],"Q52":[["TALL BUILDING","高建筑","K11 · weekdays · new exhibition · shops and office floors","K11、工作日、新展览、商店和办公楼"],["LOOK","外观与内部","modern tower · landmark · artworks · lights · creative","现代高楼、地标、艺术品、灯光、创意"],["ACTIVITIES","活动","iced coffee · big window · chat · photos · metro","冰咖啡、大窗户、聊天、照片、地铁"],["WHY","喜欢原因","different artists · fresh exhibitions · keep changing","不同艺术家、新展览、不断变化"]],"Q53":[["HAPPY BOOK","开心的书","picture storybook · Zootopia · after the movie","绘本、疯狂动物城、看完电影后"],["CHARACTERS","角色","Judy rabbit · police officer · size · Nick fox · judged unfairly","兔子警官、体型、狐狸尼克、被偏见对待"],["TEAM UP","合作","tough case · don't trust · argue · work together · solve the problem","棘手案件、不信任、争吵、合作、破案"],["LESSON","主题","unfair ideas · proves herself · background · bright pages · funny jokes","偏见、证明自己、出身、明亮彩页、笑点"],["GOOD MOOD","好心情","true friends · crack the case · sweet ending","真正朋友、破案、温暖结局"]],"Q54":[["HEALTHY FRIEND","健康的朋友","Claire · ten years · simple habits","Claire、十年、简单习惯"],["MORNING","早晨","warm water · stretching · ten minutes · workout · afternoon instead of skipping","温水、拉伸、十分钟、运动、忙时改下午而不跳过"],["NIGHT","夜晚","phone away · reads · to-do list · balanced meals · sleep","放下手机、阅读、待办清单、均衡饮食、睡眠"],["SMALL HABITS","小习惯","no strict diets · no three-hour gym · tiring workdays","不严格节食、不长时间健身、忙碌日也能坚持"],["ADMIRE","欣赏","flexible · realistic · keep going for years","灵活、实际、长期坚持"]],"Q55":[["HELP","帮助","younger sister · solo trip to South Korea","妹妹、独自去韩国"],["WORRY","担忧","K-pop fan meeting · nervous · alone","K-pop见面会、紧张、独自旅行"],["PREPARE","协助准备","encouraged · safe hotel · visa · route · Korean address · folder · phone on","鼓励、安全酒店、签证、路线、韩文地址、文件夹、手机开机"],["SUCCESS","成功","map apps · selfie · more confident","地图App、自拍、更自信"],["INDEPENDENT","独立","support without taking over · independent","支持而不包办、更加独立"]],"Q56":[["ATHLETE","运动员","Poulin · Canadian captain · ice hockey · Vancouver","Poulin、加拿大队长、冰球、温哥华"],["FIRST MATCH","初次观赛","black puck · fast · basic rules","黑色冰球、速度快、基本规则"],["LEADERSHIP","领导力","falling behind · calm · cheering on · lost · never give up","落后、冷静、鼓励队友、输了、不放弃"],["RESEARCH","了解","looked her up · three gold medals · kids' sports programmes","查资料、三枚金牌、儿童运动项目"],["ADMIRE","钦佩","keeps her team going when things get tough","困难时带领团队继续前进"]],"Q57":[["CREATIVE FRIEND","有创意的朋友","pottery studio · weekend workshop · craft market","陶艺工作室、周末体验课、手工市集"],["CREATE","制作","traditional patterns · never copies · colourful cups · clay figures · glaze · oven · fix shapes","传统图案、不照搬、彩色杯子、泥塑、釉色、窑炉、修正造型"],["IMPROVISE","灵活创作","rabbit · too round · round ears · cute bear","兔子、太圆、圆耳朵、变成小熊"],["INSPIRED","启发","mistakes into brand-new ideas · designer","把错误变成新创意、作为设计师很欣赏"]],"Q58":[["DIFFICULT WATCH","难用的手表","smartwatch · hard to use","智能手表、难用"],["SET UP","初次设置","Apple Store · exercise and sleep · basic buttons · set it up · confused at home","苹果店、运动与睡眠、基础按钮、设置、回家困惑"],["PROBLEMS","问题","tiny icons · hidden settings · accidentally changing watch face · vibrating nonstop · can't turn off · activity rings · sleep reports","小图标、隐藏设置、误触表盘、不停震动、不会关、活动圆环、睡眠报告"],["LEARN","学习","only check the time · beginner guides · one feature at a time","只会看时间、新手指南、逐个尝试功能"],["CONFIDENT","有信心","frustrating at first · helpful daily routine","开始很挫败、现在融入日常"]]};
let storyBilingual=false;
function renderStoryBackbone(t){
  const el=$('#chain'), nodes=STORY_BACKBONES[t.q];
  el.classList.add('story-backbone');
  if(!nodes){el.textContent=t.chain||'';return;}
  el.innerHTML='<div class="story-head"><strong>故事骨干</strong><button type="button" class="story-lang" aria-pressed="'+storyBilingual+'">'+(storyBilingual?'中英 · EN / 中文':'英文 · EN')+'</button></div><div class="story-path">'+nodes.map(([en,cn,detail,zh])=>'<div class="story-step"><div class="story-node"><strong>'+esc(en)+'</strong>'+(storyBilingual?'<span class="story-zh">'+esc(cn)+'</span>':'')+'</div><div class="story-detail"><span>'+esc(detail)+'</span>'+(storyBilingual?'<span class="story-zh">'+esc(zh)+'</span>':'')+'</div></div>').join('')+'</div>';
  el.querySelector('.story-lang').onclick=()=>{storyBilingual=!storyBilingual;renderStoryBackbone(t);el.querySelector('.story-lang').focus({preventScroll:true});};
}
function pagerOrder(){return GROUPS.flatMap(g=>g.topics.map(t=>({g,t})));}
function pagerTarget(step){const order=pagerOrder();const idx=order.findIndex(x=>x.g.id===selectedGroup&&x.t.q===selectedQ);return idx<0?null:order[idx+step];}
function updateStoryPager(){
  const order=pagerOrder(),idx=order.findIndex(x=>x.g.id===selectedGroup&&x.t.q===selectedQ);
  const prev=order[idx-1],next=order[idx+1];
  for(const [id,target,step] of [['prevGroup',prev,-1],['nextGroup',next,1]]){
    const button=document.getElementById(id);
    button.disabled=!target;
    const same=target&&target.g.id===selectedGroup;
    const label=step<0?(same?'上一题':'上一组'):(same?'下一题':'下一组');
    button.textContent=step<0?'← '+label:label+' →';
    button.title=target?label+'：'+target.t.zh:step<0?'已是第一题':'已是最后一题';
    button.setAttribute('aria-label',button.title);
  }
  $('#groupProgress').textContent=(idx+1)+' / '+order.length+' 题';
}

function moveGroup(step){
  const savedX=window.scrollX,savedY=window.scrollY;
  const target=pagerTarget(step);
  if(!target)return;
  selectedGroup=target.g.id;
  selectedQ=target.t.q;
  // Group navigation uses the full ordered sidebar, even after a search.
  $('#search').value='';
  save();
  render();
  window.scrollTo(savedX,savedY);
  requestAnimationFrame(()=>window.scrollTo(savedX,savedY));
  // Keep the newly highlighted group visible in the independently scrolling sidebar.
  const active=$('#nav').querySelector('.nav-btn.on');
  const sidebar=$('#topicSidebar');
  if(active){
    const nav=$('#nav');
    const container=(nav.scrollHeight>nav.clientHeight+3)?nav:sidebar;
    if(container.scrollHeight>container.clientHeight+3){
      const a=active.getBoundingClientRect(),c=container.getBoundingClientRect();
      if(a.top<c.top+12)container.scrollTop+=a.top-c.top-12;
      else if(a.bottom>c.bottom-12)container.scrollTop+=a.bottom-c.bottom+12;
    }
  }
  // Preserve reading position when switching story groups.
}

function render(){
  hideTools();const g=group();if(!g)return;const t=topic();selectedQ=t.q;
  buildNav($('#search').value.trim());
  $('#index').textContent='语料组 '+String(GROUPS.indexOf(g)+1).padStart(2,'0')+' / '+GROUPS.length;
  $('#category').textContent=g.topics.length+' 题';
  updateStoryPager();
  $('#title').textContent=g.title;$('#story').textContent='故事母版：'+g.story;
  $('#memory').innerHTML='<span class="memory-title">母版中文链</span>'+esc(g.memory).replaceAll('→',' → ');
  const topics=$('#topics');topics.innerHTML='';
  g.topics.forEach(x=>{const b=document.createElement('button');b.className='topic'+(x.q===t.q?' on':'');b.innerHTML='<b>'+x.q+'</b>'+esc(x.zh);b.onclick=()=>{selectedQ=x.q;save();render()};topics.appendChild(b)});
  const cueHtml=(t.cue||[]).length?'<div class="cue-title">You should say:</div><ul class="cue-list">'+t.cue.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'';
  // Explicit provenance: cue bullets are meaning-aligned study wording,
  // not claimed to be an exact transcription of 爱听写 screenshot cards.
  const cueSource=t.cueSourceKind==='user-screenshot'
    ? '<div class="cue-source">题卡来源：你提供的截图 · 按原图提示点核对</div>'
    : t.cueSource&&t.cueVerified
    ? '<div class="cue-source">根据公开回忆题卡核对 · 提示点为同义整理 · <a href="'+esc(t.cueSource)+'" target="_blank" rel="noopener noreferrer">查看题卡来源</a></div>'
    : '<div class="cue-source">补充题卡：尚未找到可核验的原始提示点，现为练习版</div>';
  $('#prompt').innerHTML='<b>'+t.q+' · '+esc(t.zh)+'</b>'+esc(t.en)+cueHtml+cueSource;
  renderStoryBackbone(t);
  $('#answerTitle').textContent=(boldOnly?'加粗内容 · 原答案 ':'完整答案 · ')+wordCount(g,t)+' words';
  const zhParts=window.P2_2026Q4_ZH_PARAGRAPHS?.[t.q]||
    (window.P2_2026Q4_ZH_TRANSLATIONS?.[t.q]||'').split('\n').filter(Boolean);
  $('#zhTranslation').innerHTML=zhParts.map(s=>'<p>'+esc(s)+'</p>').join('');
  $('#zhTranslation').hidden=!zhParts.length;

  $('#mineBoldSource').classList.toggle('on',boldSource==='mine');
  $('#recommendedBoldSource').classList.toggle('on',boldSource==='recommended');
  const btn=$('#boldOnlyToggle');btn.textContent=boldOnly?'显示完整答案':'只看加粗';btn.classList.toggle('on',boldOnly);

  const answer=$('#answer');
  const ps=parts(g,t).map((p,i)=>{
    const key=t.q+':'+p.source;
    if(boldOnly){
      const html=boldOnlyHtml(p.text,key,t);
      return html?'<p class="bold-only-paragraph'+(p.type==='flex'?' flex':'')+'">'+html+'</p>':'';
    }
    const klass='answer-paragraph '+p.type+(p.adjusted?' adjusted':'');
    return '<p class="'+klass+'" data-key="'+key+'">'+marked(p.text,key,t)+'</p>';
  }).filter(Boolean);
  const emptyText=boldSource==='recommended'?'当前答案没有可生成的推荐加粗。':'当前答案还没有我的加粗内容。请先显示完整答案并选中文字加粗。';
  answer.innerHTML=ps.length?ps.join(''):'<div class="bold-empty">'+emptyText+'</div>';
  document.title=t.q+' '+t.zh+'｜IELTS Part 2 2026 Sep–Dec';
}

function setBoldSource(source){
  boldSource=source;boldOnly=false;save();window.getSelection()?.removeAllRanges();render();
}
function exportBold(){
  const backup={app:'ielts-part2-memory-2026q4',version:1,exportedAt:new Date().toISOString(),boldRanges:boldState};
  const blob=new Blob([JSON.stringify(backup,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='ielts-part2-2026q4-bold-'+new Date().toISOString().slice(0,10)+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  $('#backupStatus').textContent='已导出加粗记录';
}
async function importBold(file){
  if(!file)return;const backup=JSON.parse(await file.text());if(backup?.app!=='ielts-part2-memory-2026q4'||!backup.boldRanges)throw new Error('不是这个页面导出的备份');
  boldState=backup.boldRanges;persist();boldSource='mine';boldOnly=false;save();render();$('#backupStatus').textContent='已导入加粗记录';
}
function validate(){
  const topics=GROUPS.flatMap(g=>g.topics);if(topics.length!==58)throw new Error('题目数不是 58');
  const ids=topics.map(t=>t.q);if(new Set(ids).size!==58)throw new Error('题号重复');
  for(let i=1;i<=58;i++){const q='Q'+String(i).padStart(2,'0');if(!ids.includes(q))throw new Error('缺少 '+q)}
  const incomplete=topics.filter(t=>!t.chain||!Array.isArray(t.cue)||t.cue.length<3);if(incomplete.length)throw new Error('题目展开不完整：'+incomplete.map(t=>t.q).join(','));
}
try{
  validate();$('#statTopics').textContent='58';$('#statStories').textContent=String(uniqueStories());$('#statGroups').textContent=String(GROUPS.length);
  if(!GROUPS.some(g=>g.id===selectedGroup)){selectedGroup=GROUPS[0].id;selectedQ=GROUPS[0].topics[0].q}
  $('#search').addEventListener('input',e=>buildNav(e.target.value.trim()));
  $('#prevGroup').addEventListener('click',()=>moveGroup(-1));
  $('#nextGroup').addEventListener('click',()=>moveGroup(1));
  $('#mineBoldSource').addEventListener('click',()=>setBoldSource('mine'));
  $('#recommendedBoldSource').addEventListener('click',()=>setBoldSource('recommended'));
  $('#boldOnlyToggle').addEventListener('click',()=>{boldOnly=!boldOnly;render()});
  $('#exportBold').addEventListener('click',exportBold);
  $('#importBold').addEventListener('click',()=>$('#importBoldFile').click());
  $('#importBoldFile').addEventListener('change',async e=>{const f=e.target.files?.[0];e.target.value='';try{await importBold(f)}catch(err){$('#backupStatus').textContent=err.message;$('#backupStatus').classList.add('error')}});
  $('#answer').addEventListener('mouseup',()=>scheduleTools(0));$('#answer').addEventListener('touchend',()=>scheduleTools(300),{passive:true});
  document.addEventListener('selectionchange',()=>{
    if(Date.now()<selectionToolsMutedUntil)return;
    const s=window.getSelection();
    if(s&&!s.isCollapsed)scheduleTools(200);
  });
  $('#boldToggle').addEventListener('mousedown',e=>e.preventDefault());$('#boldToggle').addEventListener('click',()=>toggleBold(selectionInfo));
  document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='b'){const info=captureSelection();if(info){e.preventDefault();toggleBold(info)}}});
  document.addEventListener('mousedown',e=>{if(!e.target.closest('#selectionTools')&&!e.target.closest('#answer'))hideTools()});
  render();
}catch(err){console.error(err);$('#card').style.display='none';$('#empty').style.display='block';$('#empty').textContent='加载失败：'+err.message}



// Region tabs intentionally separate the title-only non-mainland question list.
(function initRegionTabs(){
  const root=$('.app'),main=$('#regionMain'),foreign=$('#regionForeign');
  if(!root||!main||!foreign)return;
  const select=region=>{
    const isForeign=region==='foreign';
    root.classList.toggle('foreign-mode',isForeign);
    main.classList.toggle('on',!isForeign);
    foreign.classList.toggle('on',isForeign);
    main.setAttribute('aria-selected',String(!isForeign));
    foreign.setAttribute('aria-selected',String(isForeign));
    storage.set('p2-2026q4-region',isForeign?'foreign':'mainland');
    if(isForeign){document.title='非大陆题库（14题）｜IELTS Part 2 2026 Sep–Dec'}
    else{render()}
  };
  main.addEventListener('click',()=>select('mainland'));
  foreign.addEventListener('click',()=>select('foreign'));
  select(linkedQuestion?'mainland':(storage.get('p2-2026q4-region')==='foreign'?'foreign':'mainland'));
})();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(err => {
      console.warn("Offline mode registration failed:", err);
    });
  });
}
