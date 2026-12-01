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
const STORY_BACKBONES={"Q01":[["ART MALL","艺术商场","K11 · downtown Guangzhou · shops & offices","广州中心、商店和办公楼"],["DISCOVER","发现","friend · cool art · new exhibition","朋友推荐艺术与新展览"],["LOOK","外观与内部","modern tower · artworks · colourful lights","现代高楼、艺术品和彩灯"],["HANG OUT","休闲","iced coffee · chat · photos","冰咖啡、聊天、拍照"],["WHY I LIKE IT","喜欢原因","art in everyday life · metro","日常艺术、地铁便利"]],"Q02":[["TRIP","短途旅行","Dafu Mountain · friend · cycling","大夫山、朋友、骑行"],["WRONG TIME","时间不合适","prefer mornings · free after lunch","喜欢早上、只能午饭后去"],["RIDE","骑车","rent bikes · lake · deeper into park","租车、湖边、深入公园"],["HEAT","炎热","sweaty · bugs · shade","出汗、虫子、找阴凉"],["ESCAPE","离开","cool café","去凉爽的咖啡馆"]],"Q03":[["CROWDED","拥挤","K11 · weekend afternoon","K11、周末下午"],["PACKED","人挤人","stairs · lifts · food area · no seat","楼梯、电梯、餐区、没座位"],["WANDER","闲逛","chain stores · under repair","连锁店、装修"],["WASTE TIME","耗时间","two hours · nothing · long line","两小时、没买东西、排长队"],["PREFER WEEKDAYS","偏好工作日","noise · stressful · weekday mornings","吵闹、有压力、工作日早晨"]],"Q04":[["POTTERY","陶艺","pottery history · studio","陶艺历史、工作室"],["HISTORY","了解历史","dynasties · museums · Song & Ming","朝代、博物馆、宋明"],["RECOGNISE","辨认","at a glance · curve · glaze","一眼识别、曲线、釉色"],["CREATE","创作","traditional ideas · modern cup · clay figure","传统灵感、现代杯子、泥塑"],["ADMIRE","欣赏","by hand · different eras","手工、不同年代"]],"Q05":[["CHILDHOOD","童年","snow-skin mooncakes · Mid-Autumn · mum","冰皮月饼、中秋、妈妈"],["LEARN","学习","wrap filling · mould · pattern","包馅、模具、压花"],["MISTAKE","失误","too hard · strange shape · sticky","用力过猛、变形、粘手"],["TRY AGAIN","重试","gently · fridge","轻轻按压、放冰箱"],["PROUD","自豪","patient · learned a skill","学会技能、耐心"]],"Q06":[["OLDER FRIEND","年长朋友","pottery studio · workshop","陶艺工作室、体验课"],["TRY","尝试","clay rabbit · too round","泥兔子、太圆"],["ENCOURAGE","鼓励","round ears · cute bear · try again","圆耳朵、小熊、再试"],["CONNECT","相处","proud · chat · silly","自豪、聊天、趣事"],["RESPECT","尊敬","patient · mistakes","耐心对待错误"]],"Q07":[["CONCERT","演唱会","K-pop · Hong Kong · fans","K-pop、香港、粉丝"],["EXCITEMENT","兴奋","dinner · lights · cheering","晚餐、灯光、欢呼"],["LOUD","嘈杂","singing along · shouted · hardly hear","合唱、喊叫、听不清"],["EVEN LOUDER","更响","mics · lyrics · bass shaking","麦克风、歌词、低音震动"],["FUN","开心","tired · less stress","累、释放压力"]],"Q08":[["NEW LAW","新法律","rewards · plastic bottles","奖励、塑料瓶"],["IDEA","灵感","Germany · deposit · money back","德国、押金、退钱"],["HOW","实施","scan · app · points · discount","扫码、App、积分、折扣"],["WHY","原因","choices · plastic waste","选择、减少塑料垃圾"],["EASY HABIT","日常习惯","bag by front door · weekly shopping","门口放袋子、每周购物"]],"Q09":[["BATTERY","电池问题","smartwatch · battery drained fast","智能手表、耗电快"],["NOTICE","发现","steps · twenty percent by dinner","步数、晚饭时剩20%"],["TRY TO FIX","排查","restart · apps · broken?","重启、应用、怀疑坏了"],["SOLUTION","解决","free fix · same bug · update","免费修理、相同故障、更新"],["RELIEVED","放心","lasted all day","续航一整天"]],"Q10":[["LOCAL NEWS","当地新闻","Guangzhou pottery market · social media","广州陶艺市集、社交媒体"],["DISCOVER","发现","after work · almost scrolled past","下班后、差点划走"],["SURPRISE","惊喜","colourful · young makers · clay figures","色彩丰富、年轻创作者、泥塑"],["INTEREST","感兴趣","comments · address · traditional crafts","评论、地址、传统手工艺"],["LOCAL IMPACT","本地影响","weekend · local artists · sell work","周末、当地艺术家、销售作品"]],"Q11":[["GOAL","目标","online art platform · Claire","线上艺术平台、Claire"],["PROBLEM","问题","independent artists · preview on wall","独立艺术家、墙上预览"],["SOLUTION","方案","upload · living room · size & colours","上传、客厅、尺寸与颜色"],["START SMALL","从小做起","five or ten artists · basic version · feedback","五至十位艺术家、基础版、反馈"],["MOTIVATION","动力","branding · teamwork · art & tech","品牌、合作、艺术与科技"]],"Q12":[["CLASSMATE","同学","doctor · ten years · patient","医生、十年、耐心"],["INTEREST","兴趣","Korean medical drama · fast decisions","韩剧、快速决策"],["ACTION","行动","volunteer · health checks · older people","志愿服务、体检、老人"],["COMMITMENT","坚持","many years · study plans","多年学习、计划"],["WHY","原因","help others","帮助别人"]],"Q13":[["BORING MALL","无聊商场","K11 · weekend afternoon","K11、周末下午"],["EXPECTATION","期待","art displays · creative","艺术陈列、创意"],["DISAPPOINTED","失望","chain stores · under repair · nothing caught our eye","连锁店、装修、没看中"],["WASTED TIME","耗时间","two hours · long line · phones","两小时、长队、玩手机"],["NEXT TIME","下次","quick coffee · new exhibition","快速喝咖啡、等新展"]],"Q14":[["OLD HABITS","旧习惯","sat for hours · slept too late","久坐、晚睡"],["WATCH","手表","exercise · sleep · gentle buzz","运动、睡眠、轻振提醒"],["MOVE","行动","steps · activity rings · twenty-minute walk","步数、活动圆环、走20分钟"],["SLEEP","睡眠","sleep app · phone away","睡眠App、放下手机"],["CHANGE","改变","tiny habits · healthier · energy","小习惯、更健康、有精神"]],"Q15":[["FAN PARTY","粉丝聚会","Hong Kong · two close friends","香港、两位好友"],["MEET","见面","same group · café · nine","同一组合、咖啡馆、九点"],["BREAK ICE","破冰","shy · drinks · chatting","害羞、饮料、聊天"],["CONNECT","建立联系","other cities · concert clips · social media","其他城市、演唱会视频、社交媒体"],["MEMORABLE","难忘","shared hobby · new friends","共同爱好、新朋友"]],"Q16":[["NATURE","自然","Dafu Mountain · lake · Guangzhou","大夫山、湖、广州"],["ROUTINE","习惯","once or twice · weekend morning","一两次、周末早晨"],["SCENERY","风景","hills · trees · mirror-like water","山、树、镜面般湖水"],["CYCLE","骑行","rent bikes · birds · breeze · bridges","租车、鸟、微风、木桥"],["RELAX","放松","hour or two · without leaving the city","一两小时、不离开城市"]],"Q17":[["SHORT VIDEOS","短视频","social media · sofa · phone","社交媒体、沙发、手机"],["REASON","起因","K-pop · pottery market · design ideas","K-pop、陶艺市集、设计灵感"],["TRAP","陷阱","random videos · autoplay · curiosity","随机视频、自动播放、好奇"],["LOSE TIME","忘记时间","five minutes → midnight · two hours","五分钟变午夜、两小时"],["CONTROL","控制","timer · lose track","定时器、避免忘记时间"]],"Q18":[["TEACHER","老师","older friend · pottery studio","年长朋友、陶艺工作室"],["TRY","尝试","shape clay · rabbit · too round","捏泥、兔子、太圆"],["GUIDANCE","指导","cute bear · hands steady · gently","小熊、手稳、轻轻捏"],["PRACTISE","练习","soft clay · beginners · practise","软泥、初学者、练习"],["LESSON","收获","proud · stay patient","自豪、保持耐心"]],"Q19":[["PHOTO FRIEND","摄影朋友","Claire · ten years · tiny details","Claire、十年、细节"],["BIKE RIDE","骑行","weekend morning · lake · morning light","周末早晨、湖、晨光"],["NOTICE","观察","angle · shadows · street signs · reflections","角度、影子、招牌、倒影"],["MEMORIES","回忆","K11 · photo album","K11、相册"],["ADMIRE","欣赏","patience · everyday beauty","耐心、日常之美"]],"Q20":[["WANT","想买","smartwatch · exercise · sleep","智能手表、运动、睡眠"],["SAVE","攒钱","fixed amount · payday","固定金额、发薪日"],["CUT COSTS","节省","online shopping · cook · less takeout","网购、做饭、少外卖"],["BUY","购买","Apple Store · compare prices · sizes · cheaper","苹果店、比价、尺寸、更便宜"],["PROUD","自豪","every single day","每天使用"]],"Q21":[["GERMANY","德国","bottle-deposit law · online","瓶子押金法、网上得知"],["DEPOSIT","押金","small deposit · machines · money back","小额押金、机器、退钱"],["CONVENIENT","方便","bag by front door · weekly shopping","门口袋子、每周购物"],["RETURN","归还","scan · ticket · checkout","扫描、小票、结账"],["WIN-WIN","双赢","less plastic waste · cleaner","塑料垃圾更少、更干净"]],"Q22":[["BOOK","故事书","Zootopia · picture storybook","疯狂动物城、绘本"],["CHARACTERS","角色","Judy rabbit · police officer · Nick fox","兔子警官、狐狸尼克"],["TEAM UP","合作","judged unfairly · don't trust · argue","被偏见对待、不信任、争吵"],["LESSON","主题","work together · unfair ideas","合作、打破偏见"],["WHY","喜欢原因","colourful pages · true friends","彩页、真正的朋友"]],"Q23":[["WAIT","等待","ticket seller · Hong Kong concert","票贩、香港演唱会"],["PLAN","计划","group chat · split tickets & hotel","群聊、分工买票订酒店"],["NO REPLY","没回复","super fast → went quiet · selling out","先秒回后沉默、票快卖光"],["SOLUTION","解决","refreshing · new seller","反复刷新、换卖家"],["FEELING","感受","nervous · smoothly · extra time","紧张、顺利、预留时间"]],"Q24":[["AD","广告","Mid-Autumn · Yuqi · social media","中秋、宋雨琦、社交媒体"],["PRODUCT","产品","DIY mooncake box · ingredients · mould","DIY月饼盒、材料、模具"],["DEMO","展示","sweet filling · stamp · unboxing","甜馅、压花、开箱"],["FUN","趣味","cooking class · twice · messy · smiled","烹饪课、看两遍、手忙脚乱、笑"],["EFFECT","效果","clever · same fun","巧妙、想体验同样乐趣"]],"Q25":[["TEAM","团队","close friends · Hong Kong concert","好友、香港演唱会"],["DIVIDE","分工","group chat · tickets · hotel","群聊、门票、酒店"],["PROBLEM","问题","second-hand seller · went quiet","二手票卖家、没回复"],["SOLVE","解决","new seller · double-checked","换卖家、反复核对"],["TOGETHER","合作","smoothly · splitting tasks","顺利、分工合作"]],"Q26":[["NEW LAW","新法律","plastic bottles · rewards","塑料瓶、奖励"],["MODEL","参考","Germany · deposit · money back","德国、押金、退钱"],["DESIGN","设计","scan · app · points · discount","扫码、App、积分、折扣"],["HABIT","习惯","bag by front door · weekly shopping","门口袋子、每周购物"],["IMPACT","影响","plastic waste · realistic","减少塑料垃圾、切实可行"]],"Q27":[["EARLY START","早起","three in the morning · Hong Kong","凌晨三点、香港"],["PLAN","计划","stay together · hotel · day off","一起出发、酒店、请假"],["CHANGE","变动","urgent work · trains sold out","紧急工作、火车票售罄"],["WAKE UP","起床","early flight · three alarms · hot coffee","早班机、三个闹钟、热咖啡"],["WORTH IT","值得","tiring · on time","累、准时赶到"]],"Q28":[["POPULAR FRIEND","受欢迎的朋友","Claire · ten years","Claire、十年"],["HELPFUL","乐于助人","math homework · step by step","数学作业、一步一步教"],["THOUGHTFUL","体贴","hotels · listens · remembers drinks","酒店、倾听、记住饮品"],["RELAXED","自在","not centre · really busy · less stress","不抢风头、忙时、减压"],["TRUST","信任","kind · patient · trusts","善良、耐心、值得信赖"]],"Q29":[["LOST","迷茫","exercise · sleep · which model?","记录运动和睡眠、不知道选哪款"],["TRY ON","试戴","features · sizes · wiped screens","介绍功能、试戴尺寸、擦屏幕"],["NO PRESSURE","没有压力","cheaper models · no pushing or rushing · explained clearly","推荐便宜款、不推销、不催促、耐心解释"],["SET UP","设置","basic settings · sleep data","基础设置、查看睡眠数据"],["HAPPY","满意","well looked after · confident about my choice","被照顾得很周到、对选择有信心"]],"Q30":[["EVENING","夜晚","K-pop concert · Hong Kong · three friends","K-pop演唱会、香港、三人"],["BEFORE","演出前","fans · dinner · light sticks · photos","粉丝、晚餐、应援棒、照片"],["CONCERT","演出","lights · cheering · singing along · old hit","灯光、欢呼、合唱、老歌"],["AFTER","演出后","nine · café · videos · cheeks hurt","九点、咖啡馆、视频、笑到脸疼"],["MEMORABLE","难忘","tired · happy","累但开心"]],"Q31":[["MOVIE","电影","Zootopia 2 · new case","疯狂动物城2、新案件"],["HIGH HOPES","高期待","weekend · fresh","周末、期待新鲜感"],["CONFUSED","困惑","old history · new names · lost track","旧历史、新名字、跟不上"],["LESS FUN","不够有趣","argument · split up · jokes","争吵、分开、笑点"],["DISAPPOINTED","失望","colourful · too slow","色彩丰富但节奏太慢"]],"Q32":[["TECHNICAL TALK","专业话题","pottery · clay types · temperatures","陶艺、泥土种类、温度"],["HARD TO FOLLOW","难跟上","not creative · finished cups","不太有兴趣、成品杯子"],["PRETEND","假装","eyes lit up · nodding · drift","对方兴奋、点头、走神"],["ADMIT","坦白","phone · impatient · water","手机、不耐烦、喝水"],["CHANGE TOPIC","换话题","weekend plans · relieved","周末计划、松口气"]],"Q33":[["ORGANISED","有条理","Claire · ten years · group projects","Claire、十年、小组项目"],["CHECKLIST","清单","tiny steps · drawings · ticked off","小步骤、图稿、勾选"],["TRAVEL","旅行","trains · hotels · packs","火车、酒店、打包"],["FLEXIBLE","灵活","must-do · open time · delayed","必做事项、留白时间、延误"],["CALM","冷静","adjusts · flexible","调整、灵活"]],"Q34":[["CHALLENGE","挑战","younger sister · shy · solo South Korea trip","妹妹、害羞、独自去韩国"],["FEAR","担忧","K-pop · nervous · airport alone","K-pop、紧张、独自去机场"],["PREPARE","准备","safe hotel · visa · route · Korean","安全酒店、签证、路线、韩语"],["SUCCEED","成功","folder · customs · map apps · selfie","文件夹、海关、地图App、自拍"],["PROUD","自豪","calmly · confident · fear","冷静、自信、克服恐惧"]],"Q35":[["VISIT","拜访","Claire's apartment · one-bedroom","Claire的公寓、一居室"],["COZY","舒适","balcony · tomato plants · drawings","阳台、番茄、画作"],["HANG OUT","相聚","cold drink · sketches · photos","冷饮、草图、照片"],["TOO TIGHT","太小","crowded · sketchbooks · paintbrushes · closet","拥挤、速写本、画笔、衣柜"],["MY NEEDS","我的需求","bigger · storage · separate desk","更大、收纳、独立书桌"]],"Q36":[["LANGUAGES","语言","Claire · English · Japanese","Claire、英语、日语"],["LEARN","学习","word lists · out loud · online","单词表、大声练习、线上"],["PRACTISE","实践","hotel check-in · app · fifteen minutes","酒店入住、App、15分钟"],["MISTAKES","错误","notebook · ramen · say it again","笔记本、点拉面、再说一遍"],["HABIT","习惯","connect · daily habit","与人交流、每日习惯"]],"Q37":[["MATCH","比赛","ice hockey · Canada vs US · Vancouver","冰球、加拿大对美国、温哥华"],["ATMOSPHERE","气氛","chilly · thick coats · hot chocolate · jerseys","寒冷、厚外套、热巧克力、球衣"],["LEARN RULES","了解规则","first time · black puck · fast","第一次、黑色冰球、速度快"],["DRAMA","赛况","falling behind · captain · cheering on","落后、队长、加油"],["IMPRESSION","印象","lost · didn't give up · energy","输了、不放弃、活力"]],"Q38":[["PLAN","计划","Hong Kong K-pop concert · stay together","香港K-pop演唱会、一起出发"],["CHANGE","变动","urgent work · day off","紧急工作、请假"],["NO TRAIN","没票","late · trains sold out","太晚、火车票售罄"],["NEW PLAN","新方案","early flight · three alarms · half asleep","早班机、三个闹钟、半睡半醒"],["RESULT","结果","on time · worth it","准时、值得"]],"Q39":[["GARDENER","种菜的人","Claire · tomatoes · balcony","Claire、番茄、阳台"],["FIRST FRUIT","首次结果","photo · grape-sized · proud","拍照、葡萄大小、自豪"],["ROUTINE","日常","watering can · leaves · morning sun","浇水壶、叶子、晨光"],["HARVEST","收获","few pots · red tomatoes · salad · seed","几盆、红番茄、沙拉、种子"],["PEACEFUL","平静","cold drinks · green corner","冷饮、绿色角落"]],"Q40":[["VIDEO","视频","Guangzhou pottery market · social media","广州陶艺市集、社交媒体"],["HOOK","吸引","after work · old-fashioned? · colourful","下班后、原以为老派、色彩丰富"],["DETAILS","细节","young makers · cups · clay figures · music","年轻创作者、杯子、泥塑、音乐"],["REWATCH","重看","shiny · makers' hands · twice · favourites","闪亮、创作者的手、两遍、收藏"],["INSPIRED","启发","old bowls · visit","老碗、想去看看"]],"Q41":[["INTERVIEW","采访","Soyeon · YouTube · Hong Kong","田小娟、YouTube、香港"],["BACKGROUND","背景","behind the scenes · 2022 comeback","幕后、2022回归"],["PRESSURE","压力","late at night · subtitles · member left","深夜、字幕、成员离开"],["REBUILD","重建","new album · calm · from zero","新专辑、冷静、从零开始"],["RESPECT","敬佩","honest · stage shows · meaningful","真诚、舞台、更有意义"]],"Q42":[["CRAFTSWOMAN","手工艺人","pottery studio · by hand","陶艺工作室、手工"],["INSPIRATION","灵感","old Chinese bowls · museums","中国老碗、博物馆"],["CREATE","制作","cups · clay figures · modern colours","杯子、泥塑、现代色彩"],["SKILL","技巧","shapes · glaze · hot oven · flat bottom","造型、釉色、窑炉、平底"],["ADMIRE","欣赏","small mistakes · skilled · careful","细小错误、熟练、细心"]],"Q43":[["HAPPY FRIEND","快乐的朋友","Claire · ten years · simple things","Claire、十年、小事"],["SMALL JOYS","小快乐","tomatoes · photo · big smile","番茄、照片、大笑"],["EVERYDAY","日常","coffee · bike ride","咖啡、骑行"],["SETBACK","遇到变故","bus delayed · rain · warm tea","公交延误、下雨、热茶"],["ATTITUDE","态度","not huge events · stickers · spreads joy","不靠大事、贴纸、传递快乐"]],"Q44":[["DIFFICULT TASK","困难任务","younger sister · solo trip · South Korea","妹妹、独自旅行、韩国"],["WORRY","担忧","shy · nervous · airport alone","害羞、紧张、独自去机场"],["PREPARE","准备","safe hotel · visa · route · Korean","安全酒店、签证、路线、韩语"],["SUCCESS","成功","neat folder · map apps · selfie","文件夹、地图App、自拍"],["BRAVE","勇敢","calmly · confident · prepared","冷静、自信、准备充分"]],"Q45":[["DECISION","决定","day off · Hong Kong concert","请假、香港演唱会"],["PLAN","计划","stay together · hotel · overtime","一起出发、酒店、加班"],["PROBLEM","问题","urgent work · trains sold out","紧急工作、火车票售罄"],["TAKE ACTION","行动","early flight · three alarms","早班机、三个闹钟"],["HAPPY RESULT","开心结果","on time · caught up · glad","准时、赶上、庆幸"]],"Q46":[["OLD BELIEF","旧想法","taking time off was wrong · work first","觉得休假不对、工作优先"],["CONFLICT","冲突","hotel · urgent work · day off","酒店、紧急工作、请假"],["DECISION","决定","trains sold out · early flight","火车票售罄、早班机"],["EXPERIENCE","体验","tiring · lights · cheering · singing along","累、灯光、欢呼、合唱"],["NEW BELIEF","新想法","remaining work · life outside work","剩余工作、工作之外的生活"]],"Q47":[["RECOMMEND","推荐","Dafu Mountain · lake · Guangzhou","大夫山、湖、广州"],["GO EARLY","早去","weekend morning · cool","周末早晨、凉快"],["SCENERY","风景","hills · trees · mirror-like water","山、树、镜面湖水"],["ACTIVITIES","活动","rent bikes · birds · breeze · photos","租车、鸟、微风、拍照"],["YOUR PACE","自己的节奏","benches · gentle walk · chatting","长椅、散步、聊天"]],"Q48":[["DECISION","决定","day off · Hong Kong concert","请假、香港演唱会"],["PLAN","计划","overtime · stay together · hotel","加班、一起出发、酒店"],["PROBLEM","问题","urgent work · late · trains sold out","紧急工作、太晚、火车票售罄"],["SOLUTION","解决","early flight · three alarms · half asleep","早班机、三个闹钟、半睡半醒"],["LESSON","收获","on time · say no · routine","准时、学会说不、改变惯例"]],"Q49":[["FESTIVAL FOOD","节日食物","snow-skin mooncakes · Mid-Autumn","冰皮月饼、中秋"],["TASTE","口味","cool skin · red bean · mango","冰凉外皮、红豆、芒果"],["MAKE","制作","mum · wrap filling · mould","妈妈、包馅、模具"],["MISTAKE","失误","too hard · strange shape · gently","用力过猛、变形、轻按"],["MEMORY","回忆","hot tea · not too sweet · warm evenings","热茶、不太甜、温暖夜晚"]],"Q50":[["BUSINESS","生意","Claire · online art · ten years","Claire、线上艺术、十年"],["PROBLEM","问题","picture on wall · independent artists","墙上挂画、独立艺术家"],["SOLUTION","方案","upload · preview · size","上传、预览、尺寸"],["GROWTH","成长","start small · social media · late at night","小规模、社交媒体、深夜回复"],["SUCCESS","成功","young painter · first sale overseas · feedback","年轻画家、首次海外销售、反馈"]],"Q51":[["CHILDHOOD FRIEND","发小","Claire · ten years · draw","Claire、十年、画画"],["SCHOOL","学校","after class · art projects · snacks · pencils","课后、艺术项目、零食、铅笔"],["TEAMWORK","合作","checklist · busy","清单、忙碌"],["NOW","现在","coffee · cycling · lake · photo album","咖啡、骑行、湖、相册"],["BOND","感情","old school photos · close · creating","旧校园照片、亲密、一起创作"]],"Q52":[["TALL BUILDING","高建筑","K11 · weekdays · new exhibition","K11、工作日、新展览"],["STRUCTURE","结构","shops · office floors · modern tower","商店、办公楼、现代高楼"],["INSIDE","内部","artworks · lights · creative","艺术品、灯光、创意"],["ACTIVITIES","活动","coffee · window · photos","咖啡、窗边、拍照"],["WHY","喜欢原因","metro · fresh exhibitions · changing","地铁、新展览、不断变化"]],"Q53":[["HAPPY BOOK","开心的书","Zootopia · picture storybook","疯狂动物城、绘本"],["CHARACTERS","角色","Judy rabbit · police officer · Nick fox","兔子警官、狐狸尼克"],["TEAM UP","合作","judged unfairly · don't trust · argue","被偏见对待、不信任、争吵"],["LESSON","主题","work together · unfair ideas","合作、打破偏见"],["GOOD MOOD","好心情","bright pages · jokes · true friends · sweet ending","明亮彩页、笑点、真正朋友、温暖结局"]],"Q54":[["HEALTHY FRIEND","健康的朋友","Claire · ten years · simple habits","Claire、十年、简单习惯"],["MORNING","早晨","warm water · stretching · ten minutes","温水、拉伸、十分钟"],["EXERCISE","运动","busy · afternoon · skipping","忙碌、下午、跳绳"],["NIGHT","夜晚","phone away · reads · to-do list","放下手机、阅读、待办清单"],["BALANCE","平衡","balanced meals · sleep · flexible","均衡饮食、睡眠、灵活"]],"Q55":[["HELP","帮助","younger sister · South Korea solo trip","妹妹、独自去韩国"],["WORRY","担忧","K-pop · nervous · airport alone","K-pop、紧张、独自去机场"],["PREPARE","协助准备","safe hotel · visa · route · Korean","安全酒店、签证、路线、韩语"],["SUPPORT","支持","neat folder · phone on · map apps · selfie","文件夹、手机开机、地图App、自拍"],["INDEPENDENT","独立","confident · not taking over","自信、不替她包办"]],"Q56":[["ATHLETE","运动员","Poulin · Canadian captain · ice hockey","Poulin、加拿大队长、冰球"],["FIRST MATCH","初次观赛","Vancouver · black puck · fast","温哥华、黑色冰球、速度快"],["LEADERSHIP","领导力","falling behind · calm · cheering on","落后、冷静、鼓励队友"],["RESEARCH","了解","looked her up · three gold medals","查资料、三枚金牌"],["ADMIRE","钦佩","kids · sports · tough","孩子、运动、坚韧"]],"Q57":[["CREATIVE FRIEND","有创意的朋友","pottery studio · craft market","陶艺工作室、手工市集"],["STYLE","风格","traditional · never copies · modern colours","传统、不照搬、现代色彩"],["CREATE","制作","cups · clay figures · glaze · oven","杯子、泥塑、釉色、窑炉"],["IMPROVISE","灵活创作","rabbit too round · round ears · cute bear","兔子太圆、圆耳朵、变小熊"],["INSPIRED","启发","mistakes · designer","从错误中获得灵感、设计师"]],"Q58":[["DIFFICULT WATCH","难用的手表","Apple Store · exercise · sleep","苹果店、运动、睡眠"],["CONFUSED","困惑","set it up · tiny icons · hidden settings","设置、小图标、隐藏设置"],["PROBLEM","问题","accidental watch face · vibrating nonstop","误触表盘、不停震动"],["LEARN","学习","turn them off · activity rings · sleep reports · beginner guides","关提醒、活动圆环、睡眠报告、新手指南"],["CONFIDENT","有信心","daily routine","融入日常"]]};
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
