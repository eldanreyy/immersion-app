{
const $=i=>document.getElementById(i);
const LS='shadowing.v1';
let S={v:2,set:'',pos:{},box:{},speed:1,rep:0,auto:false,filter:'gf',tab:'you',home:'vocabs',yt:{},watch:{},lib:null};
let sets={};
let customIds=[];
try{const x=JSON.parse(localStorage.getItem(LS)||'null');if(x){if(x.S&&!x.S.box)delete x.S.rep;if(x.S&&x.S.v!==2)delete x.S.auto;Object.assign(S,x.S||{},{v:2});for(const s of (x.custom||[])){sets[s.id]=s;customIds.push(s.id)}}}catch(e){}
const savedAt=S.at||0;
let db=null,uid=null,saveT=null,writing=false,pending=false;
const audio={kind:null,el:null,clips:null};
let takes={},playing=0;

/* The Android app shows this page too, with its own copy of server.py (see android/). */
const droid=window.AndroidApp;
/* A download keeps the screen on too. */
let wake=false,loading=false;
const awake=on=>{wake=on;droid?.awake(on||loading)};

/* server.py saves sets and audio in the app's "sets" folder. Without it, the browser keeps them. */
let srv=false,uploads=0;
const saved=new Set(),media={};
async function api(method,path,body){
  const r=await fetch('api/sets'+path,{method,body});const x=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(x.error||'The app folder could not be reached.');return x;
}
const why=e=>e instanceof TypeError?droid?'Close the app, then open it and try again.':'The app\'s server isn\'t running. Open start.bat, then try again.':e.message;

/* S.set is '' while there are no videos. */
const NONE={id:'',name:'',lines:[]},cur=()=>sets[S.set]||NONE,firstSet=()=>customIds[0]||'';
const lines=()=>cur().lines;
const visible=l=>S.filter==='all'||l.r==='Good'||(S.filter==='gf'&&l.r==='Fragment');
const vis=()=>lines().filter(visible);
const fmt=t=>{t=Math.max(0,Math.floor(t));return Math.floor(t/60)+':'+String(t%60).padStart(2,'0')};
const many=(n,w)=>n+' '+w+(n===1?'':'s');
const h=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
const icon=n=>{const N='http://www.w3.org/2000/svg',s=document.createElementNS(N,'svg'),u=document.createElementNS(N,'use');u.setAttribute('href','#i-'+n);s.append(u);s.setAttribute('aria-hidden','true');return s};
let toastT=null;
function status(m,undo){
  const t=$('toast'),b=t.lastElementChild;clearTimeout(toastT);t.classList.toggle('on',!!m);if(!m)return;
  t.firstElementChild.textContent=m;b.hidden=!undo;b.onclick=()=>{status('');undo()};
  if(!uploads||undo)toastT=setTimeout(()=>status(''),undo?5000:4000);
}

function persist(){
  S.at=Date.now();try{localStorage.setItem(LS,JSON.stringify({S,custom:customIds.filter(i=>!saved.has(i)).map(i=>sets[i])}))}catch(e){}
  clearTimeout(saveT);saveT=setTimeout(saveDb,800);
}
async function saveDb(){
  if(!db||!uid)return;
  if(writing){pending=true;return}
  writing=true;
  try{await db.doc('data/users/'+uid+'/state').set({S:JSON.stringify(S),at:Date.now()})}catch(e){}
  writing=false;if(pending){pending=false;saveDb()}
}

/* ---- boxes (Leitner) ---- */
/* S.box[set][line number] is [box, day of the last answer]. A line in box b comes back after STEP[b-1] days. */
const STEP=[1,2,4,8,16];
const today=()=>Math.floor((Date.now()-new Date().getTimezoneOffset()*6e4)/864e5);
const boxOf=l=>S.box[S.set]?.[l.n];
const dueIn=l=>{const b=boxOf(l);return b?Math.max(0,b[1]+STEP[b[0]-1]-today()):null};
const every=n=>n===1?'every day':'every '+n+' days';
const inDays=n=>n===0?'today':n===1?'tomorrow':'in '+n+' days';
/* Lines marked practiced in the old design start in box 1, ready to review. */
function moveMarks(done){
  for(const id in done||{}){const b=S.box[id]??={};for(const n of done[id])b[n]??=[1,today()-1]}
}
function nextBox(l,ok){
  const b=boxOf(l);if(!ok)return 1;if(!b)return 2;
  return b[1]===today()?b[0]:Math.min(STEP.length,b[0]+1);
}
/* S.tab says how the lines are face: 'you' is a review (Boxes) and 'ep' is the whole video in order (Lines).
   In a review, an answered line leaves the feed, so there is no scrolling back to it. */
function answer(cards,ok){
  const set=S.set,all=S.box[set]??={},was=feed,back=cards[0],old=cards.map(c=>[c.l,all[c.l.n]]),f=$('feed');let to;
  for(const c of cards){to=nextBox(c.l,ok);all[c.l.n]=[to,today()]}
  if(S.tab==='you'){
    feed=feed.filter(c=>!cards.includes(c));for(const c of cards)c.el.remove();
    if(ok){at=0;f.scrollTo({top:0,behavior:'instant'})}
    else{
      /* A missed line comes round once more, a few swipes later. */
      const again={l:back.l},i=Math.min(4,feed.length);f.insertBefore(makeCard(again),f.children[i]);feed=feed.toSpliced(i,0,again);
      at=-1;show(0);feed[0].el.classList.add('enter');
    }
  }else{drawCards(back.l);const i=at+1;show(i);f.children[i].classList.add('enter')}
  persist();const now=feed;
  status((cards.length>1?cards.length+' lines: got it.':(ok?'Got it':'Again')+': box '+to+', back '+inDays(STEP[to-1])+'.'),()=>{
    for(const [l,b] of old)if(b)all[l.n]=b;else delete all[l.n];
    persist();if(S.set!==set)return;if(feed!==now){buildFeed();return}
    feed=was;for(const c of feed){c.el.classList.remove('enter');c.el.style.transform=''}
    f.replaceChildren(...feed.map(c=>c.el),f.lastElementChild);drawCards();at=-1;show(feed.indexOf(back));
  });
}
/* Swiping up to the next line means "Got it". It counts once the feed has come to rest. */
$('feed').addEventListener('scrollend',()=>{
  const f=$('feed');if(S.tab!=='you'||at<1||Math.abs(f.scrollTop-f.children[at].offsetTop)>4)return;
  answer(feed.slice(0,at),true);
});
/* Swiping left means "Again". */
function again(){
  const c=feed[at];if(!c||c.gone)return;c.gone=true;const e=c.el;
  e.style.transition='transform .16s ease-in';e.style.transform='translateX(-100%)';
  setTimeout(()=>{c.gone=false;e.style.transition=e.style.transform='';$('app').classList.remove('drag');if(feed[at]===c)answer([c],false)},calm.matches?0:170);
}
{
  let d=null,dragged=0;const f=$('feed');
  const drop=()=>{if(d?.on){d.c.el.style.transition='transform .16s';d.c.el.style.transform='';$('app').classList.remove('drag')}d=null};
  f.addEventListener('pointerdown',e=>{const c=feed[at];d=e.isPrimary&&e.button===0&&c&&!c.gone?{c,x:e.clientX,y:e.clientY,t:e.timeStamp,id:e.pointerId}:null});
  addEventListener('pointermove',e=>{
    if(!d||e.pointerId!==d.id)return;const x=e.clientX-d.x,y=e.clientY-d.y;
    if(!d.on){if(Math.abs(y)>12&&Math.abs(y)>=Math.abs(x)){d=null;return}if(x>-12||-x<Math.abs(y)*1.2)return;d.on=true;d.c.el.style.transition='none';$('app').classList.add('drag')}
    if(feed[at]!==d.c){drop();return}
    d.c.el.style.transform='translateX('+Math.min(0,x)+'px)';$('missed').classList.toggle('go',x<-80);
  });
  addEventListener('pointerup',e=>{
    if(!d||e.pointerId!==d.id)return;if(!d.on){d=null;return}
    const x=e.clientX-d.x,fast=-x/Math.max(1,e.timeStamp-d.t)>.4;dragged=e.timeStamp;
    if((x<-80||(x<-30&&fast))&&feed[at]===d.c){d=null;again()}else drop();
  });
  addEventListener('pointercancel',drop);
  f.addEventListener('click',e=>{if(dragged&&e.timeStamp-dragged<80){e.stopPropagation();e.preventDefault()}},true);
}
const dueLines=()=>vis().filter(l=>dueIn(l)===0);
function drawBoxes(){
  const V=vis(),due=dueLines().length,fresh=V.filter(l=>!boxOf(l)).length;
  $('boxSum').textContent=(due?many(due,'line')+' to review today':'Nothing to review today')+', '+fresh+' new.';
  $('reviewBtn').textContent=due?'Review '+many(due,'line'):'Learn new lines';$('reviewBtn').hidden=!due&&!fresh;
  const ol=$('boxes');ol.textContent='';
  STEP.forEach((d,i)=>{
    const L=V.filter(l=>boxOf(l)?.[0]===i+1),n=L.filter(l=>dueIn(l)===0).length,li=h('li'),t=h('div','','Comes back '+every(d));
    if(L.length)t.append(h('small','',n?n+' due today':'Next one '+inDays(Math.min(...L.map(dueIn)))));
    li.append(h('div','badge',i+1),t,h('div','num',many(L.length,'line')));ol.append(li);
  });
}

/* ---- word colors ---- */
/* Colors the Japanese by the user's VOCABS deck: green is mature, blue is in the deck, red isn't in it. Particles and endings stay plain.
   The Yomitan dictionaries decide what is a word (cutUp). Until they have answered, without one, and for what they don't have, the deck's own words and the splitter do.
   deck maps each deck word to whether it is mature.
   known maps every form a deck word can take to {m: mature, end: 0 takes no ending, 1 may take one, 2 needs one}. */
let known=null,deck=new Map();
/* Where words start. On the phone Android finds them, as WebView may lack the Japanese dictionary. */
const cutter=!droid?.wordStarts&&window.Intl?.Segmenter?new Intl.Segmenter('ja',{granularity:'word'}):null;
const starts=t=>droid?.wordStarts?JSON.parse(droid.wordStarts(t)):cutter?[...cutter.segment(t)].map(s=>s.index):[0];
const KANJI=/[\u3400-\u9fff々〆]/,KANA=/^[ぁ-ゖー]+$/,JA=/[ぁ-ゖァ-ヺ\u3400-\u9fff々]/;
const ENDING=/(?:なかっ|なけれ|なきゃ|ない|なく|へん|させ|られ|れ|せ|ましょう?|ます|ませ|まし|たかっ|たい|たく|たら|たり|てい(?=[るたまなて])|てる|て|た|ちゃっ|ちゃう?|とる|とっ|ながら|なさい|そう|すぎ|やす[いく]|にく[いく]|ず|ば|る)+/y;
const PLAIN=/^(?:って|った|っと|から|まで|より|みたい|たら|たり|です|でし|ます|まし|ませ|ない|なかっ?|なく|へん|たん|たか|んで|なん|やん|よね|けど|けども|けれど|けれども|のに|ので|ねん|もん|たい|よう|そう|じゃ|ちゃう?|ちゃん|くん|さん|て[るたくい]|でも|とか|とも|という|ていう|だし|やし|やけど|かな|かも|だっ|だろう?|でしょう?|なら|には|では|とは|ても|だけ|しか|ぐらい|くらい|ほど|など|ばかり|ばっか|さえ|らしい|による|として|する|したら|した|して|しよう|しとる|いる|いた|いて|ある|あっ|あり|おる|とる|たる|れる|られ|れん|くれる?|させる?|しまう?|すか|すね)+[かねよなわでと]?$/;
/* What can't follow a noun. In 終わる, the 終 isn't the noun 終. */
const TAILED=/^(?:[えきぎぐげずづてびぶべぼむめりるれろ]|わ(?!け)|け(?!ど|れど)|く(?!らい|ん|だ|れ)|み(?!たい|んな)|い(?!る|な|い))/;
const ROWS={う:'わいえお',く:'かきけこ',ぐ:'がぎげご',す:'さしせそ',つ:'たちてと',ぬ:'なにねの',ぶ:'ばびべぼ',む:'まみめも',る:'らりれろ'};
const SOUND={う:'っ',つ:'っ',る:'っ',く:'い',ぐ:'い',す:'し',ぬ:'ん',ぶ:'ん',む:'ん'};
function forms(w){
  const out=[[w,0]],b=w.slice(0,-1),z=w.at(-1),add=(end,...L)=>{for(const x of L)out.push([b+x,end])};
  const past=(s,d)=>add(1,...(d?['で','だ','だら','だり','じゃ','どる','どん']:['て','た','たら','たり','ちゃ','とる','とっ','とく','とん']).map(x=>s+x));
  if(w==='する')return[...out,['し',2],['さ',2],['して',1],['した',1],['すれ',2],['しろ',0],['しよう',0]];
  if(w==='いい'||w==='良い')out.push(...['よく','よかっ','よけれ','よさ'].map(x=>[x,1]));
  if(!b)return out;
  if(w.length>2&&w.endsWith('する'))return[...out,...forms(w.slice(0,-2))];
  if(w==='来る'||w==='くる'){const s=w==='くる'?['き','こ']:['',''];add(2,...s);past(s[0]);add(0,'れば','い');return out}
  if(z==='い')add(1,'く','くて','かっ','けれ','さ','そう','すぎ');
  const r=ROWS[z];if(!r)return out;
  add(2,r[0]);add(1,r[1],r[2]);add(0,r[3]+'う');past(/[行い]く$/.test(w)?'っ':SOUND[z],'ぐぬぶむ'.includes(z));
  /* 食べる and 帰る look alike, so a verb in る gets both kinds of forms. */
  if(z==='る'){add(2,'');add(0,'ろ','よう');past('')}
  return out;
}
/* Cards may hold 食[た]べる, 分かる【わかる】, 見る・観る, 〜的 or 静か（な）. */
const spell=t=>t.replace(/ ?([^ \[\]]+)\[[^\]]*\]/g,'$1').replace(/【[^】]*】|[（(][^）)]*[）)]/g,'').split(/[\n・、,;/／]/).map(x=>x.replace(/[\s〜～~]/g,'')).filter(x=>JA.test(x));
/* AnkiDroid takes about ten seconds, so the list is kept for the next start. */
let learned='',deckIs=0; /* deckIs changes when the deck does */
function recall(){try{const x=localStorage.getItem('shadowing.vocab');if(x){learn(JSON.parse(x).map(([word,reading,m])=>({word,reading,mature:!!m})))}}catch(e){}}
function learn(all){
  const x=JSON.stringify(all.map(w=>[w.word,w.reading,w.mature?1:0]));if(x===learned)return;learned=x;deckIs=0;for(let i=0;i<x.length;i++)deckIs=deckIs*31+x.charCodeAt(i)|0;try{localStorage.setItem('shadowing.vocab',x)}catch(e){}
  known=new Map();deck=new Map();
  const own=(w,m)=>deck.set(w,deck.get(w)||m);
  const put=(w,m)=>{for(const [f,end] of forms(w)){if(!f)continue;const o=known.get(f);known.set(f,o?{m:o.m||m,end:o.end===end?end:1}:{m,end})}};
  for(const w of all)for(const x of spell(w.word)){put(x,w.mature);own(x,w.mature);if(x.length>2&&x.endsWith('する'))own(x.slice(0,-2),w.mature)}
  /* お祭り is also 祭り, but お前 isn't 前. */
  for(const w of all)for(const x of spell(w.word))if(/^[おご御][\u3400-\u9fff]/.test(x)&&x!=='お前'&&!known.has(x.slice(1))){put(x.slice(1),w.mature);own(x.slice(1),w.mature)}
  /* Subtitles often write わかる for 分かる. Shorter readings fit too many words. */
  for(const w of all)if(KANJI.test(w.word))for(const x of spell(w.reading||''))if(x.length>2&&!PLAIN.test(x)&&!known.has(x))put(x,w.mature);
  repaint();
}
function repaint(){
  painted.clear();waiting=[];for(const c of feed)paint(c.el.querySelector('.ja'),c.l.ja);
  if(panel==='lines')drawList();if(film)markNew()
}
/* The longest deck word that starts at i, as [end, mature], or null. */
function wordAt(t,i,edge){
  if(t[i-1]==='ま'&&/[しす]/.test(t[i]))return null; /* the ending ました, not する */
  for(let n=Math.min(12,t.length-i);n;n--){
    const f=t.slice(i,i+n),k=known.get(f);if(!k)continue;
    let e=i+n;if(k.end){ENDING.lastIndex=e;const m=ENDING.exec(t);if(m)e+=m[0].length;else if(k.end===2){if(t[e]!=='ん'||f==='さ')continue;e++}}
    /* The splitter keeps 本当に in one piece. */
    const stuck=KANJI.test(t[e-1])&&/[にのはがをもとでな]/.test(t[e])&&edge.has(e+1);
    if(!stuck&&!edge.has(e)&&!edge.has(i+n)&&!(KANA.test(t[i+n-1])&&(KANJI.test(f)||n>3)))continue;
    if(KANJI.test(t[e-1])&&TAILED.test(t.slice(e)))continue;
    return[e,k.m];
  }
  return null;
}
/* [text, class] pairs. Kept, because the same lines are drawn again and again. */
const painted=new Map();
function colors(t){
  if(painted.has(t))return painted.get(t);
  const edge=new Set([...starts(t),t.length]),out=[];
  for(let i=1;i<t.length;i++)if(KANJI.test(t[i])&&!KANJI.test(t[i-1]))edge.add(i);
  const cut=cuts.get(t);
  for(let i=0;i<t.length;){
    const d=cut?.get(i);if(d){out.push([t.slice(i,d.e),rank(t.slice(i,d.e),d,i,edge)]);i=d.e;continue}
    let w=wordAt(t,i,edge);if(!w&&/[おご御]/.test(t[i])&&i+1<t.length)w=wordAt(t,i+1,edge);
    if(w){out.push([t.slice(i,w[0]),w[1]?'w-mature':'w-deck']);i=w[0];continue}
    let e=i+1;if(/[おご御]/.test(t[i])&&KANJI.test(t[e]))e++;while(!edge.has(e)&&!cut?.has(e))e++;
    const x=t.slice(i,e),last=out.at(-1),kana=KANA.test(x),no=JA.test(x)&&!(kana&&(x.length===1||PLAIN.test(x)));
    /* The splitter cuts 終わっ in two, but 俺 and あいつ are two words. */
    if(no&&kana&&x.length<3&&last?.[1]==='w-new'&&KANJI.test(last[0].at(-1)))last[0]+=x;else out.push([x,no?'w-new':'']);
    i=e;
  }
  painted.set(t,out);return out;
}
function paint(el,t){
  shown.set(el,t);draw(el,t);
  if(known&&JA.test(t)&&!cuts.has(t)&&wordDicts().length){waiting.push([t,el]);cutAll()}
}
function draw(el,t){
  if(known&&t)el.replaceChildren(...colors(t).map(([x,c])=>c?h('span',c,x):x));else el.textContent=t;
}
/* The color of a word from the dictionaries. d.words are the entries it can be, as {w: word, r: reading, own: written as in the text}. */
function rank(x,d,i,edge){
  const kana=KANA.test(x);if(kana&&x.length===1)return'';
  let plain=kana;if(kana)for(let a=i,b=i+1;a<d.e;b++)if(b>=d.e||edge.has(b)){const y=x.slice(a-i,b-i);if(y.length>1&&!PLAIN.test(y))plain=false;a=b}
  plain||=kana&&PLAIN.test(x);let hit=null;
  for(const {w,r,own} of d.words){
    /* Short readings fit too many words. Dictionaries also list 自分で and それは, which are known when 自分 and それ are. */
    if(!own&&(plain||r.length<3))continue;
    const m=deck.get(w)??(r.length>2&&!plain?deck.get(r):undefined)??(/^[おご御][\u3400-\u9fff]/.test(w)&&w!=='お前'?deck.get(w.slice(1)):undefined)??(/[\u3400-\u9fff]{2}[にでとはも]$|^[こそあど][れこ][はも]$/.test(w)?deck.get(w.slice(0,-1)):undefined);
    if(m!==undefined)hit=hit||m;
  }
  return hit!==null?(hit?'w-mature':'w-deck'):plain?'':'w-new';
}

/* ---- words from the dictionaries ---- */
/* cuts holds, for each text, a map from where a word starts to {e: its end, words}. entries keeps what was read from the database.
   waiting are the [text, element] still to do. */
const cuts=new Map(),entries=new Map(),shown=new WeakMap();
let waiting=[],cutting=false,cutBy='';
/* A dictionary of names has a name for nearly every sound. */
const wordDicts=()=>dicts.filter(d=>d.ready&&d.words&&!/jmnedict|\bnames?\b/i.test(d.title));
async function cutAll(){
  if(cutting)return;cutting=true;
  try{
    while(waiting.length){
      const [t,el]=waiting.shift(),by=cutBy;if(!t)continue;
      if(!cuts.has(t)){const c=await cutUp(t);if(by!==cutBy)continue;cuts.set(t,c);painted.delete(t)}
      if(shown.get(el)===t)draw(el,t);
    }
  }catch(e){waiting=[]}finally{cutting=false}
}
async function cutUp(t){
  const edge=new Set([...starts(t),t.length]),out=new Map();
  for(let i=0;i<t.length;){
    const d=JA.test(t[i])?await entryAt(t,i,edge):null;if(d){out.set(i,d);i=d.e;continue}
    /* Nothing starts here, so go on at the next word. */
    i++;while(i<t.length&&!edge.has(i)&&!(KANJI.test(t[i])&&!KANJI.test(t[i-1])))i++;
  }
  return out;
}
/* The longest dictionary word that starts at i, conjugated or not. */
async function entryAt(t,i,edge){
  const text=t.slice(i,i+16).split(/[\n\s。、！？!?「」『』（）()…・]/)[0],want=new Map();
  for(let n=text.length;n;n--){
    const x=text.slice(0,n);for(const y of new Set([x,hira(x)]))for(const [w,kinds,steps] of uninflect(y)){if(!want.has(w))want.set(w,[]);want.get(w).push({n,kinds,steps})}
  }
  const need=[...want.keys()].filter(w=>!entries.has(w));
  if(need.length){
    if(entries.size>60000)entries.clear();const by=cutBy,use=new Set(wordDicts().map(d=>d.id)),rows=await rowsOf(need);if(by!==cutBy)return null;
    for(const [w,L] of rows)entries.set(w,L.filter(r=>!r.m&&use.has(r.d)).map(r=>{const v=JSON.parse(r.v);return{w:v[0],r:v[1]||v[0],kinds:(v[3]||'').split(' ').filter(Boolean),links:(v[5]||[]).filter(Array.isArray).map(g=>g[0])}}));
  }
  let first=i+1;while(!edge.has(first))first++;
  const fits=(n,steps,own)=>{
    const x=text.slice(0,n),e=i+n;
    if(KANJI.test(x))return edge.has(e)||!(KANJI.test(x.at(-1))&&TAILED.test(t.slice(e)));
    if(x.endsWith('を')||(!edge.has(e)&&!(n>3&&(own||steps))&&!(n>2&&steps&&first>i+1)))return false;
    /* A word that only sounds the same can't begin with a particle, as 賭した in 〜とした, or be made of several words. */
    return own||!KANA.test(x)||first>=e||(steps>0&&first>i+1);
  };
  let e=0,words=[];
  for(const [w,uses] of want)for(const o of entries.get(w)||[])for(const u of uses){
    if(i+u.n<e||(u.kinds&&!o.kinds.some(k=>u.kinds.some(x=>k.startsWith(x))))||!fits(u.n,u.steps,o.w===w))continue;
    if(i+u.n>e){e=i+u.n;words=[]}
    /* Some entries only name the word they are a form of. */
    for(const x of [o.w,...o.links])if(!words.some(y=>y.w===x&&y.r===o.r))words.push({w:x,r:o.r,own:o.w===w});
  }
  /* 行って is far more often 行く than 行う. */
  if(words.some(x=>x.w==='行く'))words=words.filter(x=>x.w!=='行う');
  return e?{e,words}:null;
}

/* ---- dictionary ---- */
/* Yomitan dictionaries (.zip, format 3), kept in their own IndexedDB database on this device. Tapping a word in the feed or in Watch looks it up.
   "dicts" holds {id, title, words, ready}. "rows" holds {k: the word and its reading, d: dictionary id, m: 1 for pitch accent and frequency, v: Yomitan's own row, as JSON}.
   Rows of a dictionary have the keys id*1e7 and up, so that it can be removed in one go. */
let dicts=[],dictDb=null;
const openDicts=()=>dictDb??=new Promise((res,rej)=>{
  const r=indexedDB.open('shadowing-dict',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('dicts',{keyPath:'id',autoIncrement:true});r.result.createObjectStore('rows').createIndex('k','k',{multiEntry:true})};
  r.onsuccess=()=>res(r.result);r.onerror=()=>{dictDb=null;rej(r.error)};
});
const got=r=>new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
async function inDicts(store,work){
  const t=(await openDicts()).transaction(store,'readwrite',{durability:'relaxed'}),r=work(t.objectStore(store));
  await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=t.onabort=()=>rej(t.error||new Error('The dictionary couldn\'t be saved.'))});return r?.result;
}
async function loadDicts(){
  try{dicts=await got((await openDicts()).transaction('dicts').objectStore('dicts').getAll())}catch(e){dicts=[]}
  $('app').classList.toggle('dict',dicts.some(d=>d.ready));if(panel==='set')drawDicts();
  const by=wordDicts().map(d=>d.id).join();if(by!==cutBy){cutBy=by;cuts.clear();entries.clear();if(known)repaint()}
}
async function dropDict(id){await inDicts('rows',s=>s.delete(IDBKeyRange.bound(id*1e7,id*1e7+1e7,false,true)));await inDicts('dicts',s=>s.delete(id))}
async function addDict(f,say){
  const z=new Map((await zipDir(f)).map(e=>[e.name,e])),bad=new Error('"'+f.name+'" isn\'t a Yomitan dictionary.');
  const read=async e=>{
    const b=await zipPart(f,e);if(!e.how)return JSON.parse(await b.text());
    let open;try{open=new DecompressionStream('deflate-raw')}catch(x){throw new Error(droid?'Update "Android System WebView" in the Play Store, then try again.':'This browser is too old to open dictionaries.')}
    try{return JSON.parse(await new Response(b.stream().pipeThrough(open)).text())}catch(x){throw new Error('"'+f.name+'" is damaged. Download it again.')}
  };
  if(!z.has('index.json'))throw bad;const info=await read(z.get('index.json')),title=String(info.title||f.name);
  if((info.format??info.version)!==3)throw new Error('"'+title+'" is in an old format. Look for a newer version of it.');
  const banks=[...z.values()].filter(e=>/^term(_meta)?_bank_\d+\.json$/.test(e.name));
  if(!banks.length)throw new Error('"'+title+'" has no words in it. Kanji-only dictionaries aren\'t supported.');
  await loadDicts();if(dicts.some(d=>d.title===title))throw new Error('"'+title+'" is already here.');
  const d={title,words:0,ready:false};d.id=await inDicts('dicts',s=>s.add(d));
  try{
    let key=d.id*1e7;
    for(const [i,e] of banks.entries()){
      say('Adding "'+title+'": '+Math.floor(i/banks.length*100)+'%. Keep the app open.');
      const all=await read(e),m=e.name.startsWith('term_meta')?1:0;
      for(let n=0;n<all.length;n+=5000)await inDicts('rows',s=>{
        for(const r of all.slice(n,n+5000))s.put({k:m||!r[1]||r[1]===r[0]?[r[0]]:[r[0],r[1]],d:d.id,m,v:JSON.stringify(r)},key++);
      });
      if(!m)d.words+=all.length;
    }
    d.ready=true;await inDicts('dicts',s=>s.put(d));
  }catch(e){
    await dropDict(d.id).catch(()=>{});
    throw e?.name==='QuotaExceededError'?new Error('There isn\'t enough free space for "'+title+'".'):e;
  }
  return title;
}
let adding=false;
function drawDicts(){
  $('dicts').replaceChildren(...dicts.map(d=>{
    const li=h('li'),t=h('span','',d.title),x=h('button','chip','Remove');x.setAttribute('aria-label','Remove '+d.title);x.disabled=adding;
    t.append(h('small','',d.ready?(d.words?d.words.toLocaleString('en')+' entries':'Pitch accent or frequency'):adding?'Being added':'Not finished. Remove it and add it again.'));
    x.onclick=async()=>{
      if(!x.dataset.sure){x.dataset.sure=1;x.textContent='Tap again';return}
      x.disabled=adding=true;$('dictFile').disabled=true;x.textContent='Removing…';let m='';try{await dropDict(d.id)}catch(e){m='It wasn\'t removed. '+e.message}
      adding=$('dictFile').disabled=false;$('dictMsg').textContent=m;loadDicts();
    };
    li.append(t,x);return li;
  }));
}
$('dictFile').onchange=async e=>{
  const fs=[...e.target.files],msg=$('dictMsg'),done=[],bad=[];e.target.value='';if(!fs.length||adding)return;
  adding=e.target.disabled=true;awake(true);navigator.storage?.persist?.().catch(()=>{});
  for(const f of fs)try{done.push(await addDict(f,m=>{msg.textContent=m;if(dicts.every(d=>d.ready))loadDicts()}))}catch(x){bad.push(x.message)}
  adding=e.target.disabled=false;if(!audio.el||audio.el.paused)awake(false);await loadDicts();
  msg.textContent=[...bad,done.length?'Added. Tap a word in the Japanese to look it up.':''].filter(Boolean).join(' ');
};
addEventListener('beforeunload',e=>{if(adding)e.preventDefault()});

/* Undoing conjugation. A rule is [ending, what replaces it, kinds it applies to, kinds it leaves]. The text itself can be of any kind but the HIDDEN ones.
   Kinds: v1, v5, vk (来る), vs (する) and adj-i as in the dictionaries; te; stem (ます), a5 and a1 (ない), e5 (ば), on and ond (た and だ) are what's left before an ending. */
const HIDDEN=['a5','a1','on','ond'];
const UNDO=(()=>{
  const R=[],add=(ends,to,from,left)=>{for(const x of ends.split(' '))R.push([x==='-'?'':x,to,from.split(' '),left.split(' ')])};
  add('た たら たり','','end','on');add('だ だら だり','','end','ond');add('て','','te','on');add('で','','te','ond');
  for(const [q,z] of [['て',''],['で','゛']]){
    const v=x=>z?x.replace(/^./,c=>({ち:'じ',と:'ど',た:'だ'})[c]):x;
    add(['いる','る','みる','くれる','あげる'].map(x=>q+x).join(' '),q,'v1','te');
    add([...['おく','く','いく','しまう','ある','もらう','やる'].map(x=>q+x),v('ちゃう'),v('ちまう'),v('とく'),v('とる'),v('たる')].join(' '),q,'v5','te');
    add(q+'くる '+q+'来る',q,'vk','te');add(q+'ほしい '+q+'欲しい',q,'adj-i','te');add(q+'くださる',q,'v5','te');
    add(['も','は','ください','下さい','へん','ん','から'].map(x=>q+x).join(' ')+' '+v('ちゃ'),q,'end','te');
  }
  add('ます ました ましたら まして ません ませんでした ましょう ませ ながら なさい な そう つつ','','end','stem');
  add('たい やすい にくい づらい','','adj-i','stem');add('すぎる 過ぎる','','v1','stem');add('たがる はる','','v5','stem');
  add('ない','','adj-i','a5 a1');add('ず ずに ぬ ん んかった へん へんかった なきゃ なくちゃ なけりゃ ねえ ねぇ ねー ざる','','end','a5 a1');
  add('せる れる','','v1','a5');add('す','','v5','a5');add('させる られる','','v1','a1');add('さす','','v5','a1');
  add('る','','v1','e5');add('ば','','end','e5');add('れる','る','v1','v1 vk');add('れば','る','end','v1 vk');add('ろ','る','end','v1');add('よう','る','end','v1 vk');
  add('-','る','stem a1 on','v1 vk');
  for(const [u,r] of Object.entries(ROWS)){add(r[0],u,'a5','v5');add(r[1],u,'stem','v5');add(r[2],u,'e5','v5');add(r[3]+'う '+r[3]+'っ',u,'end','v5')}
  for(const u of 'うつる')add('っ',u,'on','v5');for(const u of 'ぬぶむ')add('ん',u,'ond','v5');
  add('い','く','on','v5');add('し','す','on','v5');add('い','ぐ','ond','v5');add('う','う','on','v5');add('行っ','行く','on','v5');add('いっ','いく','on','v5');
  add('さい','さる','stem','v5');add('しゃい','しゃる','stem','v5');
  add('し','する','stem a1 on','vs');add('さ','する','a5','vs');add('せ せえ','する','a1','vs');add('すれ','する','e5','vs');add('しよう しよっ しろ せよ','する','end','vs');
  add('き','くる','stem on','vk');add('こ けえ','くる','a1','vk');add('こい こよう','くる','end','vk');add('来い','来る','end','vk');
  add('く かった かったら かったり ければ けりゃ さ そう','い','end','adj-i');add('くて','い','te','adj-i');add('くない','い','adj-i','adj-i');add('すぎる 過ぎる','い','v1','adj-i');add('なさそう','ない','end','adj-i');
  return R;
})();
/* Every word a text can be a form of, as [word, kinds or null for the text itself, steps]. */
function uninflect(w){
  const out=[[w,null,0]],seen=new Set();
  for(const [x,kinds,n] of out){
    if(n>9)break;
    for(const [end,to,from,left] of UNDO){
      if(!x.endsWith(end)||(kinds?!from.some(k=>kinds.includes(k)):from.every(k=>HIDDEN.includes(k))))continue;
      const y=x.slice(0,x.length-end.length)+to,key=y+left;if(!y||(!end&&!/[いきぎしじちぢにひびぴみりえけげせぜてでねへべぺめれ来\u3400-\u9fff]$/.test(x))||seen.has(key))continue;
      /* 行って is far more often 行く than 行う. */
      seen.add(key);out.push([y,left,n+(to==='行く'?.5:1)]);
    }
  }
  return out;
}
const hira=t=>t.replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96));
async function rowsOf(list){
  const ix=(await openDicts()).transaction('rows').objectStore('rows').index('k'),ready=new Set(dicts.filter(d=>d.ready).map(d=>d.id));
  return new Map(await Promise.all([...new Set(list)].map(async w=>[w,(await got(ix.getAll(w))).filter(r=>ready.has(r.d))])));
}
/* The words that start at a place in the text, longest first: {word, reading, n: letters used, steps, score, defs, meta}. */
async function findWords(t,from=0,whole){
  const text=t.slice(from,from+24).split(/[\n\s。、！？!?「」…]/)[0],want=new Map();
  for(let n=text.length;n;n--){
    const x=text.slice(0,n);for(const y of new Set([x,hira(x)]))for(const [w,kinds,steps] of uninflect(y)){if(!want.has(w))want.set(w,[]);want.get(w).push({n,kinds,steps:steps+(y===x?0:1)})}
    if(whole)break;
  }
  const words=new Map(),more=new Map();
  const take=(r,v,use,w)=>{
    const id=v[0]+'\n'+(v[1]||v[0]);let o=words.get(id);if(!o)words.set(id,o={word:v[0],reading:v[1]||v[0],n:0,steps:99,score:-1e9,own:false,defs:[],meta:[]});
    if(use.n>o.n||(use.n===o.n&&use.steps<o.steps)){o.n=use.n;o.steps=use.steps}
    o.own||=v[0]===w;o.score=Math.max(o.score,+v[4]||0);if(!o.defs.some(d=>d.v===r.v&&d.d===r.d))o.defs.push({d:r.d,v:r.v,tags:v[2]||'',score:+v[4]||0,gloss:v[5]||[]});
  };
  for(const [w,rows] of await rowsOf(want.keys()))for(const r of rows){
    if(r.m)continue;const v=JSON.parse(r.v),kinds=(v[3]||'').split(' ');
    const use=want.get(w).filter(u=>!u.kinds||kinds.some(k=>k&&u.kinds.some(x=>k.startsWith(x)))).sort((a,b)=>b.n-a.n||a.steps-b.steps)[0];if(!use)continue;
    /* Some entries only name the word they are a form of. */
    const links=(v[5]||[]).filter(Array.isArray).map(g=>g[0]);
    if(links.length){for(const l of links)if(!more.has(l)||more.get(l).n<use.n)more.set(l,{n:use.n,steps:use.steps+1,seq:v[6]});v[5]=v[5].filter(g=>!Array.isArray(g));if(!v[5].length)continue}
    take(r,v,use,w);
  }
  if(more.size)for(const [w,rows] of await rowsOf(more.keys()))for(const r of rows){if(r.m)continue;const v=JSON.parse(r.v);if(v[0]===w&&v[6]===more.get(w).seq&&!(v[5]||[]).some(Array.isArray))take(r,v,more.get(w),w)}
  /* In はいどうも, 廃道 only fits by its sound, and ends inside a word. Such words come last. */
  const ends=new Set([...starts(t),t.length]),odd=o=>!o.own&&!o.steps&&!ends.has(from+o.n);
  const all=[...words.values()].sort((a,b)=>odd(a)-odd(b)||b.n-a.n||a.steps-b.steps||b.own-a.own||b.score-a.score).slice(0,16);
  const meta=await rowsOf(all.map(o=>o.word));
  for(const o of all){
    o.defs.sort((a,b)=>a.d-b.d||b.score-a.score);
    for(const r of meta.get(o.word))if(r.m){const [w,kind,x]=JSON.parse(r.v),of=x?.reading;if(w===o.word&&(!of||hira(of)===hira(o.reading)))o.meta.push({d:r.d,kind,x})}
  }
  return all;
}
/* The letter of a text under the finger, or null. */
function letterAt(el,x,y){
  const w=document.createTreeWalker(el,4),r=document.createRange();let node,i=0,best=null,far=10;
  while(node=w.nextNode())for(let k=0;k<node.length;k++,i++){
    r.setStart(node,k);r.setEnd(node,k+1);
    for(const b of r.getClientRects()){const d=Math.max(b.left-x,x-b.right,0)+Math.max(b.top-y,y-b.bottom,0);if(d<far){far=d;best=i}}
  }
  return best;
}
/* Starts at the word under the finger. On the た of 食べてた, that is 食べる. */
async function wordsAround(t,i){
  const S0=[...new Set([0,...starts(t)])].filter(s=>s<=i),s=S0.at(-1);
  if(!/[\u3400-\u9fff々ァ-ヺ]/.test(t.slice(s,i+1)))for(const b of S0.slice(-5,-1)){
    if(/[\n\s。、！？!?「」…]/.test(t.slice(b,i)))continue;const L=await findWords(t,b);if(L[0]?.steps&&b+L[0].n>i)return{L,s:b};
  }
  const L=await findWords(t,s);if(s===i||(L[0]&&s+L[0].n>i))return{L,s};
  return{L:await findWords(t,i),s:i};
}
let resume=null,trail=[],lookups=0,shutAt=0,saidIn=''; /* saidIn is the line of the word, for a new card */
async function lookUp(el,e,t=el.textContent,i=letterAt(el,e.clientX,e.clientY)){
  const was=el.textContent;if(i==null||!JA.test(t[i]))return false;if(rec)return true;
  const turn=++lookups,x=await wordsAround(t,i).catch(()=>null);if(turn!==lookups||$('dict').open||!el.isConnected||el.textContent!==was)return true;
  if(!x){status('The dictionary couldn\'t be read.');return true}
  resume=null;const f=film;
  if(f){if(f.frame?f.state===1:!$('film').paused){pauseWatch();resume=()=>{if(film===f){if(f.frame)tell({event:'command',func:'playVideo',args:[]});else $('film').play().catch(()=>{})}}}}
  else if(!$('app').classList.contains('paused')){stop();const c=feed[at];resume=()=>{if(feed[at]===c&&!panel)playLine()}}
  trail=[];saidIn=t.replace(/\n/g,' ');drawWords(x.L,t.slice(x.s,x.s+(x.L[0]?.n||i-x.s+1)));
  try{history.pushState({p:panel,d:1},'')}catch(e){}
  $('dict').showModal();$('dictBody').scrollTop=0;return true;
}
function drawWords(L,name){
  $('dictFor').textContent=name;$('dictBack').hidden=!trail.length;$('dictBody').dataset.name=name;
  $('dictBody').replaceChildren(...L.length?L.map(o=>{
    if(!droid)return drawWord(o);const msg=h('p','soft');msg.setAttribute('role','status');const s=savable(o,'Add to VOCABS',b=>saveWord(o,name,b,saidIn,msg));s.querySelector('.save').after(msg);return s;
  }):[h('p','soft','No entry was found.')]);
}
async function follow(word){
  if(view==='word'){$('wordIn').value=word;$('plusBody').scrollTop=0;findTyped();return}
  const turn=++lookups,L=await findWords(word,0,true).catch(()=>[]),b=$('dictBody');if(turn!==lookups||!$('dict').open)return;
  trail.push({name:b.dataset.name,nodes:[...b.childNodes],top:b.scrollTop});drawWords(L,word);b.scrollTop=0;
}
$('dictBack').onclick=()=>{lookups++;const x=trail.pop();if(!x)return;$('dictFor').textContent=$('dictBody').dataset.name=x.name;$('dictBody').replaceChildren(...x.nodes);$('dictBody').scrollTop=x.top;$('dictBack').hidden=!trail.length};
$('dictShut').onclick=()=>$('dict').close();
$('dict').onclick=e=>{if(e.target===$('dict'))$('dict').close()};
$('dict').onclose=()=>{lookups++;$('dictBody').textContent='';trail=[];if(history.state?.d){shutAt=Date.now();history.back()}const go=resume;resume=null;if(!document.hidden)go?.()};

function drawWord(o){
  const s=h('section','entry'),head=h('div','headword'),name=id=>dicts.find(d=>d.id===id)?.title.replace(/ ?[\[(].*$/,'')||'';head.lang='ja';head.append(h('b','',o.word));
  if(o.reading!==o.word)head.append(h('span','read',o.reading));s.append(head);
  const facts=h('div','facts');
  for(const m of o.meta){
    if(m.kind==='pitch')for(const p of m.x.pitches||[])facts.append(pitch(o.reading,p.position));
    if(m.kind==='freq'){let f=m.x?.frequency??m.x;f=f?.displayValue??f?.value??f;if(typeof f!=='object')facts.append(h('span','',name(m.d)+': '+f))}
  }
  if(facts.firstChild)s.append(facts);let last=0;
  for(const d of o.defs){
    if(d.d!==last&&dicts.filter(x=>x.ready&&x.words).length>1)s.append(h('div','from',name(d.d)));last=d.d;
    const b=h('div','def');if(d.tags)b.append(h('div','tags',d.tags));
    drawGloss(d,b);s.append(b);
  }
  return s;
}
function drawGloss(d,b){
  const plain=d.gloss.filter(g=>typeof g==='string'||g.type==='text').map(g=>g.text??g),rich=d.gloss.filter(g=>g.type==='structured-content');
  if(plain.length>1){const ul=h('ul');for(const g of plain)ul.append(h('li','',g));b.append(ul)}else if(plain.length)b.append(h('div','plain',plain[0]));
  for(const g of rich)b.append(rendered(g.content));
}
/* The reading with a line over its high part, which ends where the pitch drops, and Yomitan's number for it. */
function pitch(reading,at){
  const e=h('span','pitch');e.lang='ja';const M=reading.match(/.[ゃゅょぁぃぅぇぉャュョァィゥェォ]?/g)||[];
  const high=i=>typeof at==='string'?at[i]==='H':at===1?i===0:i>0&&(!at||i<at),drop=i=>typeof at==='string'?at[i]==='H'&&at[i+1]==='L':i===at-1;
  M.forEach((m,i)=>e.append(h('i',(high(i)?'hi':'')+(drop(i)?' drop':''),m)));e.append(' ['+at+']');return e;
}
/* Yomitan's structured content. Only these tags and styles are used, and pictures are left out. */
const TAGS=new Set('ruby rt rp table thead tbody tfoot tr td th span div ol ul li details summary'.split(' '));
const STYLES=new Set('fontStyle fontWeight fontSize color background backgroundColor textDecorationLine textDecorationStyle textDecorationColor borderColor borderStyle borderRadius borderWidth verticalAlign textAlign textEmphasis margin marginTop marginLeft marginRight marginBottom padding paddingTop paddingLeft paddingRight paddingBottom wordBreak whiteSpace listStyleType'.split(' '));
function rendered(c){
  if(c==null)return'';if(Array.isArray(c)){const f=document.createDocumentFragment();f.append(...c.map(rendered));return f}
  if(typeof c!=='object')return document.createTextNode(String(c));if(c.tag==='br')return h('br');if(c.tag==='img')return'';
  let e;
  if(c.tag==='a'){
    const href=String(c.href||'');e=h('a');
    if(href[0]==='?'){const q=new URLSearchParams(href).get('query');e.href='#';e.onclick=x=>{x.preventDefault();if(q)follow(q)}}
    else if(/^https:\/\//.test(href)){e.href=href;e.target='_blank';e.rel='noopener noreferrer'}
  }else e=h(TAGS.has(c.tag)?c.tag:'span');
  if(c.lang)e.lang=c.lang;if(c.title)e.title=c.title;for(const k of ['colSpan','rowSpan'])if(c[k])e[k]=c[k];
  for(const k of ['class','content'])if(c.data?.[k])e.dataset[k]=c.data[k];
  for(const [k,v] of Object.entries(c.style||{}))if(STYLES.has(k)&&!/url\(|image/i.test(v))e.style[k]=typeof v==='number'?v+'em':Array.isArray(v)?v.join(' '):v;
  e.append(rendered(c.content));
  if(c.tag==='table'){const box=h('div','wide');box.append(e);return box}
  return e;
}

/* ---- feed ---- */
let feed=[],at=0,builtDay=today();
const img=l=>audio.kind==='clips'&&l.img?audio.clips.get(l.img):null;
function buildFeed(){
  stop();builtDay=today();const V=vis();
  if(S.tab==='you')feed=[...dueLines().sort((a,b)=>boxOf(a)[0]-boxOf(b)[0]||a.n-b.n),...V.filter(l=>!boxOf(l))].map(l=>({l}));
  else feed=V.map(l=>({l}));
  const f=$('feed');f.textContent='';for(const c of feed)f.append(makeCard(c));f.append(endCard());
  at=-1;
  const want=S.tab==='ep'?feed.findIndex(c=>c.l.n>=(S.pos[S.set]??0)):0;show(Math.max(0,want));
}
function endCard(){
  const e=h('section','card end'),V=vis(),later=V.filter(l=>dueIn(l)>0),L=lines();
  if(!sets[S.set]){const b=h('button','main','Add a video');b.onclick=()=>openPanel('add');e.append(h('h2','','No videos yet'),h('p','','Add a script and its audio to start practicing.'),b);return e}
  if(!L.length)e.append(h('h2','','This video has no lines'));
  else if(S.tab==='you'){e.append(h('h2','','All caught up'),h('p','',later.length?'The next review is '+inDays(Math.min(...later.map(dueIn)))+'.':'You\'ve reached the end of today\'s lines.'))}
  else e.append(h('h2','','That\'s the whole video'));
  const b=h('button','main','Back to the first line');b.onclick=()=>{if(S.tab==='you')buildFeed();else show(0)};if(L.length)e.append(b);
  return e;
}
function makeCard(c){
  const l=c.l,e=c.el=h('section','card');e.setAttribute('aria-label','Line '+l.n);
  const back=h('img','back'),still=h('img','still');back.alt=still.alt='';back.hidden=still.hidden=true;
  const tap=h('button','tap');tap.setAttribute('aria-label','Play or pause');tap.append(icon('play'));tap.onclick=toggle;
  const cap=h('div','cap'),txt=h('div','txt'),who=h('div','who',cur().name+' ');who.append(h('span','','· Line '+l.n+' · '+fmt(l.s)));
  const ja=h('p','ja');ja.lang='ja';paint(ja,l.ja);ja.onclick=async e=>{if(!await lookUp(ja,e))toggle()};const mean=h('button','mean');mean.onclick=()=>meaning(c);
  txt.append(who,ja,mean);
  cap.append(txt,h('div','hint'));e.append(back,still,h('div','shade'),tap,cap,h('div','rail'));drawCard(c);return e;
}
function drawCard(c){
  const l=c.l,e=c.el,b=boxOf(l),q=s=>e.querySelector(s);
  q('.hint').replaceChildren(h('span','','← Again · box 1'),h('span','',S.tab==='you'?'↑ Got it · box '+nextBox(l,true):'↑ Next line'));
  const m=q('.mean');m.textContent='';m.setAttribute('aria-expanded',!!c.open);
  if(!c.open)m.append(h('span','soft','Tap to show the meaning'));
  else{m.append(h('span','',l.en||'(no English for this line)'));if(l.std){const s=h('span','soft','Standard: '+l.std);s.lang='ja';m.append(s)}if(l.note)m.append(h('span','soft',l.note))}
  const rail=q('.rail');rail.textContent='';
  const badge=h('div','badge',b?b[0]:'–');badge.append(h('small','',b?'box':'new'));rail.append(badge);
  const add=(name,ic,label,go,cls)=>{const x=h('button',cls);x.dataset.do=name;x.append(ic?icon(ic):h('b','',S.speed+'×'),h('span','',label));x.onclick=go;rail.append(x)};
  add('speed',null,'Speed',cycleSpeed,S.speed<1?'on':'');
  add('rec','mic',rec==='rec'?'Stop':'Record',record,rec==='rec'?'live':'');
  add('shadow','shadow',rec==='shadow'?'Stop':'Shadow',shadow,rec==='shadow'?'live':'');
  if(takes[S.set+':'+l.n]){add('mine','me','My take',mine);add('both','both','Compare',compare)}
}
const drawCards=l=>feed.forEach(c=>{if(!l||c.l===l)drawCard(c)});
function meaning(c=feed[at]){if(c){c.open=!c.open;drawCard(c)}}
const calm=matchMedia('(prefers-reduced-motion:reduce)');
function show(i,smooth){
  const f=$('feed');i=Math.max(0,Math.min(feed.length,i));
  const top=f.children[i].offsetTop;
  if(smooth&&!calm.matches){f.scrollTo({top,behavior:'smooth'});return}
  f.scrollTo({top,behavior:'instant'});activate(i);
}
function activate(i){
  if(i===at)return;stopRec();stop();at=i;$('bar').style.width=0;
  feed.forEach((c,j)=>{
    c.el.classList.toggle('on',j===i);const near=Math.abs(j-i)<3,u=near&&img(c.l);
    for(const m of c.el.querySelectorAll('.back,.still')){if(u){if(m.getAttribute('src')!==u)m.src=u;m.hidden=false}else{m.removeAttribute('src');m.hidden=true}}
  });
  const c=feed[i];if(!c)return;if(S.tab==='ep'){S.pos[S.set]=c.l.n;persist()}
  if(audio.el&&!panel)playLine();
}
$('feed').addEventListener('scroll',()=>{const f=$('feed');const h=f.lastElementChild?.getBoundingClientRect().height;if(!h)return;const i=Math.round(f.scrollTop/h);if(Math.abs(f.scrollTop-i*h)<h*.3)activate(Math.min(i,feed.length))},{passive:true});
new ResizeObserver(()=>{const f=$('feed');if(f.children[at])f.scrollTo({top:f.children[at].offsetTop,behavior:'instant'})}).observe($('feed'));
function refresh(){const i=at;at=-1;activate(Math.max(0,i))}
function goTab(t){if(S.home!==t){if(panel===HOME)sync();leaveTab();S.home=t;enterTab()}persist();if(panel===HOME){drawTabs();openCards(true)}else openPanel(HOME)}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>goTab(b.dataset.tab));
/* Swiping sideways goes to the tab beside it. On a card, left means Again, so there only right does; the bar with the tabs takes both.
   touchmove keeps the browser from going back a page. With touch-action instead, Chrome sometimes ignores a tap right after a quick swipe. */
function turnTab(d){const L=Object.keys(TABS),t=L[L.indexOf(S.home)+d];if(t)goTab(t)}
{
  let d=null;
  for(const e of [$('p-cards'),$('tabs')]){
    e.addEventListener('touchstart',e=>{const t=e.touches[0];d=e.touches.length===1?{x:t.clientX,y:t.clientY}:null},{passive:true});
    e.addEventListener('touchmove',e=>{const t=e.touches[0];if(d&&panel===HOME&&Math.abs(t.clientX-d.x)>Math.abs(t.clientY-d.y)&&e.cancelable)e.preventDefault()},{passive:false});
    e.addEventListener('touchend',e=>{if(!d)return;const t=e.changedTouches[0],x=t.clientX-d.x,y=t.clientY-d.y;d=null;if(panel===HOME&&Math.abs(x)>50&&Math.abs(x)>1.3*Math.abs(y))turnTab(x<0?1:-1)});
  }
}
function drawTabs(){document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',panel===HOME&&b.dataset.tab===S.home))}

/* ---- cards from AnkiDroid ---- */
/* The home screen: due cards of an Anki deck, one per screen. VOCABS and LISTENING differ only in their deck. SHADOWING is still empty.
   AnkiDroid keeps the schedule and decides the order. S.home is the open tab and S.decks the deck of each tab, as {id, name}.
   cards is the queue and face its first card, the one on screen. The first DRAWN cards are complete, each in frames of its own,
   so a swipe only moves them: nothing is loaded in between. Ratings go to AnkiDroid in the background, one after the other.
   away holds the queues of the tabs that aren't open. Their cards stay in the page, only invisible. */
const TABS={vocabs:'VOCABS',listening:'LISTENING',shadowing:'SHADOWING'};
const DRAWN=3,GLIDE=250; /* GLIDE is also in style.css */
let face=null,cards=[],cardsLeft=0,cardTurn=0,cardAudio=null,drag=null;
let sending=Promise.resolve(),filling=null,fillNext=null;
const rated=new Map(); /* when AnkiDroid got the rating of a card, or Infinity until then */
const cardKey=c=>c.note+'/'+c.ord;
const away={};
function leaveTab(){
  hush();dropCard();if(face)for(const s of [face.front,face.back])onScreen(s.frame,false);
  cards.forEach(c=>c.el?.classList.add('away'));away[S.home]={cards,left:cardsLeft,at:Date.now()};cards=[];face=null;
}
/* The card that was on screen is there again at once, as it was. It isn't a new card, so its sound doesn't play again. */
function enterTab(){
  const q=away[S.home];delete away[S.home];cards=q?.cards||[];cardsLeft=q?.left||0;cards.forEach(c=>c.el?.classList.remove('away'));
  if(!cards.length)return;
  face=cards[0];face.at+=Date.now()-q.at;$('deckMsg').replaceChildren();$('deckCard').style.backgroundColor=face.el.style.backgroundColor;onScreen((face.open?face.back:face.front).frame);cardHint();
}
/* For a new media folder: every card has to be drawn again. */
function forgetCards(){for(const t in away){away[t].cards.forEach(c=>c.el?.remove());delete away[t]}face=null}
function blank(title,text,label,go){
  hush();cards.forEach(c=>c.el?.remove());cards=[];face=drag=null;$('deckHint').textContent='';
  message(title,text,label,go);
}
function message(title,text,label,go){
  const L=[h('h2','',title)];if(text)L.push(h('p','',text));if(label){const b=h('button','main',label);b.onclick=go;L.push(b)}
  $('deckMsg').className=title==='Loading…'?'slow':'';$('deckMsg').replaceChildren(...L);
}
/* The chosen deck, or at first the one with the tab's own name. */
function deckFor(tab,all){
  if(S.decks?.[tab])return S.decks[tab];const d=all.find(d=>d.name.trim().toUpperCase()===TABS[tab]);
  if(d){S.decks={...S.decks,[tab]:{id:d.id,name:d.name}};persist()}return d;
}
/* With keep, the cards stay if AnkiDroid would still show them. */
async function openCards(keep){
  const tab=S.home,my=++cardTurn;
  if(tab==='shadowing'){blank('Shadowing coming soon');return}
  if(!droid||!srv){blank('Cards are on your phone','They come from AnkiDroid, so this tab works only in the Android app.');return}
  if(!keep||!face)blank('Loading…');
  try{
    const d=S.decks?.[tab]||deckFor(tab,(await ask('anki/decks')).decks);if(my!==cardTurn)return;
    if(!d){blank('Which deck?','Choose the AnkiDroid deck for '+TABS[tab]+'.','Choose a deck',()=>{openPanel('set');$('ankiBox').scrollIntoView()});return}
    await fill(d.id,tab,my,keep&&!face?.open); /* a card with its back open never goes away by itself */
  }catch(e){if(my===cardTurn)blank('AnkiDroid didn\'t open',why(e),'Try again',()=>openCards())}
}
/* Gets the next cards. Cards that are here already stay as they are; the card on screen also stays when AnkiDroid
   leaves it out, unless check is set. A card rated after the question was asked may still be in the answer, so it is left out: when
   it is due again, a later answer has it. */
async function fill(id,tab,my,check){
  await sending;if(my!==cardTurn)return;
  const asked=performance.now(),x=await ask('anki/next?deck='+id);if(face)await still();if(my!==cardTurn)return;
  const now=x.cards.filter(c=>!(rated.get(cardKey(c))>asked)),same=(L,c)=>L.find(o=>cardKey(o)===cardKey(c));
  const stay=cards.filter((c,i)=>c.id===id&&(i<(check?0:1)||same(now,c)?.state===c.state));
  cards.forEach(c=>{if(!stay.includes(c))c.el?.remove()});
  const first=stay.slice(0,2); /* the next card is complete already, so it keeps its place; the others follow AnkiDroid's order */
  cards=[...first,...now.filter(c=>!same(first,c)).map(c=>same(stay,c)||{...c,files:x.files,folder:x.folder,id,tab,open:false})];
  cardsLeft=x.review+x.learning+x.fresh;
  if(cards.length){$('deckMsg').replaceChildren();drawQueue()}
  else if(now.length<x.cards.length)return fill(id,tab,my);
  else{blank('No cards due',x.deck+': '+x.review+' to review, '+x.learning+' learning, '+x.fresh+' new.','Look again',()=>openCards());sync()}
}
/* The same in the background, one at a time. */
function refill(id,tab){
  const my=cardTurn;if(filling){fillNext={id,tab,my};return}
  filling=fill(id,tab,my).catch(e=>{if(my!==cardTurn)return;if(face)status(why(e));else blank('AnkiDroid didn\'t open',why(e),'Try again',()=>openCards())})
    .then(()=>{const n=fillNext;filling=fillNext=null;if(n?.my===cardTurn)refill(n.id,n.tab)});
}
function drawQueue(){
  if(!cards[0].el)buildCard(cards[0]);buildSoon();
  cards.forEach((c,i)=>{if(c.el){c.el.style.zIndex=-i;c.el.inert=i>0}});
  const c=cards[0];if(face!==c){face=c;c.at=Date.now();$('deckCard').style.backgroundColor=c.el.style.backgroundColor;onScreen(c.front.frame);playCard(c.front.sounds)}
  cardHint();
}
function cardHint(){
  const c=face,T=c.times||[],good=T[c.buttons>=4?2:1],clean=x=>x?' · '+x.replace(/[\u2066-\u2069]/g,''):'';
  $('deckHint').replaceChildren(...(c.open?['← Again'+clean(T[0]),'↑ Good'+clean(good)]:['Double tap for the back',cardsLeft+' left']).map(x=>h('span','',x)));
}
/* Building a card takes long enough to be seen as a stutter, so the cards behind wait until nothing moves, and come one at a time. */
let moving=0,building=false;
const still=async()=>{do{await wait(Math.max(0,moving-performance.now()));await new Promise(go=>window.requestIdleCallback?requestIdleCallback(go,{timeout:300}):setTimeout(go))}while(drag||performance.now()<moving)};
async function buildSoon(){
  if(building)return;building=true;
  for(;;){await still();const i=cards.findIndex((c,i)=>i<DRAWN&&!c.el);if(i<0)break;const c=cards[i];buildCard(c);c.el.style.zIndex=-i;c.el.inert=i>0}
  building=false;
}
const SOUND_TAG=/\[sound:([^\]]+)\]/g;
/* Both sides with their pictures and sounds, before the card is on screen. Frames may not move in the page later: that reloads them. */
function buildCard(c){
  c.el=h('div');c.audio=new Map();
  c.front=cardSide(c,c.front,'Front of the card');c.back=cardSide(c,c.back,'Back of the card');c.back.frame.className='off';
  $('deckCard').append(c.el);
}
function cardSide(c,html,title){
  const t=h('textarea'),sounds=[];
  /* Lapis puts sounds inside its scripts too, so this may only use characters that are safe there. */
  html=html.replace(SOUND_TAG,(_,n)=>{t.innerHTML=n;sounds.push(t.value);return'<a class="replay-button soundLink" href="#" data-sound="'+encodeURIComponent(t.value).replace(/'/g,'%27')+'"><span><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="30"></circle><path d="M25 18v28l22-14z"></path></svg></span></a>'});
  const f=h('iframe');f.title=title;f.setAttribute('sandbox','allow-scripts');
  /* The same classes as in AnkiDroid's dark mode, because card styles look for them. */
  f.srcdoc='<!doctype html><html class="mobile android linux js"><head><meta charset="utf-8"><base href="'+location.origin+c.files+'"><style>'+CARD_CSS+'</style><style>'+c.css+'</style><script>('+inCard+')()<\/script></head><body class="card card'+(+c.ord+1)+' nightMode night_mode"><div id="content" dir="auto">'+html+'</div></body></html>';
  c.el.append(f);if(c.folder)sounds.forEach(n=>cardSound(c,n));return{frame:f,sounds,ready:false};
}
function cardSound(c,n){
  let a=c.audio.get(n);if(!a){a=new Audio();a.preload='auto';a.src=c.files.slice(1)+encodeURIComponent(n);c.audio.set(n,a)}return a;
}
/* Tells a side that it is on screen now, so that it may play its own sounds, or that it isn't any more. */
const onScreen=(f,yes=true)=>f.contentWindow?.postMessage({shown:yes},'*');
/* The front stays until the back is ready, so nothing flashes. */
function turnOver(c){if(!c.back.ready)return;c.back.frame.className='';c.front.frame.className='off';onScreen(c.back.frame)}
const CARD_CSS='html{background:#000;overscroll-behavior:none;touch-action:pan-y}body{margin:0;overflow-wrap:break-word;color:#fff;background:#000}#content{margin:.5em}img,video{max-width:100%}li{text-align:start}pre{text-align:left}.replay-button{text-decoration:none}.replay-button span{display:inline-block;vertical-align:middle;padding:5px}.replay-button svg{width:32px;height:32px}.replay-button circle{fill:#d3d3d3}.replay-button path{fill:#000}';
/* Runs inside the card's frame, so it can't use anything from this file. The frame can't reach the app and only sends messages. */
function inCard(){
  const say=m=>parent.postMessage(m,'*');
  /* A frame like this has no storage, and templates that use it would stop. */
  for(const k of ['localStorage','sessionStorage']){const m=new Map();Object.defineProperty(window,k,{value:{getItem:i=>m.get(String(i))??null,setItem:(i,v)=>{m.set(String(i),String(v))},removeItem:i=>{m.delete(String(i))},clear:()=>m.clear(),key:i=>[...m.keys()][i]??null,get length(){return m.size}}})}
  /* The color behind everything is the one of <html>, or else of <body>. */
  const color=e=>{const b=getComputedStyle(e).backgroundColor;return/^rgba\(.*, 0\)$/.test(b)?'':b};
  document.addEventListener('DOMContentLoaded',()=>say({ready:1,color:color(document.documentElement)||color(document.body)}));
  /* A card is drawn before its turn, and its own players must wait for that. */
  let shown=false;const held=new Set();
  document.addEventListener('play',e=>{if(!shown){e.target.pause();held.add(e.target)}},true);
  addEventListener('message',e=>{
    if(e.source!==parent)return;const on=e.data?.shown;
    if(on===false)document.querySelectorAll('audio,video').forEach(m=>m.pause());else if(on&&!shown){shown=true;held.forEach(m=>m.play().catch(()=>{}))}
  });
  document.addEventListener('click',e=>{
    const a=e.target.closest?.('a');if(!a)return;e.preventDefault();
    if(a.dataset.sound)say({sound:decodeURIComponent(a.dataset.sound)});else if(/^https:/.test(a.getAttribute('href')||''))say({link:a.href});
  },true);
  /* Swiping up scrolls a long card first. It counts once the end is on screen when the swipe starts. */
  const rooms=(el,down,back)=>{
    const root=document.scrollingElement;
    for(;el;el=el.parentElement){
      const s=getComputedStyle(el),scrolls=x=>el===root||/auto|scroll/.test(x);
      if(down?scrolls(s.overflowY)&&el.scrollHeight-el.clientHeight-el.scrollTop>3:el!==root&&scrolls(s.overflowX)&&(back?el.scrollLeft>3:el.scrollWidth-el.clientWidth-el.scrollLeft>3))return true;
    }
    return false;
  };
  let s=null,tap=null;
  document.addEventListener('touchstart',e=>{
    if(e.touches.length>1){s=tap=null;return}
    /* Measured on the screen, because the card moves with the finger. */
    const t=e.touches[0];s={x:t.screenX,y:t.screenY,at:e.timeStamp,way:'',down:rooms(e.target,true),wide:rooms(e.target,false),back:rooms(e.target,false,true)};
  },{passive:true});
  /* The first move decides the direction. Without preventDefault the browser would scroll and send only few moves. */
  document.addEventListener('touchmove',e=>{
    if(!s)return;const t=e.touches[0],x=t.screenX-s.x,y=t.screenY-s.y;if(!x&&!y)return;
    if(!s.way)s.way=Math.abs(y)>=Math.abs(x)?y<0&&!s.down?'up':'none':x<0?s.wide?'none':'left':s.back?'none':'right';
    if(s.way==='none')return;if(e.cancelable)e.preventDefault();say({drag:s.way,by:s.way==='up'?y:x});
  },{passive:false});
  document.addEventListener('touchcancel',()=>{if(s?.way)say({drop:1});s=null});
  document.addEventListener('touchend',e=>{
    if(!s||e.touches.length)return;const t=e.changedTouches[0],x=t.screenX-s.x,y=t.screenY-s.y,o=s;s=null;
    if(o.way){
      const far={up:-y,left:-x,right:x}[o.way]>70;say(far?{swipe:o.way}:{drop:1});
      if(far||Math.hypot(x,y)>=14){tap=null;return}
    }
    if(Math.hypot(x,y)>=14||e.timeStamp-o.at>350||e.target.closest?.('a,button,input,summary'))tap=null;
    else if(tap&&e.timeStamp-tap.at<350&&Math.hypot(t.screenX-tap.x,t.screenY-tap.y)<50){tap=null;say({twice:1})}
    else tap={x:t.screenX,y:t.screenY,at:e.timeStamp};
  },{passive:true});
}
addEventListener('message',e=>{
  const from=c=>c.el&&[c.front,c.back].find(s=>s.frame?.contentWindow===e.source),c=[cards,...Object.values(away).map(q=>q.cards)].flat().find(from);if(!c)return;const m=e.data||{};
  if(m.ready){
    const s=from(c);s.ready=true;
    if(s===c.front){c.el.style.backgroundColor=m.color;if(c===face){$('deckCard').style.backgroundColor=m.color;onScreen(s.frame)}}else if(c.open)turnOver(c);
  }
  if(c!==face||panel!==HOME)return;
  if(typeof m.sound==='string')playCard([m.sound]);
  if(typeof m.link==='string'&&m.link.startsWith('https:'))location.href=m.link; /* MainActivity opens it in the browser */
  if(m.swipe==='right'){turnTab(-1);return}
  if(!c.open){if(m.twice||m.swipe){c.open=true;turnOver(c);cardHint();playCard(c.back.sounds)}}
  else if(m.swipe)rateCard(m.swipe==='up');
  else if(m.drop)dropCard();
  else if((m.drag==='up'||m.drag==='left')&&Number.isFinite(m.by))pullCard(m.drag,Math.min(0,m.by));
});
/* The card follows the finger. Going up, the next one comes right behind it, like pages; to the left, it lies underneath. */
function pullCard(way,by){
  const c=face.el,n=cards[1]?.el;drag=way;c.classList.remove('glide');c.style.transform='translate'+(way==='up'?'Y':'X')+'('+by+'px)';
  if(n){n.classList.remove('glide');n.style.transform=way==='up'?'translateY(calc(100% + '+by+'px))':''}
}
function dropCard(){
  if(!drag)return;moving=performance.now()+GLIDE+50;const c=face.el,n=cards[1]?.el;c.classList.add('glide');c.style.transform='';
  if(n&&drag==='up'){n.classList.add('glide');n.style.transform='translateY(100%)'}drag=null;
}
function rateCard(good){
  const c=face,k=cardKey(c),ms=Date.now()-c.at,way=good?'up':'left',out=c.el;
  if(drag!==way)pullCard(way,0);void out.offsetWidth; /* the glide starts from here */
  drag=null;cards.shift();out.inert=true;out.style.zIndex=1;out.classList.add('glide');out.style.transform=good?'translateY(-100%)':'translateX(-100%)';
  moving=performance.now()+GLIDE+50;still().then(()=>out.remove());
  if(cards[0]&&!cards[0].el)buildCard(cards[0]); /* only after very quick swipes */
  const n=cards[0]?.el;if(n){n.classList.add('glide');n.style.transform='';drawQueue()}
  else{hush();face=null;$('deckHint').textContent='';message('Loading…')}
  rated.set(k,Infinity);
  sending=sending.then(async()=>{
    try{
      const r=await ask('anki/answer','PUT',JSON.stringify({tab:c.tab,deck:c.id,note:c.note,ord:c.ord,state:c.state,buttons:c.buttons,good,ms}));
      if(r.stale)status('This card was already answered in AnkiDroid.');else{S.unsynced=(S.unsynced||0)+1;persist();drawSync();if(r.unlogged)status('The card is rated, but it\'s missing from your stats.')}
    }catch(e){status(why(e));if(S.home===c.tab)refill(c.id,c.tab)} /* AnkiDroid still has the card, so it comes back */
    rated.set(k,performance.now());
  });
  if(cards.length<=DRAWN)refill(c.id,c.tab);
}
function hush(){cardAudio?.pause();cardAudio=null}
async function playCard(files){
  hush();if(!files.length||panel!==HOME||document.hidden||$('plus').open)return;const c=face;
  for(const n of files){
    const a=cardAudio=cardSound(c,n);if(a.currentTime)a.currentTime=0;
    await new Promise(next=>{
      const fail=()=>{status(c.folder?'The sound '+n+' isn\'t in the media folder.':'To hear sounds and see pictures, choose AnkiDroid\'s media folder in Settings.');next()};
      a.onended=next;if(a.error)fail();else{a.onerror=fail;a.play().catch(()=>{})}
    });
    if(cardAudio!==a)return;
  }
}

/* ---- sync with AnkiWeb ---- */
/* AnkiDroid does the sync. It only takes the request and never says how the sync ended. S.unsynced counts the ratings and new words since the
   last request and S.syncAt is its time. AnkiDroid ignores requests that come too soon, so those aren't sent. */
const SYNC_GAP=3e5;
let syncing=false;
function drawSync(){const n=S.unsynced||0,b=$('syncBtn');b.classList.toggle('due',n>0);b.setAttribute('aria-label','Sync AnkiDroid. '+(n?many(n,'change')+' not synced':'Everything is synced'))}
async function sync(byHand){
  await sending; /* the last ratings belong to it */
  if(!droid||!srv||syncing||!byHand&&(!S.unsynced||document.hidden))return;
  const gone=Date.now()-(S.syncAt||0),n=S.unsynced||0;
  if(gone>=0&&gone<SYNC_GAP){if(byHand)status('AnkiDroid can sync again in '+many(Math.ceil((SYNC_GAP-gone)/6e4),'minute')+'.');return}
  syncing=true;$('syncBtn').classList.add('spin');
  try{await ask('anki/sync','PUT');S.unsynced-=n;S.syncAt=Date.now();persist();drawSync()}catch(e){status(why(e))}
  await wait(700);syncing=false;$('syncBtn').classList.remove('spin');
}
$('syncBtn').onclick=()=>sync(true);$('syncBtn').hidden=!droid;$('tabs').classList.toggle('beside',!!droid);drawSync();

/* ---- other screens ---- */
const HOME='cards';
let panel=HOME,leaving=0;
/* Where the phone's Back button leads, if not to HOME. */
const UP={set:'profile',updates:'set',lines:'set',boxes:'set',add:'set',vocab:'set'};
/* '' is the feed of lines. HOME is where the phone's Back button ends, so every other screen has a history entry. */
const deeper=()=>{if(panel!==HOME&&!history.state?.p)try{history.pushState({p:1},'')}catch(e){}};
/* first is the video Watch opens with. */
function openPanel(p,fromBack,first){
  if(p===panel){if(!p)show(0);return}
  /* Closes right away: YouTube's player can add history entries, and then going back wouldn't reach this page. */
  if(p===HOME&&!fromBack&&history.state?.p){leaving=Date.now();history.back()}
  if(panel===HOME){sync();dropCard()}closeWatch();hush();panel=p;deeper();stopRec();stop();$('app').classList.toggle('watch',p==='watch');$('app').classList.toggle('home',p===HOME);$('feed').inert=!!p;$('tabs').inert=!['',HOME].includes(p);drawTabs();
  document.querySelectorAll('.panel').forEach(e=>e.hidden=e.id!=='p-'+p);
  document.querySelectorAll('nav [data-p]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.p===(UP[p]?'profile':p)));
  if(p==='lines')drawList();if(p==='boxes')drawBoxes();if(p==='set'){drawSet();drawDicts();showYtdlp();drawKeys();drawDecks()}if(p===HOME)openCards(true);if(p==='watch')showReel(first);else fit();if(p==='vocab')openVocab();if(p==='updates')drawUpdates();if(p==='profile')drawStats();
  if(!p&&audio.el&&feed[at])playLine();
}
addEventListener('popstate',()=>{
  for(const d of [$('dict'),$('plus')])if(d.open){d.close();return}
  if(Date.now()-shutAt<1000){shutAt=0;deeper();return}
  const mine=Date.now()-leaving<1000,big=!mine&&full;leaving=0;if(big)setFull(false);
  if(mine||big)deeper();else if(panel!==HOME)openPanel(UP[panel]||HOME,true);
});
document.querySelectorAll('nav [data-p]').forEach(b=>b.onclick=()=>openPanel(b.dataset.p));
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>openPanel(b.dataset.go));
$('gearBtn').onclick=()=>{openPanel('set');$('p-set').scrollTop=0};$('setBack').onclick=()=>openPanel('profile');
function drawList(){
  const ul=$('list');ul.textContent='';drawChips();
  for(const l of vis()){
    const li=h('li',feed[at]?.l===l?'cur':''),b=h('button'),u=img(l),d=dueIn(l);let pic=h('span','no');
    if(u){pic=h('img');pic.loading='lazy';pic.alt='';pic.src=u}
    const t=h('span','t'),ja=h('span');t.lang='ja';paint(ja,l.ja);t.append(ja,h('small','','Line '+l.n+' · '+fmt(l.s)));
    b.append(pic,t,h('span','bx'+(d===0?' due':''),d==null?'New':d===0?'Box '+boxOf(l)[0]+' · due':'Box '+boxOf(l)[0]));
    b.onclick=()=>{S.tab='ep';S.pos[S.set]=l.n;persist();buildFeed();openPanel('')};li.append(b);ul.append(li);
  }
  ul.querySelector('.cur')?.scrollIntoView({block:'center'});
}
$('reviewBtn').onclick=()=>{S.tab='you';persist();buildFeed();openPanel('')};
function drawSet(){
  const sel=$('setSel');sel.textContent='';
  for(const id of customIds){const o=h('option','',sets[id].name);o.value=id;sel.append(o)}
  sel.value=S.set;$('setBox').hidden=$('phoneBtn').hidden=$('delSetBtn').hidden=!sets[S.set];$('delSetBtn').dataset.sure='';$('delSetBtn').textContent='Remove this video';
  $('clipEx').textContent=lines()[0]?.a||'….mp3';$('ytUrl').value=S.yt[S.set]||'';drawChips();showSrc();drawYt();
}
function drawChips(){
  const on=(q,f)=>document.querySelectorAll(q).forEach(b=>b.setAttribute('aria-pressed',f(b)));
  on('.chip[data-speed]',b=>+b.dataset.speed===+S.speed);on('.chip[data-rep]',b=>+b.dataset.rep===+S.rep);on('.chip[data-f]',b=>b.dataset.f===S.filter);
  $('autoBtn').setAttribute('aria-pressed',!!S.auto);$('autoNote').textContent=S.auto?(+S.rep?'Works when you open a line from Lines. In a review, lines wait for your swipe.':'With Loop on, a line repeats until you swipe.'):'';
}
document.querySelectorAll('.chip[data-speed]').forEach(b=>b.onclick=()=>setSpeed(+b.dataset.speed));
document.querySelectorAll('.chip[data-rep]').forEach(b=>b.onclick=()=>{S.rep=+b.dataset.rep;persist();drawChips()});
$('autoBtn').onclick=()=>{S.auto=!S.auto;persist();drawChips()};
document.querySelectorAll('.chip[data-f]').forEach(b=>b.onclick=()=>{S.filter=b.dataset.f;persist();buildFeed();drawList()});
function setSpeed(v){S.speed=v;if(audio.el)audio.el.playbackRate=v;persist();drawChips();drawCards()}
function cycleSpeed(){const o=[1,.85,.75,.6];setSpeed(o[(o.indexOf(+S.speed)+1)%o.length])}
$('setSel').onchange=e=>{const v=e.target.value;clearAudio();S.set=v;persist();buildFeed();drawSet();loadStored()};

/* ---- audio ---- */
function showSrc(){
  $('srcState').textContent=audio.kind==='ep'?'The episode file is loaded.':audio.kind==='clips'?many(lines().filter(l=>audio.clips.has(l.a)).length,'line')+' of '+lines().length+' have audio.':'This video has no audio yet. Add it below.';
  $('srcBox').open=!audio.kind;
}
function setEp(file){useEp(URL.createObjectURL(file),/^video/.test(file.type))}
function useEp(url,video){
  const v=$('vid');if(v.src)URL.revokeObjectURL(v.src);
  v.src=url;$('app').classList.toggle('video',video);
  audio.kind='ep';audio.el=v;audio.clips=null;showSrc();refresh();
  if(listOpen())drawLib();
}
function setClips(files){
  const m=new Map();for(const f of files)m.set(f.name,f);
  const L=lines();const hit=L.filter(l=>m.has(l.a)).length;
  if(!hit){status('None of those files match this video. Clip names should look like '+(L[0]?.a||'')+'.');return false}
  if(audio.clips)for(const u of audio.clips.values())URL.revokeObjectURL(u);
  const u=new Map();for(const l of L)for(const n of [l.a,l.img])if(n&&m.has(n))u.set(n,URL.createObjectURL(m.get(n)));
  useClips(u);status(hit+' of '+L.length+' lines have audio.');return true;
}
function useClips(u){
  audio.kind='clips';audio.clips=u;audio.el=new Audio();$('app').classList.remove('video');
  showSrc();refresh();
}
function clearAudio(){
  stop();const v=$('vid');if(v.src){URL.revokeObjectURL(v.src);v.removeAttribute('src');v.load()}$('app').classList.remove('video');
  if(audio.kind==='clips'){audio.el.removeAttribute('src');audio.el.load()}
  audio.kind=null;audio.el=null;audio.clips=null;
}
async function upload(id,files,path){
  uploads++;let n=0,err=null;
  try{
    for(const f of files){
      if(n%10===0)status('Saving '+(files.length>1?(n+1)+' of '+files.length:f.name)+'. Keep the app open.');
      media[id]=(await api('PUT','/'+id+path(f),f)).audio;n++;
    }
  }catch(e){err=e}
  uploads--;
  status(err?(files.length>1?n+' of '+files.length+' files were saved. ':'The audio wasn\'t saved. ')+why(err):'Saved in the app.');
  return !err;
}
addEventListener('beforeunload',e=>{if(uploads)e.preventDefault()});
const keepEp=(id,f)=>srv?upload(id,[f],f=>'/episode/'+encodeURIComponent(f.name)+(/^video/.test(f.type)?'?video=1':'')):idbPut('ep:'+id,{f});
function keepClips(id,files){
  const want=new Set(sets[id].lines.flatMap(l=>[l.a,l.img]).filter(Boolean)),keep=files.filter(f=>want.has(f.name));
  return srv?upload(id,keep,f=>'/clips/'+encodeURIComponent(f.name)):idbPut('clips:'+id,{fs:keep});
}
$('epFile').onchange=e=>{const f=e.target.files[0];if(!f)return;e.target.value='';stop();setEp(f);thenPack(S.set,keepEp(S.set,f))};
$('clipFiles').onchange=e=>{const fs=[...e.target.files];if(!fs.length)return;e.target.value='';stop();if(setClips(fs))thenPack(S.set,keepClips(S.set,fs))};

function wait(ms){return new Promise(r=>setTimeout(r,ms))}
const paused=on=>{$('app').classList.toggle('paused',on);awake(!on)};
function stop(){playing++;const el=audio.el;if(el&&!el.paused)el.pause();paused(true)}
const blocked=e=>{if(e?.name!=='AbortError'&&e?.name!=='NotAllowedError')status('This line\'s audio couldn\'t be played.')};
function playSeg(l,token){
  return new Promise(res=>{
    const el=audio.el;if(!el){res(false);return}
    const rate=+S.speed||1,bar=$('bar');
    const setRate=()=>{el.playbackRate=rate;try{el.preservesPitch=true}catch(e){}};
    if(audio.kind==='clips'){
      const u=audio.clips.get(l.a);if(!u){status('There\'s no audio for line '+l.n+'.');res(false);return}
      if(el.src!==u)el.src=u;el.currentTime=0;setRate();
      el.onended=()=>{if(token===playing)bar.style.width='100%';res(true)};
      const chk=()=>{if(token!==playing){res(false);return}if(el.duration)bar.style.width=el.currentTime/el.duration*100+'%';if(!el.ended)requestAnimationFrame(chk)};
      el.play().then(()=>requestAnimationFrame(chk)).catch(e=>{if(token===playing)blocked(e);res(false)});
      return;
    }
    el.onended=()=>res(true);
    const start=()=>{if(token!==playing){res(false);return}el.currentTime=Math.max(0,l.s-0.05);setRate();el.play().then(()=>{
      const tick=()=>{if(token!==playing){res(false);return}bar.style.width=Math.min(100,Math.max(0,(el.currentTime-l.s)/(l.e-l.s)*100))+'%';if(el.currentTime>=l.e+0.08||el.ended){el.pause();res(true);return}requestAnimationFrame(tick)};requestAnimationFrame(tick);
    }).catch(e=>{if(token===playing)blocked(e);res(false)})};
    if(el.readyState<1)el.addEventListener('loadedmetadata',start,{once:true});else start();
  });
}
async function playLine(){
  const c=feed[at];if(!c)return;
  if(!audio.el){openPanel('set');status('Add this video\'s audio first.');return}
  const token=++playing;paused(false);
  const reps=+S.rep;let n=0;
  while(token===playing){
    const ok=await playSeg(c.l,token);if(!ok||token!==playing)break;n++;
    if(reps&&n>=reps)break;await wait(700);
  }
  if(token!==playing)return;
  if(S.auto&&S.tab==='ep'&&reps&&n>=reps){await wait(700);if(token===playing)show(at+1,true)}else paused(true);
}
function toggle(){if($('app').classList.contains('paused'))playLine();else stop()}

/* ---- recording ---- */
let rec='',recorder=null,recStream=null,recKey=null,chunks=[];
async function startRec(kind){
  if(rec)return false;
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){status('Recording isn\'t available here. Open this page in Chrome to record.');return false}
  const c=feed[at];rec=kind;let s;
  try{s=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})}
  catch(e){rec='';status(e.name==='NotFoundError'?'No microphone found.':droid?'To record, allow the microphone for Manabou in the phone\'s Settings.':'The microphone isn\'t available. Open this page in Chrome and allow it.');return false}
  if(feed[at]!==c||panel){s.getTracks().forEach(t=>t.stop());rec='';return false}
  recStream=s;recKey=S.set+':'+c.l.n;chunks=[];
  recorder=new MediaRecorder(s);recorder.ondataavailable=e=>e.data.size&&chunks.push(e.data);
  recorder.onstop=()=>{s.getTracks().forEach(t=>t.stop());const blob=new Blob(chunks,{type:recorder.mimeType||'audio/webm'});
    if(takes[recKey])URL.revokeObjectURL(takes[recKey]);takes[recKey]=URL.createObjectURL(blob);
    rec='';recorder=null;drawCards();status('Take saved. Tap Compare to hear the original, then you.')};
  recorder.start();awake(true);drawCards(c.l);return true;
}
function stopRec(){if(recorder&&recorder.state!=='inactive')recorder.stop()}
async function record(){
  if(rec){stop();stopRec();return}stop();
  if(await startRec('rec'))status('Recording. Say the line, then tap Stop.');
}
async function shadow(){
  if(rec){stop();stopRec();return}
  if(!audio.el){playLine();return}
  stop();if(!await startRec('shadow'))return;
  status('Speak along with the audio. Headphones help.');
  const token=++playing,r=recorder;await playSeg(feed[at].l,token);await wait(500);if(r===recorder)stopRec();
}
let takeEl=null;
const playUrl=(u,token)=>new Promise(r=>{const a=takeEl=new Audio(u);a.onended=()=>r();const chk=()=>{if(token!==playing){a.pause();r()}else if(!a.ended)requestAnimationFrame(chk)};a.play().then(chk).catch(()=>r())});
async function playTake(first){
  const c=feed[at],u=c&&takes[S.set+':'+c.l.n];if(!u||rec)return;stop();const token=++playing;paused(false);
  if(first&&audio.el){await playSeg(c.l,token);if(token===playing)await wait(400)}
  if(token===playing)await playUrl(u,token);
  if(token===playing)paused(true);
}
const mine=()=>playTake(false),compare=()=>playTake(true);

/* ---- YouTube links ---- */
function ytId(u){u=(u||'').trim();let m=u.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/live\/|\/embed\/)([\w-]{11})/);return m?m[1]:null}
function drawYt(){
  const box=$('ytLink');box.textContent='';const v=S.yt[S.set],id=ytId(v),l=feed[at]?.l;
  if(v&&!id){box.textContent='That doesn\'t look like a YouTube video link.';return}
  if(!id||!l)return;const a=h('a','','Open line '+l.n+' on YouTube at '+fmt(l.s));a.href='https://www.youtube.com/watch?v='+id+'&t='+Math.floor(l.s)+'s';a.target='_blank';a.rel='noopener';box.append(a);
}
$('ytUrl').oninput=e=>{S.yt[S.set]=e.target.value;const id=ytId(e.target.value);if(id)addVideo(id);persist();packLink(S.set);drawYt()};

/* ---- watch ---- */
/* Laid out like the feed: one video per swipe, played whole, with subtitles. The videos are the library of YouTube videos, newest first,
   and the saved video of the current set. The list, where videos are added, is behind a button.
   The saved video uses the set's script. YouTube uses the video's own subtitles, those made by a person first, and plays without them too.
   S.lib holds {id, title, len, ja, en, at, err}, newest first; ja and en are 'yes', 'auto' or 'no'. It belongs to no set.
   S.filmSpeed is the player's speed. S.noSubs says what is hidden: {ja: all lines, en: the English, furi: the furigana}.
   S.seen is the last video played, where Watch opens. S.watch is where the user stopped, in seconds, by set or by 'yt:' and the YouTube id. */
let film=null;
const listOpen=()=>panel==='watch'&&!$('library').hidden;
const ownFilm=()=>audio.kind==='ep'&&$('app').classList.contains('video');
const long=t=>{t=Math.round(t);return t<3600?fmt(t):Math.floor(t/3600)+':'+String(Math.floor(t%3600/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')};
function library(){
  /* The first time: the links used so far. */
  if(!S.lib){S.lib=[];for(const id of [...Object.values(S.yt).map(ytId),...Object.keys(S.watch).filter(k=>k.startsWith('yt:')).map(k=>k.slice(3))])if(id)addVideo(id)}
  return S.lib;
}
function addVideo(id){const L=library(),old=L.find(v=>v.id===id);if(old)return old;const v={id,at:Date.now()};L.unshift(v);return v}
/* Asks YouTube for the title, length and subtitles of a video. */
async function look(v){
  let x;try{x=await ask('youtube/'+v.id)}catch(e){if(/^YouTube says/.test(e.message)){v.err=e.message;persist()}throw e}
  const has=l=>{const t=x.tracks.filter(t=>t.lang.split('-')[0]===l);return t.some(t=>!t.auto)?'yes':t.length?'auto':'no'};
  Object.assign(v,{title:x.title||v.title,len:x.length||v.len,ja:has('ja'),en:has('en')});delete v.err;persist();return x.tracks;
}
let looking=false;
async function lookAll(){
  if(looking||!srv)return;looking=true;
  for(const v of [...library()])if(!(v.ja&&v.title)&&!v.err){try{await look(v)}catch(e){if(!v.err)break}if(listOpen())drawLib()}
  looking=false;
}
function drawLib(){
  const ul=$('films');ul.textContent='';
  const row=(name,pic,len,ja,en,stop,go,drop,err,id)=>{
    const li=h('li'),b=h('button','go'),t=h('span','t',name),tags=h('span','tags');let p=h('span','no');
    if(pic){p=h('img');p.alt='';p.loading='lazy';p.src=pic}
    const say=(l,x)=>tags.append(h('span',x==='yes'?'yes':'',x==='yes'?l+' ✓':x==='auto'?l+': auto-generated only':'No '+l));
    if(len)tags.append(h('span','',long(len)));if(err)tags.append(h('span','',err));else if(ja){say('Japanese',ja);say('English',en)}else tags.append(h('span','','Not checked yet'));
    if(stop>5)t.append(h('small','','Stopped at '+long(stop)));
    t.append(tags);b.append(p,t);b.onclick=go;li.append(b);if(err)li.className='off';
    if(id&&pass){
      if(dl.videos.some(d=>d.id===id))tags.append(h('span','yes','Downloaded'));
      else if(dl.now?.id!==id){const x=h('button','drop','↓');x.setAttribute('aria-label','Download '+name);x.onclick=()=>download(id);li.append(x)}
    }
    if(drop){const x=h('button','drop','×');x.setAttribute('aria-label','Remove '+name);x.onclick=drop;li.append(x)}ul.append(li);
  };
  if(ownFilm())row(cur().name+' (saved video)',null,$('vid').duration||0,'yes',lines().some(l=>l.en)?'yes':'no',S.watch[S.set]||0,()=>showReel({own:true}));
  for(const v of [...library()].sort((a,b)=>b.at-a.at))row(v.title||'YouTube video '+v.id,'https://i.ytimg.com/vi/'+v.id+'/mqdefault.jpg',v.len,v.ja,v.en,S.watch['yt:'+v.id]||0,()=>showReel(v),()=>{
    const i=S.lib.indexOf(v);S.lib.splice(i,1);persist();drawLib();status('Removed from the library.',()=>{S.lib.splice(i,0,v);persist();if(listOpen())drawLib()});
  },v.err,v.id);
  drawDl();
  $('noFilms').hidden=!!ul.children.length;
}
/* The list, in place of whatever was playing. */
function showLib(){
  closeWatch();reel=[];rat=-1;$('reel').textContent='';$('reel').hidden=true;$('library').hidden=false;$('library').scrollTop=0;
  $('filmMsg').textContent='';$('filmBox').hidden=!sets[S.set];$('backBtn').hidden=!reelVideos().length;fit();drawLib();lookAll();openDl().then(()=>{if(listOpen())$('backBtn').hidden=!reelVideos().length});
}
/* The videos to swipe through. Ones known not to play are only in the list. */
let reel=[],rat=-1;
const keyOf=v=>v.own?'own':v.clip?'clip:'+v.clip:v.id,nameOf=v=>v.own?cur().name:v.title||'YouTube video '+v.id;
function reelVideos(){
  const out=ownFilm()?[{own:true}]:[],lib=library();
  for(const v of lib){const d=dl.videos.find(d=>d.id===v.id);if(d||srv&&!v.err)out.push(v)}
  for(const d of dl.videos)if(!lib.some(v=>v.id===d.id))out.push(d);
  return out;
}
/* Opens on the given video, or on the last one played. */
async function showReel(first){
  closeWatch();const turn=asked;if(!first){await openDl();if(turn!==asked||panel!=='watch')return}
  const V=first?.clip?dl.clips.map(c=>({clip:c.name,title:c.title})):reelVideos(),want=first?keyOf(first):S.seen;
  let i=V.findIndex(v=>keyOf(v)===want);if(i<0&&first){V.unshift(first);i=0}
  if(!V.length){showLib();return}
  reel=V.map(v=>({v}));rat=-1;$('library').hidden=true;const f=$('reel');f.hidden=false;fit();
  const end=h('section','card end'),again=h('button','main','Back to the first one'),list=h('button','chip','See the list');again.onclick=()=>roll(0,true);list.onclick=showLib;
  end.append(h('h2','','That\'s all of them'),h('p','','Add more YouTube links in the list.'),again,list);
  f.replaceChildren(...reel.map(filmCard),end);roll(Math.max(0,i),true);
}
function filmCard(c){
  const e=c.el=h('section','card'),tap=h('button','tap'),cap=h('div','cap wait');e.setAttribute('aria-label',nameOf(c.v));
  if(c.v.id)for(const k of ['back','still']){const m=h('img',k);m.alt='';m.loading='lazy';m.src='https://i.ytimg.com/vi/'+c.v.id+'/mqdefault.jpg';e.append(m)}
  tap.setAttribute('aria-label','Play or pause');tap.onclick=()=>{if(film)flip();else play(c)};
  c.name=h('div','who',nameOf(c.v));c.msg=h('p');c.msg.setAttribute('role','status');cap.append(c.name,c.msg);e.append(h('div','shade'),tap,cap);return e;
}
/* Starts the video that is on screen now. With jump, it goes there first. */
function roll(i,jump){
  const f=$('reel');if(jump)f.scrollTo({top:f.children[i].offsetTop,behavior:'instant'});
  if(i===rat)return;closeWatch();rat=i;if(reel[i])play(reel[i]);
}
function nextFilm(d){const f=$('reel'),e=f.children[Math.max(0,Math.min(reel.length,rat+d))];if(e)f.scrollTo({top:e.offsetTop,behavior:calm.matches?'instant':'smooth'})}
$('reel').addEventListener('scrollend',()=>{
  const f=$('reel'),H=f.clientHeight;if(!H||!reel.length)return;const i=Math.round(f.scrollTop/H);if(Math.abs(f.scrollTop-i*H)<4)roll(Math.min(i,reel.length));
});
new ResizeObserver(()=>{const f=$('reel'),e=f.children[rat];if(e)f.scrollTo({top:e.offsetTop,behavior:'instant'})}).observe($('reel'));
/* The video on screen can't be played. The reason stays on its card, and a tap tries again. */
function fail(m){const c=reel[rat];closeWatch();if(c)c.msg.textContent=m}
/* Downloads, only in the Android app: Downloader.java does the work, and the page asks how far it is.
   YouTube's player can reach AndroidApp too, so each call shows the pass, which only this page can get. */
let pass='',dl={videos:[],clips:[]},dlT=null;
async function openDl(){if(!droid||!srv)return;try{pass=pass||(await ask('pass')).pass;keys=keys||await ask('keys')}catch(e){return}readDl(true)}
function readDl(redraw){
  clearTimeout(dlT);const old=dl;dl={videos:[],clips:[],...JSON.parse(droid.downloads(pass))};
  /* Work on subtitles that waits for a limit doesn't keep the screen on. */
  const making=dl.videos.filter(d=>d.subs&&!d.subs.problem),busy=!!dl.now||!!dl.cutting||making.some(d=>!d.subs.waiting);if(loading!==busy){loading=busy;awake(wake)}
  if(old.cutting&&!dl.cutting)$('clipMsg').textContent=dl.clipProblem||'Saved. It\'s under List, in Clips.';
  document.querySelectorAll('#clipBox .go').forEach(b=>b.disabled=!!dl.cutting);
  if(old.now&&!dl.now&&dl.videos.some(d=>d.id===old.now.id))status('Downloaded.');
  if(listOpen()){if(redraw||old.now?.id!==dl.now?.id||old.cutting!==dl.cutting)drawLib();else drawNow()}
  if(loading||making.length)dlT=setTimeout(readDl,loading?700:5000);
  drawNew();if(film)checkSubs();
}
function download(id){
  const no=droid.download(pass,'https://www.youtube.com/watch?v='+id);if(no)status(no);readDl(true);if(!no)$('dlNow').scrollIntoView({block:'center'});
}
function drawNow(){
  const n=dl.now;$('dlNow').hidden=!n;$('dlMsg').textContent=dl.problem||'';if(n)drawJob(n,$('dlName'),$('dlStage'),$('dlBar'));
}
function drawJob(n,name,stage,b){
  name.textContent=n.title||library().find(v=>v.id===n.id)?.title||'YouTube video '+n.id;
  stage.textContent=n.stage+(n.percent>=0?' '+Math.floor(n.percent)+'%':'');if(n.percent>=0)b.value=n.percent;else b.removeAttribute('value');
}
function drawDl(){
  drawNow();$('dlBox').hidden=!dl.videos.length;
  const row=(title,about,go,drop)=>{
    const li=h('li'),t=h('button','go',title),x=h('button','chip','Delete');t.append(h('small','',about));t.onclick=go;x.setAttribute('aria-label','Delete '+title);
    x.onclick=()=>{if(!x.dataset.sure){x.dataset.sure=1;x.textContent='Tap again';return}drop();readDl(true)};
    li.append(t,x);return li;
  },mb=n=>n<1e6?Math.max(1,Math.round(n/1024))+' KB':Math.round(n/1048576)+' MB';
  $('dlList').replaceChildren(...dl.videos.map(d=>{
    const subs=d.ai?'AI':[d.ja&&'Japanese',d.en&&'English'].filter(Boolean).join(' and ');
    return row(d.title,long(d.length)+' · '+mb(d.size)+' · '+(subs?subs+' subtitles':'no subtitles')+(d.subsFailed&&!subs?' (YouTube refused them)':''),()=>showReel(library().find(v=>v.id===d.id)||d),()=>droid.removeDownload(pass,d.id));
  }));
  $('clipsBox').hidden=!dl.clips.length;
  $('clipList').replaceChildren(...dl.clips.map(c=>row(c.title,tenth(c.start)+' to '+tenth(c.end)+' · '+(c.name.endsWith('m4a')?'Sound':'Video')+' · '+mb(c.size),()=>showReel({clip:c.name,title:c.title}),()=>droid.removeClip(pass,c.name))));
}
$('dlStop').onclick=()=>{droid.cancelDownload(pass);readDl()};

/* The subtitles of a YouTube video: {ja, en}, each a list of {s, e, x}. server.py fetches them, because YouTube doesn't let pages do it. */
const caps={},timedText=(t,more='')=>ask('captions?url='+encodeURIComponent(t.url.replace(/&fmt=\w+/,'')+'&fmt=json3'+more));
async function ask(path,method='GET',body){const r=await fetch('api/'+path,{method,body}),x=await r.json().catch(()=>({}));if(!r.ok)throw new Error(x.error||'The subtitles couldn\'t be loaded.');return x}
/* YouTube's own format (json3) as lines. Auto-generated lines overlap, so there each one ends where the next starts. */
function timedLines(x){
  const all=[],L=x.events||[];
  for(const v of L){
    const x=(v.segs||[]).map(g=>g.utf8||'').join('').replace(/[\u200b-\u200f\ufeff]/g,'').trim(),s=v.tStartMs/1000,last=all.at(-1);if(!x)continue;
    if(last?.s===s){last.x+='\n'+x;last.e=Math.max(last.e,s+v.dDurationMs/1000)}else all.push({s,e:s+(v.dDurationMs||4000)/1000,x});
  }
  all.sort((a,b)=>a.s-b.s);if(L.some(v=>v.aAppend))all.forEach((l,i)=>{if(all[i+1])l.e=Math.min(l.e,all[i+1].s)});return all;
}
async function captions(video){
  const id=video.id;if(caps[id])return caps[id];
  const tracks=await look(video),pick=(l,auto)=>tracks.find(t=>t.auto===auto&&t.lang.split('-')[0]===l),ja=pick('ja',false)||pick('ja',true),en=pick('en',false);
  if(!ja)return caps[id]={ja:[],en:[]};
  const get=async(t,more='')=>timedLines(await timedText(t,more)),c={ja:await get(ja),en:[]};
  /* Without English subtitles, YouTube's translation of the Japanese ones. It often refuses that. */
  try{c.en=await(en?get(en):get(ja,'&tlang=en'))}catch(e){}
  return caps[id]=c;
}
/* What YouTube heard, as [[seconds, text], …]. Only used for when each word is said. */
async function heardAt(id){
  const t=(await look({id})).find(t=>t.auto&&t.lang.split('-')[0]==='ja');if(!t)return[];
  return((await timedText(t)).events||[]).flatMap(v=>(v.segs||[]).map(g=>[(v.tStartMs+(g.tOffsetMs||0))/1000,g.utf8||''])).filter(g=>g[1].trim());
}
/* The saved subtitles of a downloaded video, in the same form as captions(). The ones Subtitler.java made come first, unless S.ytSubs
   has the video; those have the English in each line, and heard, like heardAt(). */
async function savedCaptions(id){
  const d=dl.videos.find(d=>d.id===id),c={ja:[],en:[]},sec=t=>t.split(':').reduce((a,x)=>a*60+ +x,0);
  const file=async n=>{const r=await fetch('videos/'+id+'/'+n);if(!r.ok)throw new Error('The saved subtitles couldn\'t be read. Delete the download and get it again.');return r};
  if(d.ai&&!S.ytSubs?.[id]){const x=await(await file('ai.json')).json();return{ja:x.lines,heard:x.words}}
  if(d.ja)for(const l of ['ja','en'])if(d[l]){
    const r=await file(l+(d.json3?'.json3':'.vtt'));if(d.json3){c[l]=timedLines(await r.json());continue}
    for(const b of (await r.text()).replace(/\r/g,'').split(/\n\n+/)){
      const m=b.match(/^(?:.*\n)?([\d:.]+) --> ([\d:.]+).*\n([^]+)/);if(!m)continue;
      const x=m[3].replace(/<[^>]*>/g,'').replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g,(_,e)=>({amp:'&',lt:'<',gt:'>',nbsp:' '})[e]||'').replace(/[\u200b-\u200f\ufeff]/g,'').trim();
      if(x)c[l].push({s:sec(m[1]),e:sec(m[2]),x});
    }
  }
  return c;
}
let asked=0;
/* Plays the video of a card: one of the library, the saved video, or a clip. A downloaded video plays from the phone, also without internet. */
async function play(c){
  closeWatch();if(!SPEEDS.includes(S.filmSpeed))S.filmSpeed=1;const video=c.v,v=$('film'),{own,id,clip}=video,got=!!id&&dl.videos.some(d=>d.id===id),file=own||got||!!clip,key=own?S.set:clip?null:'yt:'+id,from=key&&S.watch[key]||0,turn=asked;let cap=null;
  c.msg.textContent='';if(!clip){S.seen=keyOf(video);persist()}
  if(clip)cap={ja:[],en:[]};
  else if(!own){
    if(!got&&!srv){fail('YouTube only plays here when the app is opened with start.bat.');return}
    if(!got&&!caps[id])c.msg.textContent='Looking for subtitles…';
    /* Without subtitles it plays too, unless YouTube says that the video itself doesn't. */
    try{cap=await(got?savedCaptions(id):captions(video))}catch(e){if(turn!==asked)return;if(!got&&video.err){fail(why(e));return}cap={ja:[],en:[]};status(why(e))}
    if(turn!==asked)return;if(!got&&cap.ja.length&&!cap.en.length)status('This video has no English subtitles.');video.at=Date.now();
  }
  c.msg.textContent='';c.name.textContent=$('filmName').textContent=nameOf(video);
  const p=$('player');c.el.append(p);c.el.classList.add('live');p.hidden=false;p.className=file?'':'yt';v.hidden=!file;$('stage').style.aspectRatio='';
  const f=film={log:{start:Date.now(),video:own?'own:'+S.set:id||clip.slice(0,11),title:nameOf(video),ms:0,words:0},tick:performance.now(),t:null,id:got?id:null,yt:id,cues:own?lines():cap.ja,said:cap?.heard,en:cap?.en?.length};if(got)f.subs=subsOf();drawLines(cap?.en);cutLines(key,id);
  if(file){
    v.onloadedmetadata=()=>{if(from<v.duration-3)v.currentTime=from;if(v.videoWidth)$('stage').style.aspectRatio=v.videoWidth+'/'+v.videoHeight};
    v.onplay=()=>{awake(true);wakeCtl()};v.onpause=()=>{awake(false);persist();wakeCtl()};
    v.onerror=()=>fail('This video file can\'t be played here. Try an MP4 file.');
    v.src=own?audio.el.src:clip?'clips/'+clip:'videos/'+id+'/video.mp4';v.playbackRate=v.defaultPlaybackRate=S.filmSpeed;v.play().catch(()=>{});
  }else{
    const y=f.frame=h('iframe');y.title='YouTube video';y.allow='autoplay; encrypted-media';y.referrerPolicy='strict-origin-when-cross-origin';
    y.src='https://www.youtube.com/embed/'+id+'?'+new URLSearchParams({enablejsapi:1,origin:location.origin,autoplay:1,playsinline:1,fs:0,rel:0,start:Math.floor(from)});
    $('stage').append(y);f.since=Date.now();
  }
  startCtl();
  f.timer=setInterval(()=>{
    if(file){if(v.readyState)f.t=v.currentTime;f.ended=v.ended}
    else if(!f.heard){tell({event:'listening'});if(Date.now()-f.since>15000){fail('YouTube couldn\'t be reached. Check the internet connection.');return}}
    tickCtl();
    /* Only the time it really plays counts, at any speed. */
    const ms=performance.now(),gone=ms-f.tick;f.tick=ms;if(!halted()&&!f.ended&&(!file||v.readyState>2)){f.log.ms+=Math.min(gone,1000);if(f.log.ms>(f.logged||0)+3e4)logWatch()}
    if(f.t==null)return;if(key)S.watch[key]=f.ended?0:f.t;
    stepLines();
  },100);
}
function closeWatch(){
  asked++;if(!film)return;logWatch();if(full)setFull(false);if(document.fullscreenElement)document.exitFullscreen();const v=$('film'),p=$('player');clearInterval(film.timer);clearTimeout(idleT);film.frame?.remove();film=null;$('lines').textContent='';
  v.onloadedmetadata=v.onplay=v.onpause=v.onerror=null;v.removeAttribute('src');v.load();
  /* Out of the card, which may be removed. */
  p.closest('.card')?.classList.remove('live');p.hidden=true;$('p-watch').append(p);awake(false);persist();
}
/* Saves the session in the log behind the stats, again and again while it plays, because Android may end the app at any time.
   Videos that only flash by while swiping don't count. Words come from Plus, while the video is open. */
let logging=null;
function logWatch(){
  const f=film,l=f?.log;if(!droid||!srv||!l||l.ms<1e4&&!l.words)return;f.logged=l.ms;
  logging=fetch('api/stats/watch',{method:'PUT',body:JSON.stringify({...l,ms:Math.round(l.ms)}),keepalive:true}).catch(()=>{});
}

/* ---- the lines in Watch ---- */
/* Like lyrics: the line being said is in a card, and the list follows it. f.rows are the <li>, f.now the line and f.say the word being said.
   f.words is {src, cuts, timed, by}, kept for each video in IndexedDB: the words of each line from words.js, whether YouTube was asked
   when they are said, and the deck (deckIs) that decided which are new (w.n). */
const SPEEDS=[.5,.75,1],textOf=l=>l.x??l.ja;
let movedAt=0,press=null;
function drawLines(en){
  const f=film;f.now=f.say=-1;
  f.rows=f.cues.map(l=>{
    const li=h('li'),ja=h('p','ja',textOf(l));ja.lang='ja';li.append(ja);
    /* English has times of its own, so it goes to the line it is shown with for the most part. Some channels repeat the Japanese in it. */
    const x=en?en.filter(o=>Math.min(o.e,l.e)-Math.max(o.s,l.s)>.5*Math.min(o.e-o.s,l.e-l.s)).flatMap(o=>o.x.split('\n')).filter(y=>!textOf(l).includes(y.trim())).join(' '):l.en;if(x)li.append(h('p','en',x));return li;
  });
  $('lines').replaceChildren(...f.rows);$('lines').scrollTop=0;f.jumpy=true;movedAt=0;
}
async function cutLines(key,id){
  const f=film,cues=f.cues,gone=()=>film!==f||f.cues!==cues,L=cues.map(l=>({s:l.s,e:l.e,x:textOf(l)})),src=JSON.stringify(L);if(!L.length)return;f.key='words:'+key;
  let c=await idbGet(f.key);if(gone())return;if(c?.src!==src)c=null;
  if(c){f.words=c;markNew();drawWordsOf()}if(c?.timed)return;
  const heard=f.said||(!id?[]:srv?await Promise.race([heardAt(id).catch(()=>null),wait(5000)]):null);if(gone()||(c&&!heard))return;
  let cuts;
  try{
    const w=new Worker('words.js');
    try{cuts=await new Promise((res,rej)=>{w.onmessage=e=>res(e.data);w.onerror=rej;w.postMessage({lines:L,heard:heard||[]})})}finally{w.terminate()}
  }catch(e){}
  if(gone())return;
  if(cuts){f.words={src,cuts,timed:!!heard};idbPut(f.key,f.words)}
  /* Opened as a file, there is no worker: the browser's own splitter, without furigana. */
  else f.words={cuts:L.map(l=>{const at=[...new Set([0,...starts(l.x)])];return at.map((a,i)=>{const x=l.x.slice(a,at[i+1]);return{x,b:x,c:KANJI.test(x)?1:0,f:[[x,'']],t:l.s+(l.e-l.s)*a/l.x.length}})})};
  markNew();drawWordsOf();
}
/* New is a word that isn't in VOCABS, or whose card isn't mature. The longest run of words with a card of its own wins: 気になる before 気. */
function markNew(){
  const c=film?.words;if(!c||!known||c.by===deckIs)return;c.by=deckIs;
  const has=x=>deck.get(x)??(x.length>2&&KANA.test(x)?known.get(x)?.m:undefined);
  for(const W of c.cuts)for(let i=0;i<W.length;){
    let j=Math.min(W.length,i+6),m;
    for(;j>i;j--){const t=W.slice(i,j-1).map(w=>w.x).join(''),z=W[j-1];m=has(t+z.b)??has(t+z.x);if(m!==undefined)break}
    for(j=Math.max(j,i+1);i<j;i++){const w=W[i],plain=KANA.test(w.b)&&(w.b.length===1||PLAIN.test(w.b));w.n=!m&&w.c&&!plain?1:0}
  }
  if(c.src)idbPut(film.key,c);drawWordsOf();
}
function drawWordsOf(){
  const f=film;f.say=-1;f.jumpy=true;
  f.rows.forEach((li,i)=>li.firstChild.replaceChildren(...f.words.cuts[i].map((w,k)=>{const s=h('span',w.n?'new':'');s.dataset.k=k;s.append(...w.f.flatMap(([x,r])=>ruby(x,r)));return s})));
}
function ruby(x,r){
  return r?[...furigana(x,r).matchAll(/ ?([^ \[\]]+)\[([^\]]*)\]|[^ \[\]]+/g)].map(m=>{if(!m[1])return m[0];const e=h('ruby','',m[1]);e.append(h('rt','',m[2]));return e}):[x];
}
/* Runs ten times a second. After scrolling by hand, the list waits four seconds before it follows again. */
function stepLines(){
  const f=film,t=saidAt(),i=f.loop?f.cues.indexOf(f.loop):f.cues.findLastIndex(l=>l.s<=t+.05),l=f.cues[i],W=f.words?.cuts[i],box=$('lines');
  if(i!==f.now){
    const old=f.rows[f.now];if(old){old.classList.remove('now');old.removeAttribute('aria-current');old.querySelector('.say')?.classList.remove('say')}
    f.now=i;f.say=-1;f.rows[i]?.classList.add('now');f.rows[i]?.setAttribute('aria-current','true');f.off=true;
  }
  if(!l)return;f.rows[i].classList.toggle('over',t>l.e+.3);
  let k=W&&t<l.e+.1?W.findLastIndex(w=>w.t<=t):-1;if(k>=0&&!/[\p{L}\p{N}]/u.test(W[k].x))k=-1;
  if(k!==f.say){const S=f.rows[i].firstChild.children;S[f.say]?.classList.remove('say');S[k]?.classList.add('say');f.say=k}
  if((f.off||f.jumpy)&&Date.now()-movedAt>4000&&!box.hidden){
    const top=Math.max(i?f.rows[i-1].offsetTop-14:0,f.rows[i].offsetTop-box.clientHeight*.4);
    box.scrollTo({top,behavior:f.jumpy||calm.matches?'instant':'smooth'});f.off=f.jumpy=false;
  }
}
function goLine(t){movedAt=0;film.off=true;seek(t)}
for(const k of ['touchmove','wheel'])$('lines').addEventListener(k,()=>{movedAt=Date.now();if(film)film.off=true},{passive:true});
const rowOf=e=>film?film.rows.indexOf(e.target.closest('li')):-1;
$('lines').addEventListener('pointerdown',e=>{press={i:rowOf(e),done:false}},true);
/* Android reports a long press twice, as time that passed and as a right click, and a mouse clicks after it. Only the first one counts. */
held($('lines'),()=>{
  const f=film,l=f?.cues[press?.i];if(!l||press.done)return;press.done=true;
  if(f.loop===l){f.loop=null;status('This line doesn\'t repeat any more.')}
  else{f.loop=l;goLine(l.s);if(halted())flip();status('Repeating this line. Hold it again to stop.')}
  drawLoop();
});
/* On the line being said, a tap on a word looks it up. Everywhere else a tap goes to the line. */
$('lines').onclick=e=>{
  const i=rowOf(e),f=film,s=e.target.closest('[data-k]');if(i<0||press?.done)return;
  if(s&&i===f.now&&$('app').classList.contains('dict')){
    const W=f.words.cuts[i],k=+s.dataset.k;if(JA.test(W[k].x)){lookUp(s,null,textOf(f.cues[i]),W.slice(0,k).reduce((n,w)=>n+w.x.length,0));return}
  }
  goLine(f.cues[i].s);
};

/* ---- the player's controls ---- */
/* For video files and for YouTube, whose player also keeps its own. f.cues are the lines, f.loop the line that repeats, f.until where Listen stops. */
const tenth=t=>{t=Math.round(t*10)/10;return fmt(t)+'.'+Math.round(t*10)%10};
let full=false,idleT=null,cut={s:0,e:0};
const low=matchMedia('(max-height:500px)'),place=()=>film.frame?film.t||0:$('film').currentTime,halted=()=>film.frame?film.state!==1:$('film').paused;
/* YouTube tells its time only a few times a second, which is too seldom for words. */
const saidAt=()=>place()+(film.frame&&film.state===1&&film.at?Math.min(.5,(Date.now()-film.at)/1000*S.filmSpeed):0);
/* Full screen and low screens get a large picture instead of the layout of the feed. */
function fit(){
  const big=full||!!document.fullscreenElement,on=panel==='watch'&&!listOpen()&&(big||low.matches),c=$('p-watch').classList;
  $('app').classList.toggle('wide',on);c.toggle('flat',on);c.toggle('low',on&&low.matches);c.toggle('big',on&&big);$('fullBtn').lastElementChild.textContent=big?'Exit':'Full';if(film)film.jumpy=true;
}
low.addEventListener('change',fit);
function setFull(on){full=on;$('app').classList.toggle('full',on);droid.fullscreen(on);fit()}
function wakeCtl(){clearTimeout(idleT);$('player').classList.remove('idle');idleT=setTimeout(()=>{if(film&&!halted())$('player').classList.add('idle')},3000)}
function startCtl(){
  drawSpeed();$('cClip').hidden=!film.id;clipping(false);$('cSeek').value=0;$('cSeek').style.setProperty('--p','0%');
  $('moreBtn').hidden=!film.id;moreOpen(false);drawCues();wakeCtl();
}
function drawCues(){$('cPrev').disabled=$('cNext').disabled=$('cSubs').disabled=!film.cues.length;drawSubs();drawLoop();drawMaking()}
const HIDE={cSubs:'ja',cEn:'en',cFuri:'furi'};
function drawSubs(){for(const b in HIDE){const off=!!S.noSubs?.[HIDE[b]];$(b).setAttribute('aria-pressed',!off);$('lines').classList.toggle('no-'+HIDE[b],off)}$('lines').hidden=!!S.noSubs?.ja;film.jumpy=true}
const drawLoop=()=>film.rows.forEach((li,i)=>li.classList.toggle('loop',film.cues[i]===film.loop));
function drawSpeed(){$('cSpeed').textContent=S.filmSpeed+'x';$('cSpeed').setAttribute('aria-label','Speed '+S.filmSpeed+'x')}
function tickCtl(){
  const v=$('film'),f=film,t=place(),d=(f.frame?f.len:v.duration)||0,s=$('cSeek');
  if(f.until!=null&&t>=f.until){f.until=null;pauseWatch()}
  if(f.loop&&(!halted()||f.ended)&&(t>=f.loop.e+.1||f.ended))jump(f.loop.s);
  if(+s.max!==d&&d)s.max=d;if(!f.drag)s.value=t;s.style.setProperty('--p',(d?s.value/d*100:0)+'%');
  for(const [i,x] of [['cNow',long(f.drag?+s.value:Math.floor(t))],['cLen',long(d)]])if($(i).textContent!==x)$(i).textContent=x;
  $('player').classList.toggle('stopped',!f.frame&&v.paused);
  const go=halted()?'play':'pause';if(f.shows!==go){f.shows=go;$('cPlay').firstElementChild.firstElementChild.setAttribute('href','#i-'+go);$('cPlay').setAttribute('aria-label',go==='play'?'Play':'Pause')}
}
/* YouTube still reports the old place for a moment after a jump. */
function jump(t){if(film.frame){film.t=t;film.ended=false;film.moved=film.at=Date.now();tell({event:'command',func:'seekTo',args:[t,true]})}else $('film').currentTime=t}
/* Moving by hand ends Listen. A repeating line follows to the new place. */
function seek(t){const f=film,d=f.frame?f.len:$('film').duration;f.until=null;t=Math.max(0,Math.min(t,d||t));jump(t);if(f.loop){f.loop=lineAt(t)||f.loop;drawLoop()}wakeCtl()}
const lineAt=t=>film.cues.findLast(l=>l.s<=t+.05)||film.cues[0];
function flip(){film.until=null;if(!halted())pauseWatch();else if(film.frame)tell({event:'command',func:'playVideo',args:[]});else $('film').play().catch(()=>{})}
function hop(d){
  const t=place(),L=film.cues,i=L.findLastIndex(l=>l.s<=t+.05),to=d>0?L[i+1]:i<0?L[0]:L[t-L[i].s>1.5?i:Math.max(0,i-1)];if(to)goLine(to.s);
}
$('cPrev').onclick=()=>hop(-1);$('cNext').onclick=()=>hop(1);
$('cPlay').onclick=()=>{flip();wakeCtl()};$('cShadow').onclick=()=>status('Shadowing a line is coming soon.');
$('cSeek').oninput=()=>{if(film){film.drag=true;wakeCtl()}};$('cSeek').onchange=e=>{if(film){film.drag=false;seek(+e.target.value)}};
$('cSpeed').onclick=()=>{
  S.filmSpeed=SPEEDS[(SPEEDS.indexOf(S.filmSpeed)+1)%SPEEDS.length];persist();drawSpeed();const v=$('film');if(film.frame)tell({event:'command',func:'setPlaybackRate',args:[S.filmSpeed]});else v.playbackRate=v.defaultPlaybackRate=S.filmSpeed;wakeCtl();
};
for(const b in HIDE)$(b).onclick=()=>{S.noSubs={...S.noSubs,[HIDE[b]]:!S.noSubs?.[HIDE[b]]};persist();drawSubs();drawMaking();wakeCtl()};
/* Where the buttons lie on the picture, the first tap only shows them. */
$('film').onclick=()=>{if(!film)return;if($('player').classList.contains('idle')&&low.matches)wakeCtl();else flip()};

/* ---- subtitles made with Groq and DeepL ---- */
/* Only in the Android app, for downloaded videos: Subtitler.java does the work, and d.subs says how far it is ({stage, percent, problem, waiting, what}).
   keys says which API keys are saved, {groq, deepl}; the page never gets the keys. S.ytSubs holds the videos that show YouTube's subtitles
   although there are generated ones. f.subs is what the lines on screen were made from. */
let keys=null;
const downOf=()=>dl.videos.find(d=>d.id===film?.id),subsOf=()=>{const d=downOf();return d?[S.ytSubs?.[d.id]?0:d.ai,d.ja,d.en].join():''};
/* New subtitles appear without stopping the video. */
async function checkSubs(){
  const f=film,now=subsOf();if(now===f.subs||!now){drawMaking();return}
  f.subs=now;let cap;try{cap=await savedCaptions(f.id)}catch(e){status(why(e));return}
  if(film!==f||f.subs!==now)return;
  f.cues=cap.ja;f.said=cap.heard;f.en=cap.en?.length;f.words=f.loop=null;drawLines(cap.en);drawCues();cutLines('yt:'+f.id,f.id);
}
/* Under the title: the work that is going on, or what is missing, with a button for it. */
function drawMaking(){
  const f=film,d=downOf(),n=d?.subs,put=(e,x)=>{if(e.textContent!==x)e.textContent=x};let t='',b='',go=null;
  const noEn=f.cues.length&&(f.said?f.cues.some(l=>l.en==null):d?.json3&&!f.en);
  if(!f.yt){}
  else if(n&&!n.problem)t=n.stage+(n.percent>=0?' '+Math.floor(n.percent)+'%':'');
  else if(n){t=n.problem;[b,go]=/Settings/.test(t)?['Open Settings',toKeys]:['Try again',()=>makeSubs(n.what)]}
  else if(!f.cues.length){
    t='No subtitles yet.';
    if(d){b='Generate';go=()=>makeSubs('ja');if(!keys?.groq)t+=' Add a Groq API key in Settings to generate them.'}
    else if(droid){t=dl.now?.id===f.yt?'Downloading the video…'+(dl.now.percent>=0?' '+Math.floor(dl.now.percent)+'%':''):t+' Download the video to generate them.';if(!dl.now){b='Download';go=()=>download(f.yt)}}
  }else if(noEn&&!S.noSubs?.en){t='No English yet.'+(keys?.deepl?'':' Add a DeepL API key in Settings to translate.');b='Translate';go=()=>makeSubs('en')}
  $('making').hidden=!t;put($('makeMsg'),t);put($('makeBtn'),b);$('makeBtn').hidden=!b;$('makeBtn').onclick=go;
  const p=$('makeBar');p.hidden=!n||!!n.problem||n.waiting;if(n?.percent>=0)p.value=n.percent;else p.removeAttribute('value');
  $('aiTag').hidden=!(f.said||d?.enAi);put($('aiTag'),f.said?'AI':'AI English');
  $('again').disabled=!!n&&!n.problem&&!n.waiting;$('whose').hidden=!(d?.ai&&d.ja);put($('whose'),S.ytSubs?.[f.id]?'Show the AI subtitles':'Show YouTube\'s subtitles');
}
async function makeSubs(what){
  const id=film.id;moreOpen(false);if(!keys?.[what==='en'?'deepl':'groq']){toKeys();return}
  try{await ask('subs/'+id,'PUT',what);if(what==='ja'&&S.ytSubs?.[id]){delete S.ytSubs[id];persist()}}catch(e){status(why(e))}
  readDl();
}
function toKeys(){openPanel('set');$('keysBox').scrollIntoView()}
function moreOpen(on){$('moreBox').hidden=!on;$('moreBtn').setAttribute('aria-expanded',on)}
$('moreBtn').onclick=()=>moreOpen($('moreBox').hidden);$('again').onclick=()=>makeSubs('ja');
$('whose').onclick=()=>{const id=film.id;S.ytSubs={...S.ytSubs,[id]:!S.ytSubs?.[id]};persist();moreOpen(false);checkSubs()};
/* The keys in Settings. Each field only takes a new key; what is saved never comes back. */
$('keysBox').hidden=!droid;
async function drawKeys(){
  if(!droid||!srv)return;try{keys=await ask('keys')}catch(e){$('keysMsg').textContent=why(e);return}
  for(const k of ['groq','deepl']){const f=$(k+'Form');f.elements.key.value='';f.elements.key.placeholder=keys[k]?'Saved. Paste another one to replace it.':'Not set';f.querySelector('[type=button]').hidden=!keys[k]}
}
for(const k of ['groq','deepl']){
  const f=$(k+'Form'),name=k==='groq'?'Groq':'DeepL',save=async(x,said)=>{try{await ask('keys','PUT',JSON.stringify({[k]:x}));await drawKeys();$('keysMsg').textContent=said}catch(e){$('keysMsg').textContent=why(e)}};
  f.onsubmit=e=>{e.preventDefault();const x=f.elements.key.value.trim();if(x)save(x,'The '+name+' key is saved.');else $('keysMsg').textContent='Paste the key first.'};
  f.querySelector('[type=button]').onclick=()=>save('','The '+name+' key is removed.');
}

/* Cutting a clip out of a downloaded video. Downloader.java adds 0.25 s on both sides, so Listen does too. */
const drawCut=()=>document.querySelectorAll('.cut').forEach(r=>r.querySelector('b').textContent=tenth(cut[r.dataset.k]));
function cutLine(){const l=film.cues.length?lineAt($('film').currentTime):null,t=$('film').currentTime;cut=l?{s:l.s,e:l.e}:{s:t,e:t+3};$('clipMsg').textContent='';drawCut()}
function clipping(on){$('clipBox').hidden=!on;$('player').classList.toggle('clipping',on);if(on)cutLine()}
$('cClip').onclick=()=>clipping(true);$('clipShut').onclick=()=>clipping(false);
$('clipLine').onclick=cutLine;
document.querySelectorAll('.cut').forEach(r=>{
  const k=r.dataset.k,set=t=>{cut[k]=Math.max(0,Math.min(t,$('film').duration||t));$('clipMsg').textContent='';drawCut()};
  r.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>set(cut[k]+ +b.dataset.d));r.querySelector('[data-now]').onclick=()=>set($('film').currentTime);
});
$('clipTry').onclick=()=>{
  if(cut.e<=cut.s){$('clipMsg').textContent='The end must be after the start.';return}
  film.loop=null;drawLoop();seek(cut.s-.25);film.until=cut.e+.25;$('film').play().catch(()=>{});
};
document.querySelectorAll('#clipBox .go').forEach(b=>b.onclick=()=>{
  const no=droid.clip(pass,film.id,cut.s,cut.e,!!b.dataset.sound);$('clipMsg').textContent=no||'Cutting…';if(!no)readDl();
});

function pauseWatch(){if(!film)return;if(film.frame)tell({event:'command',func:'pauseVideo',args:[]});else $('film').pause()}
/* YouTube's player reports its time and problems in messages, so its script isn't needed. */
const tell=m=>film.frame.contentWindow?.postMessage(JSON.stringify({id:1,channel:'widget',...m}),'https://www.youtube.com');
addEventListener('message',e=>{
  const f=film;if(!f?.frame||e.source!==f.frame.contentWindow||e.origin!=='https://www.youtube.com')return;
  let m;try{m=JSON.parse(e.data)}catch(x){return}
  if(!f.heard){f.heard=true;tell({event:'command',func:'addEventListener',args:['onError']})}
  const code=m.event==='onError'?m.info?.errorCode??m.info:m.info?.videoData?.errorCode;
  if(code){fail(+code===101||+code===150||+code===153?'The owner of this video only allows it on YouTube.':'YouTube can\'t play this video here.');return}
  const s=m.info?.playerState;if(s!=null&&s!==f.state){f.state=s;f.ended=s===0;awake(s===1);if(s===1&&!f.began){f.began=true;if(S.filmSpeed!==1)tell({event:'command',func:'setPlaybackRate',args:[S.filmSpeed]})}if(s===2)persist()}
  if(m.info?.duration)f.len=m.info.duration;
  if(f.began&&m.info?.currentTime!=null&&!(Date.now()-f.moved<500)){f.t=m.info.currentTime;f.at=Date.now()}
});
$('backBtn').onclick=()=>showReel();$('listBtn').onclick=showLib;
$('filmUrl').oninput=async e=>{
  const id=ytId(e.target.value),msg=$('filmMsg');if(!id){msg.textContent=e.target.value.trim()?'That doesn\'t look like a YouTube video link.':'';return}
  e.target.value='';if(library().some(v=>v.id===id)){msg.textContent='That video is already in your library.';return}
  const v=addVideo(id);persist();drawLib();if(!srv){msg.textContent='Added. Open the app with start.bat to check and play it.';return}
  msg.textContent='Added. Checking its subtitles…';
  try{await look(v);msg.textContent='Added. Tap it to play.'}catch(x){msg.textContent='Added, but it couldn\'t be checked. '+why(x)}
  if(listOpen()){drawLib();$('backBtn').hidden=!reelVideos().length}
};
$('filmFile').onchange=e=>{
  const f=e.target.files[0];if(!f)return;e.target.value='';
  if(!/^video/.test(f.type)){$('filmMsg').textContent='That file isn\'t a video this browser knows. Try an MP4 file.';return}
  setEp(f);thenPack(S.set,keepEp(S.set,f));showReel({own:true});
};
/* The whole screen shows the subtitles too, unlike the video's own full-screen button. */
$('fullBtn').hidden=droid?!droid.fullscreen:!document.fullscreenEnabled;
$('fullBtn').onclick=()=>droid?setFull(!full):document.fullscreenElement?document.exitFullscreen():$('p-watch').requestFullscreen().catch(()=>status('The browser didn\'t allow full screen.'));
document.addEventListener('fullscreenchange',fit);
addEventListener('pagehide',()=>{if(film)persist()});

/* ---- the Plus button ---- */
/* One sheet with four views: the menu, a new video, the downloaded videos and adding a word. view is the one on screen, or ''.
   opening is the video that opens in Watch once it is downloaded, as long as the sheet still shows it. */
const VIEWS={menu:'Add',new:'New video',mine:'My videos',word:'Add a word'};
let view='',opening='',added=false,finding=0;
$('plusBtn').onclick=()=>{
  stopRec();stop();hush();pauseWatch();showView('menu');
  try{history.pushState({p:panel,d:1},'')}catch(e){}
  $('plus').showModal();
};
$('plusShut').onclick=()=>$('plus').close();$('plusBack').onclick=()=>showView('menu');
$('plus').onclick=e=>{if(e.target===$('plus'))$('plus').close()};
$('plus').onclose=()=>{
  finding++;view=opening='';if(history.state?.d){shutAt=Date.now();history.back()}
  /* A saved word may be the first card that is due. */
  if(added&&panel===HOME&&!face)openCards();added=false;
};
document.querySelectorAll('[data-to]').forEach(b=>b.onclick=()=>showView(b.dataset.to));
async function showView(v){
  view=v;opening='';$('plusFor').textContent=VIEWS[v];$('plusBack').hidden=v==='menu';$('newMsg').textContent=$('wordMsg').textContent='';
  document.querySelectorAll('[data-view]').forEach(e=>e.hidden=e.dataset.view!==v);$('plusBody').scrollTop=0;
  if(v==='word')$('wordIn').focus();if(v!=='new'&&v!=='mine')return;
  if(v==='new'){$('newUrl').value='';$('newGo').textContent=droid?'Download':'Watch'}
  await openDl();if(view!==v)return;if(v==='mine'){drawMine();return}
  drawNew();if(dl.now)return;const t=await copied();if(view==='new'&&!$('newUrl').value&&/youtu\.?be/.test(t)&&ytId(t))$('newUrl').value=t.trim();
}
/* On the phone, WebView can't read the clipboard, so the app does. It only passes on YouTube links. */
async function copied(){try{return(droid?droid.copiedLink(pass):await navigator.clipboard.readText())||''}catch(e){return''}}
function openVideo(v){
  const first=v.id&&library().find(x=>x.id===v.id)||v;$('plus').close();if(panel==='watch')showReel(first);else openPanel('watch',false,first);
}
$('newForm').onsubmit=async e=>{
  e.preventDefault();const id=ytId($('newUrl').value),msg=$('newMsg'),b=$('newGo');if(b.disabled)return;
  if(!id){msg.textContent='That doesn\'t look like a YouTube video link.';return}
  const have=dl.videos.find(d=>d.id===id);if(have){openVideo(have);return}
  /* If YouTube doesn't answer here, yt-dlp still tries. */
  const old=library().find(v=>v.id===id),v=old||{id,at:Date.now()};let no='';b.disabled=true;msg.textContent='Asking YouTube…';
  try{await look(v)}catch(x){if(!droid)no=why(x)}
  b.disabled=false;msg.textContent=no;if(no)return;if(!library().some(x=>x.id===id))library().unshift(v);persist();
  if(!droid){if(view==='new')openVideo(v);return}
  msg.textContent=droid.download(pass,'https://www.youtube.com/watch?v='+id);readDl(true);
};
$('newStop').onclick=()=>{droid.cancelDownload(pass);readDl()};
/* Runs each time the page has asked how far the download is. */
function drawNew(){
  if(view!=='new')return;const n=dl.now;$('newForm').hidden=!!n;$('newNow').hidden=!n;
  if(n){opening=n.id;drawJob(n,$('newTitle'),$('newStage'),$('newBar'));return}
  if(!opening||document.hidden)return;
  const d=dl.videos.find(d=>d.id===opening);opening='';if(d)openVideo(d);else $('newMsg').textContent=dl.problem||'';
}
/* The downloaded videos. Without the Android app, the ones Watch can play. */
function drawMine(){
  const L=droid?dl.videos:reelVideos();
  $('mineMsg').textContent=!L.length?(droid?'No downloaded videos yet. Get one with New video.':'No videos yet. Add one with New video.'):droid?'Tap to go on watching. Hold a video to delete it.':'Tap to go on watching.';
  const pics=new Map([...$('mine').querySelectorAll('img')].map(p=>[p.dataset.id,p])); /* kept, so that they don't load again */
  $('mine').replaceChildren(...L.map(v=>{
    const li=h('li'),b=h('button','go'),t=h('span','t',nameOf(v)),len=v.length||v.len,at=S.watch[v.own?S.set:'yt:'+v.id]||0;
    const none=()=>{const e=h('span','no');e.append(icon('play'));return e};let p=none();
    if(v.id&&pics.has(v.id))p=pics.get(v.id);
    else if(v.id){p=h('img');p.dataset.id=v.id;p.alt='';p.loading='lazy';p.decoding='async';p.draggable=false;p.onerror=()=>p.replaceWith(none());p.src='https://i.ytimg.com/vi/'+v.id+'/mqdefault.jpg'}
    t.append(h('small','',[len&&long(len),at>5?'Stopped at '+long(at):'Not started',droid&&(v.ai?'AI subtitles':!v.ja&&'No subtitles yet')].filter(Boolean).join(' · ')));
    b.append(p,t);b.onclick=()=>openVideo(v);li.append(b);
    if(droid)held(b,()=>{
      const yes=h('button','chip','Delete'),no=h('button','chip','Keep');no.onclick=drawMine;
      yes.onclick=()=>{if(film?.id===v.id)closeWatch();droid.removeDownload(pass,v.id);readDl(true);drawMine()};
      li.replaceChildren(h('span','t','Delete “'+nameOf(v)+'” from this phone?'),yes,no);
    });
    return li;
  }));
}
/* A long press, or a right click. */
function held(b,go){
  let t=null,x=0,y=0;const no=()=>{clearTimeout(t);t=null};
  b.onpointerdown=e=>{no();if(e.button)return;x=e.clientX;y=e.clientY;t=setTimeout(go,500)};
  b.onpointermove=e=>{if(Math.hypot(e.clientX-x,e.clientY-y)>10)no()};b.onpointerup=b.onpointercancel=b.onpointerleave=no;
  b.oncontextmenu=e=>{e.preventDefault();no();if(b.isConnected)go()};
}
$('allBtn').onclick=()=>{$('plus').close();if(panel!=='watch')openPanel('watch');showLib()};

/* Adding a word: the same search as a tap on a word in Watch. */
$('wordForm').onsubmit=e=>{e.preventDefault();$('wordIn').blur();$('wordSaid').blur();findTyped()};
async function findTyped(){
  const t=$('wordIn').value.trim(),box=$('wordHits'),my=++finding;$('wordMsg').textContent='';if(!t)return;
  if(!wordDicts().length){const b=h('button','chip','Open Settings');b.onclick=()=>{$('plus').close();openPanel('set');$('dicts').scrollIntoView()};box.replaceChildren(h('p','','Add a dictionary in Settings first.'),b);return}
  let L;try{L=await findWords(t,0,true);if(!L.length)L=await findWords(t)}catch(e){if(my===finding)$('wordMsg').textContent='The dictionary couldn\'t be read.';return}
  if(my!==finding)return;
  box.replaceChildren(...L.length?L.map(o=>savable(o,'Save to VOCABS',b=>saveWord(o,t,b,$('wordSaid').value.trim(),$('wordMsg')))):[h('p','soft','No entry was found.')]);
}
const savable=(o,label,go)=>{const s=drawWord(o),b=h('button','chip save',label);b.onclick=()=>go(b);s.querySelector('.headword').after(b);return s};
async function saveWord(o,typed,b,said,msg){
  const label=b.textContent;msg.textContent='';if(!droid||!srv){msg.textContent='Words are saved in AnkiDroid, so this works only in the Android app.';return}
  b.disabled=true;b.textContent='Saving…';
  try{
    const d=S.decks?.vocabs||deckFor('vocabs',(await ask('anki/decks')).decks);if(!d)throw new Error('Choose the VOCABS deck in Settings first.');
    const x=await ask('anki/add','PUT',JSON.stringify({deck:d.id,fields:lapis(o,typed,said)}));
    b.textContent=(x.had?'Already in ':'Saved to ')+d.name;if(x.had)return;
    /* The next start of the word list finds the new word. */
    added=true;wordsAt=0;$('wordSaid').value='';S.unsynced=(S.unsynced||0)+1;persist();drawSync();if(film){film.log.words++;logWatch()}
  }catch(e){b.disabled=false;b.textContent=label;msg.textContent=why(e);$('plusBody').scrollTop=0}
}
/* The fields of a Lapis note, filled the way Lapis asks Yomitan to: the first dictionary, then all of them. */
function lapis(o,typed,said){
  const f={Expression:o.word,ExpressionReading:o.reading,ExpressionFurigana:furigana(o.word,o.reading),MainDefinition:defHtml(o.defs.filter(d=>d.d===o.defs[0].d)),Glossary:defHtml(o.defs)};
  if(said){const p=h('p'),w=[typed,o.word].find(w=>said.includes(w)),i=w?said.indexOf(w):0;if(w)p.append(said.slice(0,i),h('b','',w),said.slice(i+w.length));else p.textContent=said;f.Sentence=p.innerHTML}
  return f;
}
/* Anki's furigana, " 取[と]り 扱[あつか]い", without the first space. */
function furigana(word,reading){
  if(hira(word)===hira(reading))return word;
  const parts=word.match(/[ぁ-ゖァ-ヺー]+|[^ぁ-ゖァ-ヺー]+/g),kana=x=>/^[ぁ-ゖァ-ヺー]/.test(x);
  const m=hira(reading).match(new RegExp('^'+parts.map(x=>kana(x)?'('+hira(x)+')':'(.+?)').join('')+'$'));if(!m)return word+'['+reading+']';
  let at=0;return parts.map((x,i)=>{const r=reading.slice(at,at+=m[i+1].length);return kana(x)?x:(i?' ':'')+x+'['+r+']'}).join('');
}
/* Like Yomitan's own export, so that Lapis and the card's CSS know it. Tags get a little style, as cards lack this app's. */
function defHtml(defs){
  const box=h('div','yomitan-glossary'),ol=h('ol');box.style.textAlign='left';box.append(ol);
  for(const d of defs){
    const li=h('li'),title=dicts.find(x=>x.id===d.d)?.title||'';li.dataset.dictionary=title;li.append(h('i','','('+[d.tags,title].filter(Boolean).join(', ')+')'),' ');drawGloss(d,li);ol.append(li);
  }
  box.querySelectorAll('[data-content=attribution-footnote]').forEach(e=>e.remove());
  box.querySelectorAll('a:not([target])').forEach(a=>a.replaceWith(...a.childNodes));
  box.querySelectorAll('[data-class=tag]').forEach(e=>{e.style.marginRight='.4em';e.style.fontSize='.8em';e.style.opacity='.75'});
  box.querySelectorAll('[data-class],[data-content]').forEach(e=>{for(const k of ['class','content'])if(e.dataset[k]){e.setAttribute('data-sc-'+k,e.dataset[k]);delete e.dataset[k]}});
  return box.outerHTML;
}

/* ---- import ---- */
function tsec(x){const p=x.split('.').map(Number);if(p.length!==4||p.some(isNaN))return null;return p[0]*3600+p[1]*60+p[2]+p[3]/1000}
function clean(t){return new DOMParser().parseFromString('<p>'+t.replace(/<br\s*\/?>/gi,' ')+'</p>','text/html').body.textContent.trim()}
function parseTsv(txt){
  const rows=txt.split(/\r?\n/).filter(r=>!/^#[a-z ]+:/i.test(r)).map(r=>r.split('\t').map(c=>/^".*"$/s.test(c.trim())?c.trim().slice(1,-1).replace(/""/g,'"'):c)).filter(r=>r.some(c=>c.trim()));
  if(!rows.length)return[];
  let head=null;const h0=rows[0].map(c=>c.toLowerCase());
  if(h0.some(c=>c.startsWith('japanese'))){head={ja:h0.findIndex(c=>c.startsWith('japanese')),r:h0.findIndex(c=>c.includes('shadowing')),note:h0.indexOf('check'),std:h0.findIndex(c=>c.startsWith('standard')),en:h0.findIndex(c=>c.startsWith('english'))};rows.shift()}
  const out=[];
  rows.forEach((r,i)=>{
    let s=null,e=null,a='',img='',ja='';
    for(const c of r){const m=c.match(/\[sound:([^\]]+)\]/);if(m){a=m[1];const t=a.match(/_(\d+\.\d+\.\d+\.\d+)-(\d+\.\d+\.\d+\.\d+)\.\w+$/);if(t){s=tsec(t[1]);e=tsec(t[2])}}}
    for(const c of r){const m=c.match(/<img[^>]+src=["']?([^"'> ]+)/i);if(m)img=m[1]}
    if(s==null)for(const c of r){const m=c.trim().match(/^\d+_\d+_(\d+\.\d+\.\d+\.\d+)$/);if(m){s=tsec(m[1]);break}}
    if(head&&head.ja>=0)ja=clean(r[head.ja]||'');
    else{const cand=r.filter(c=>!/\[sound:|<img|^\d+_\d+_[\d.]+$/.test(c.trim())&&/[\u3040-\u30ff\u4e00-\u9fff]/.test(c));ja=clean(cand[cand.length-1]||'')}
    if(!ja||s==null)return;
    const g=k=>head&&head[k]>=0?clean(r[head[k]]||''):'';
    const rate=g('r');out.push({n:out.length+1,ja,r:/^(Good|Fragment|Skip)$/.test(rate)?rate:'Good',note:g('note'),std:g('std'),en:g('en'),s,e,a,...(img&&{img})});
  });
  out.sort((x,y)=>x.s-y.s).forEach((l,i)=>{l.n=i+1});
  out.forEach((l,i)=>{if(l.e==null||l.e<=l.s)l.e=out[i+1]?out[i+1].s:l.s+4});
  return out;
}
let staged=[];
const isText=f=>/\.(tsv|txt|csv)$/i.test(f.name),isPic=f=>/\.(jpe?g|png|webp)$/i.test(f.name);
async function readText(f){
  const b=new Uint8Array(await f.arrayBuffer());
  const enc=b[0]===255&&b[1]===254?'utf-16le':b[0]===254&&b[1]===255?'utf-16be':'utf-8';
  try{return new TextDecoder(enc,{fatal:true}).decode(b)}catch(x){return new TextDecoder('shift_jis').decode(b)}
}
/* What the chosen files give a script: line clips, one episode file, or nothing. */
function matchAudio(L){
  const sound=staged.filter(f=>!isPic(f)),names=new Set(staged.map(f=>f.name)),hit=L.filter(l=>names.has(l.a)).length;
  return hit?{clips:staged,hit,pics:L.filter(l=>names.has(l.img)).length}:sound.length===1?{ep:sound[0]}:{none:true,extra:sound.length};
}
function drawStaged(){
  const L=parseTsv($('newTsv').value),m=matchAudio(L);
  $('staged').textContent=!$('newTsv').value.trim()?(staged.length?'Now choose the script too. Select it together with the audio.':''):!L.length?'No lines were found in that script. Each row needs the Japanese and a [sound:…] name or line key with times.':
    many(L.length,'line')+' found. '+(m.hit?m.hit+' have audio'+(m.pics?' and '+m.pics+' have a picture':'')+'.':m.ep?'Audio: '+m.ep.name+'.':m.extra?'None of the clips match the script.':'No audio chosen yet.');
}
$('addFiles').onchange=async e=>{
  const fs=[...e.target.files];if(!fs.length)return;e.target.value='';const zips=fs.filter(f=>/\.zip$/i.test(f.name));if(zips.length){addZips(zips);return}const t=fs.find(isText);
  if(t){$('newTsv').value=await readText(t);if(!$('newName').value.trim())$('newName').value=t.name.replace(/\.\w+$/,'')}
  const rest=fs.filter(f=>!isText(f));if(rest.length)staged=rest;$('importMsg').textContent='';drawStaged();
};
$('newTsv').oninput=drawStaged;
$('importBtn').onclick=async()=>{
  const L=parseTsv($('newTsv').value),msg=$('importMsg'),m=matchAudio(L);
  if(!L.length){msg.textContent='Choose the script first.';return}
  if(m.none){msg.textContent=m.extra?'None of the clips match this script. Choose the ones exported with it.':'Choose the audio too, so it stays together with the script.';return}
  const name=$('newName').value.trim()||('Video '+(customIds.length+1));
  $('importBtn').disabled=true;msg.textContent='';
  const id='s'+stamp();sets[id]={id,name,lines:L};customIds.push(id);
  clearAudio();S.set=id;S.tab='you';persist();saveSetDb(sets[id]);buildFeed();
  if(m.ep)setEp(m.ep);else setClips(m.clips);
  staged=[];$('newTsv').value='';$('newName').value='';$('staged').textContent='';openPanel('');
  try{if(srv)await saveSet(id);if(await(m.ep?keepEp(id,m.ep):keepClips(id,m.clips)))await pack(id)}
  catch(e){status('"'+name+'" is only in this browser for now. '+why(e))}
  $('importBtn').disabled=false;
};
async function saveSet(id){await api('PUT','/'+id,JSON.stringify(sets[id]));saved.add(id);persist()}
$('delSetBtn').onclick=async()=>{
  const id=S.set;if(!sets[id])return;
  if($('delSetBtn').dataset.sure!=='1'){$('delSetBtn').dataset.sure='1';$('delSetBtn').textContent='Tap again to remove "'+sets[id].name+'"';return}
  if(uploads){status('Wait until the audio is saved, then remove the video.');return}
  clearAudio();
  if(srv)try{await api('DELETE','/'+id);saved.delete(id);delete media[id]}
  catch(e){status('The video wasn\'t removed. '+why(e));loadStored();return}
  customIds=customIds.filter(x=>x!==id);delete sets[id];delete S.box[id];delete S.watch[id];S.set=firstSet();persist();
  if(db&&uid)db.doc('data/users/'+uid+'/set_'+id).delete().catch(()=>{});
  buildFeed();drawSet();loadStored();
};
async function saveSetDb(s){if(!db||!uid)return;try{await db.doc('data/users/'+uid+'/set_'+s.id).set({set:JSON.stringify(s)})}catch(e){}}

/* ---- device storage for media ---- */
function idb(){return new Promise((res,rej)=>{try{const r=indexedDB.open('shadowing',1);r.onupgradeneeded=()=>r.result.createObjectStore('m');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}catch(e){rej(e)}})}
async function idbPut(k,v){try{const d=await idb();return await new Promise(r=>{const t=d.transaction('m','readwrite');t.objectStore('m').put(v,k);t.oncomplete=()=>r(true);t.onerror=t.onabort=()=>r(false)})}catch(e){return false}}
async function idbGet(k){try{const d=await idb();return await new Promise(r=>{const q=d.transaction('m').objectStore('m').get(k);q.onsuccess=()=>r(q.result);q.onerror=()=>r(null)})}catch(e){return null}}
async function loadStored(){
  const want=S.set;
  if(srv){
    const m=media[want];
    if(m){
      if(m.kind==='ep')useEp(m.url,m.video);
      else useClips(new Map(Object.entries(m.clips).map(([k,u])=>[k,new URL(u,location.href).href])));
      return;
    }
  }else{
    const ep=await idbGet('ep:'+want);if(want!==S.set)return;
    if(ep?.f){setEp(ep.f);return}
    const cl=await idbGet('clips:'+want);if(want!==S.set)return;
    if(cl?.fs?.length){setClips(cl.fs);return}
  }
}
/* ---- to the phone ---- */
/* The PC packs a video into one .zip in OneDrive: info.json {id, name, yt, set, audio} and its files. The phone adds it under Settings > Add a script.
   It keeps its id, so adding it again updates it and its boxes stay. */
/* Never the same twice, even when two devices add something at once. */
const stamp=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
let packT={},phoneAt='';
async function pack(id){
  if(!phoneAt||!sets[id])return;clearTimeout(packT[id]);
  try{
    const r=await fetch('api/phone/'+id,{method:'PUT',body:JSON.stringify({id,name:sets[id].name,yt:S.yt[id]||'',set:sets[id]})}),x=await r.json();
    if(!r.ok)throw new Error(x.error);status('Ready for your phone: '+x.file+' ('+Math.max(1,Math.round(x.size/1e6))+' MB).');
  }catch(e){status('The file for your phone wasn\'t saved. '+why(e))}
}
const thenPack=(id,done)=>done.then(ok=>{if(ok)return pack(id)});
/* A changed YouTube link goes into the file too, once the typing stops. */
function packLink(id){clearTimeout(packT[id]);const v=S.yt[id];if(phoneAt&&(!v||ytId(v)))packT[id]=setTimeout(()=>pack(id),1500)}
$('phoneBtn').onclick=()=>{status('Saving…');pack(S.set)};
/* The files in a .zip: {name, size: as stored, how: 0 if not compressed, at}. */
const badZip=()=>new Error('That .zip couldn\'t be read. It may not have downloaded completely.');
const zipRead=async(f,a,n)=>new DataView(await f.slice(a,a+n).arrayBuffer());
async function zipDir(f){
  const bad=badZip,tail=Math.min(f.size,65557),t=await zipRead(f,f.size-tail,tail);
  let i=tail-22;while(i>=0&&t.getUint32(i,true)!==0x06054b50)i--;if(i<0)throw bad();
  const count=t.getUint16(i+10,true),len=t.getUint32(i+12,true),from=t.getUint32(i+16,true);if(from===0xffffffff||from+len>f.size)throw bad();
  const d=await zipRead(f,from,len),all=[];
  for(let p=0,k=0;k<count;k++){
    if(p+46>len||d.getUint32(p,true)!==0x02014b50)throw bad();
    const n=d.getUint16(p+28,true);
    all.push({name:new TextDecoder().decode(new Uint8Array(d.buffer,p+46,n)),how:d.getUint16(p+10,true),size:d.getUint32(p+20,true),at:d.getUint32(p+42,true)});
    p+=46+n+d.getUint16(p+30,true)+d.getUint16(p+32,true);
  }
  return all;
}
async function zipPart(f,{at,size}){
  if(at+30>f.size)throw badZip();const o=await zipRead(f,at,30),start=at+30+o.getUint16(26,true)+o.getUint16(28,true);
  if(start+size>f.size)throw badZip();return f.slice(start,start+size);
}
/* A video from server.py, which doesn't compress the files. */
async function unzip(f){
  const all=new Map(),dir=await zipDir(f);if(!dir.some(e=>e.name==='info.json')||dir.some(e=>e.how))throw new Error('That .zip isn\'t from this app.'+(dir.some(e=>e.name==='index.json')?' Add dictionaries in Settings.':''));
  for(const e of dir)all.set(e.name,await zipPart(f,e));return all;
}
async function unpack(f){
  const z=await unzip(f),x=JSON.parse(await z.get('info.json').text()),id=x.id;
  if(!/^[\w-]{1,64}$/.test(id)||x.set?.id!==id||!x.set.lines?.length)throw new Error('That .zip isn\'t from this app.');
  const files=[...z].filter(([n])=>n!=='info.json').map(([n,b])=>new File([b],n,{type:x.audio?.kind==='ep'?(x.audio.video?'video/':'audio/')+'mp4':''}));
  if(srv)await api('PUT','/'+id,JSON.stringify(x.set));if(!sets[id])customIds.push(id);sets[id]=x.set;if(srv)saved.add(id);
  if(x.yt)S.yt[id]=x.yt;clearAudio();S.set=id;S.tab='you';persist();buildFeed();
  if(!files.length){loadStored();status('Added.');return}
  const ep=x.audio.kind==='ep';if(ep)setEp(files[0]);else setClips(files);
  await(ep?keepEp(id,files[0]):keepClips(id,files));
}
async function addZips(list){
  $('importMsg').textContent='Adding…';$('importBtn').disabled=true;
  try{for(const f of list)await unpack(f);$('importMsg').textContent='';openPanel('')}catch(e){$('importMsg').textContent=why(e)}
  $('importBtn').disabled=false;
}

/* ---- AnkiDroid ---- */
/* Only in the Android app: AnkiLink.java reads AnkiDroid, and the app's own server passes it on. */
$('ankiBox').hidden=$('vocTab').hidden=!droid;
async function drawDecks(){
  const b=$('ankiBtn'),msg=$('ankiMsg');if(!droid||b.disabled)return;b.disabled=true;msg.textContent='Connecting… If the phone asks, tap Allow.';
  try{
    const {decks}=await ask('anki/decks');msg.textContent='Connected. Your ratings in VOCABS and LISTENING are saved in AnkiDroid.';
    document.querySelectorAll('[data-deck]').forEach(s=>{
      const now=deckFor(s.dataset.deck,decks),opt=(v,t)=>{const o=h('option','',t);o.value=v;return o};
      s.replaceChildren(...decks.map(d=>opt(d.id,d.name+' ('+d.due+' due, '+d.fresh+' new)')));
      if(!decks.some(d=>d.id===now?.id))s.prepend(opt('',now?now.name+' (not in AnkiDroid any more)':'Choose a deck'));
      s.value=decks.some(d=>d.id===now?.id)?now.id:'';
      s.onchange=()=>{const d=decks.find(d=>d.id===s.value);if(d){S.decks={...S.decks,[s.dataset.deck]:{id:d.id,name:d.name}};persist()}};
    });
    drawMedia(await ask('anki/media'));
  }catch(e){msg.textContent=why(e)}
  b.disabled=false;
}
$('ankiBtn').onclick=drawDecks;
function drawMedia({folder}){$('mediaMsg').textContent=folder?'Pictures and sounds come from the folder '+folder+'.':'To see the cards\' pictures and hear their sounds, choose AnkiDroid\'s media folder: AnkiDroid, then collection.media. The app can only read it. If Android doesn\'t let you, copy that folder from Anki on your PC to the phone and choose the copy.'}
$('mediaBtn').onclick=async()=>{const b=$('mediaBtn');b.disabled=true;try{drawMedia(await ask('anki/media','PUT'));forgetCards()}catch(e){$('mediaMsg').textContent=why(e)}b.disabled=false};

/* The tab lists the words of the VOCABS deck with an interval of 21 days or more. Like in the feed, the meaning stays hidden until tapped.
   words holds these, and the whole deck goes to learn(), which colors the script. */
let words=null,wordsAt=0;
function openVocab(){if(!words||Date.now()-wordsAt>3e5)loadVocab();else drawVocab()}
async function loadVocab(){
  const b=$('vocBtn'),msg=$('vocMsg');if(b.disabled)return;b.disabled=true;msg.textContent='Asking AnkiDroid… If the phone asks, tap Allow.';
  try{const all=(await ask('anki/vocab')).words;words=all.filter(w=>w.mature);wordsAt=Date.now();learn(all);drawVocab();ask('anki/known').catch(()=>{})}catch(e){msg.textContent=why(e)}
  b.disabled=false;
}
function drawVocab(){
  const q=$('vocQ').value.trim().toLowerCase(),L=q?words.filter(w=>(w.word+'\n'+w.reading+'\n'+w.meaning).toLowerCase().includes(q)):words;
  $('vocFind').hidden=!words.length;
  $('vocMsg').textContent=!words.length?'No mature words in VOCABS yet. A word appears here once its interval reaches 21 days.':(q?L.length+' of ':'')+many(words.length,'mature word')+' in VOCABS (interval of 21 days or more).';
  $('words').replaceChildren(...L.map(w=>{
    const li=h('li'),b=h('button','',w.word);b.lang='ja';b.setAttribute('aria-expanded',false);
    b.onclick=()=>{
      const old=b.querySelector('.more');b.setAttribute('aria-expanded',!old);if(old){old.remove();return}
      const m=h('span','more');if(w.reading&&w.reading!==w.word)m.append(h('span','soft',w.reading));const en=h('span','',w.meaning||'(no meaning on this card)');en.lang='en';m.append(en);b.append(m);
    };
    li.append(b);return li;
  }));
}
$('vocBtn').onclick=loadVocab;$('vocQ').oninput=()=>{if(words)drawVocab()};

/* ---- stats ---- */
/* Profile. Phone only: StudyLog.java keeps every rating, Watch session and daily count of known words, as AnkiDroid's API has no history.
   /api/stats gives {today, week, days, rates, known, watch}. Days are numbers like today(), and week is this week's Monday.
   The cards still due and the known words come from AnkiDroid, which takes longer, so they follow. */
const mins=ms=>ms&&ms<6e4?'<1':String(Math.round(ms/6e4)),dayForms={},dayName=(d,o)=>(dayForms[JSON.stringify(o)]??=new Intl.DateTimeFormat('en',{timeZone:'UTC',...o})).format(d*864e5); /* making a formatter is slow, using one isn't */
let statTurn=0,heatAt=null;
async function drawStats(){
  const my=++statTurn,msg=$('statMsg');if(!droid||!srv){msg.textContent='Your stats are on your phone: the cards come from AnkiDroid, so they work only in the Android app.';return}
  let x;try{await logging;x=await ask('stats')}catch(e){msg.textContent=why(e);return}
  if(my!==statTurn)return;msg.textContent='';$('stats').hidden=false;
  const by=new Map(x.days.map(d=>[d.day,d])),now=by.get(x.today),put=(i,v)=>{$(i).textContent=v};
  /* Today doesn't break the streak until it is over. */
  let n=0;for(let d=now?x.today:x.today-1;by.has(d);d--)n++;
  put('stStreak',n);put('stCards',now?.n||0);put('stMins',mins(now?.ms||0));
  put('stVideos',x.watch.videos);put('stHeard',mins(x.watch.ms));put('stAdded',x.watch.words);
  put('stSince',x.days.length?'Counted in this app since '+dayName(x.days[0].day,{day:'numeric',month:'long',year:'numeric'})+'. Only Known words uses your whole Anki history.':'Cards you rate in this app are counted from now on. Only Known words uses your whole Anki history.');
  $('stAgain').replaceChildren(...['vocabs','listening'].map(t=>{
    const r=x.rates[t],e=h('div','rate'),p=r?Math.round(100*r.again/r.n):0,bar=h('i'),fill=h('u');fill.style.width=p+'%';bar.append(fill);
    e.append(h('span','',TABS[t]),h('b','',r?p+'%':'–'),h('small','',r?'Again on '+r.again+' of '+many(r.n,'rating'):'No ratings yet this week'),bar);return e;
  }));
  drawHeat(x,by);drawKnown(x);drawDue();
  ask('anki/decks').then(r=>{if(my===statTurn)drawDue(r.decks)},e=>{if(my===statTurn)msg.textContent=why(e)});
  ask('anki/known').then(r=>{if(my===statTurn)drawKnown(x,r.count)},e=>{if(my===statTurn)msg.textContent=why(e)});
}
function drawDue(decks){
  $('stDue').replaceChildren(...['vocabs','listening'].map(t=>{
    const want=decks&&deckFor(t,decks),d=want&&decks.find(d=>d.id===want.id),e=h('div');
    e.append(h('b','',d?d.due:decks?'–':'…'),h('span','',TABS[t]+(d?' · '+d.fresh+' new':decks?' · choose a deck in Settings':'')));return e;
  }));
}
/* Compares with the last count before Monday, or at first with the oldest one. */
function drawKnown(x,count){
  const K=x.known,n=count??K.at(-1)?.count,old=K.findLast(k=>k.day<x.week),from=old||K[0],m=$('stMore');$('stKnown').textContent=n??'…';m.className='';
  if(n==null){m.textContent='';return}
  if(!from||from.day===x.today){m.textContent='The change shows here from tomorrow.';return}
  const d=n-from.count;m.textContent=(d<0?'−'+-d:'+'+d)+(old?' this week':' since '+dayName(from.day,{day:'numeric',month:'long'}));if(d>0)m.className='up';
}
/* A column for each week, from Monday to Sunday. At most four shades, by the busiest day shown, which counts as at least 40 cards. */
function drawHeat(x,by){
  const t=new Date(x.today*864e5),start=new Date(t);start.setUTCDate(1);start.setUTCMonth(t.getUTCMonth()-4);
  start.setUTCDate(Math.min(t.getUTCDate(),new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate()));
  let first=start/864e5;first-=(first+3)%7;
  const box=$('heat'),out=[],cols=Math.floor((x.today-first)/7)+1;let top=40,month='',label=null,labelAt=0;for(let d=first;d<=x.today;d++)top=Math.max(top,by.get(d)?.n||0);
  box.style.gridTemplateColumns='repeat('+cols+',minmax(0,1fr))';
  if(heatAt==null||heatAt<first||heatAt>x.today)heatAt=x.today;
  for(let d=first;d<=x.today;d++){
    const n=by.get(d)?.n||0,b=h('button'),col=Math.floor((d-first)/7)+1,m=dayName(d,{month:'short'});
    /* A month that only just fits in at the start would lie under the next one. */
    if((d-first)%7===0&&m!==month){month=m;if(label&&col-labelAt<3)label.remove(),out.splice(out.indexOf(label),1);label=null;if(col<=cols-1){label=h('span','',m);label.style.gridColumn=col;labelAt=col;out.push(label)}}
    b.style.gridArea=(d-first)%7+2+'/'+col;if(n)b.dataset.n=Math.ceil(4*n/top);b.dataset.day=d;b.setAttribute('aria-label',dayName(d,{day:'numeric',month:'long'})+': '+many(n,'review'));
    b.onclick=()=>pick(d);out.push(b);
  }
  const pick=(d,go)=>{
    heatAt=d;for(const b of box.querySelectorAll('button')){const on=+b.dataset.day===d;b.setAttribute('aria-pressed',on);b.tabIndex=on?0:-1;if(on&&go)b.focus()}
    $('heatDay').textContent=dayName(d,{weekday:'short',day:'numeric',month:'short'})+': '+many(by.get(d)?.n||0,'review');
  };
  box.onkeydown=e=>{const d=heatAt+({ArrowUp:-1,ArrowDown:1,ArrowLeft:-7,ArrowRight:7}[e.key]||0);if(d===heatAt)return;e.preventDefault();if(d>=first&&d<=x.today)pick(d,true)};
  box.replaceChildren(...out);pick(heatAt);
}

/* ---- YouTube downloader ---- */
/* Only in the Android app: Downloader.java runs yt-dlp and ffmpeg. YouTube changes often, so yt-dlp needs updates. */
$('ytdlpBox').hidden=!droid;
let tools=null;
const toolText=()=>'yt-dlp '+tools.ytdlp+', ffmpeg '+tools.ffmpeg+'.';
async function showYtdlp(){
  const b=$('ytdlpBtn'),msg=$('ytdlpMsg');if(!droid||b.disabled||tools)return;
  b.disabled=true;msg.textContent='Starting… The first time takes up to a minute.';
  try{tools=await ask('ytdlp');msg.textContent=toolText()}catch(e){msg.textContent=why(e)}
  b.disabled=false;
}
$('ytdlpBtn').onclick=async()=>{
  const b=$('ytdlpBtn'),msg=$('ytdlpMsg');b.disabled=true;msg.textContent='Updating…';
  try{
    const x=await ask('ytdlp','PUT');tools={...(tools||await ask('ytdlp')),ytdlp:x.ytdlp};
    msg.textContent=(x.updated?'Updated. ':'Already the newest. ')+toolText();
  }catch(e){msg.textContent=why(e)}
  b.disabled=false;
};

/* On the phone, leaving the app stops the audio: hidden pages can't tell when a line ends. */
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){if(droid){hush();stop();stopRec();pauseWatch();logWatch()}}
  else{if(builtDay!==today()&&!panel&&!rec)buildFeed();if(panel===HOME&&!face?.open)openCards(true);if(panel==='profile')drawStats();drawNew();if(words&&Date.now()-wordsAt>3e5)loadVocab()}
});

/* ---- updates ---- */
/* updates.js holds the git commits: server.py makes it from the git history, and android/build.py puts it in the app. */
function drawUpdates(){
  const box=$('updates'),L=window.UPDATES||[];box.textContent='';let day='';
  if(!L.length)box.append(h('p','soft',srv?'No updates were found. The list comes from the app\'s git history.':'Open the app with start.bat to see the updates.'));
  for(const u of L){
    const d=new Date(u.date).toLocaleDateString('en',{day:'numeric',month:'long',year:'numeric'});if(d!==day)box.append(h('h2','',day=d));
    const e=h('section','update');e.append(h('b','',u.title));if(u.version)e.append(h('small','soft',' Version '+u.version));if(u.text)e.append(h('p','soft',u.text));box.append(e);
  }
}
$('updBtn').onclick=()=>{openPanel('updates');$('p-updates').scrollTop=0};$('updBack').onclick=()=>openPanel('set');
/* Only in the Android app: Updater.java gets the newest release from GitHub and shows its own messages. */
$('checkBtn').hidden=!droid?.checkUpdate;
$('checkBtn').onclick=async()=>{try{pass=pass||(await ask('pass')).pass;droid.checkUpdate(pass)}catch(e){status(why(e))}};

/* ---- keys ---- */
addEventListener('keydown',e=>{
  if($('dict').open||$('plus').open)return;
  if(e.target.closest('input,textarea,select')||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='Escape'&&panel!==HOME){if(full)setFull(false);else openPanel(HOME);return}
  if(panel==='watch'&&!listOpen()){
    const big=$('p-watch').classList.contains('big'),k={ArrowUp:()=>big?hop(-1):nextFilm(-1),ArrowDown:()=>big?hop(1):nextFilm(1),...(film&&{' ':flip,ArrowLeft:()=>seek(place()-5),ArrowRight:()=>seek(place()+5)})}[e.key];
    if(k&&!(e.key===' '&&e.target.closest('button'))){e.preventDefault();k()}return;
  }
  if(panel||(e.key===' '&&e.target.closest('button:not(.tap)')))return;
  const k={' ':toggle,ArrowDown:()=>show(at+1,true),ArrowRight:()=>show(at+1,true),ArrowUp:()=>show(at-1,true),ArrowLeft:again,
    e:()=>meaning(),1:again,2:()=>show(at+1,true),r:record,s:shadow,m:mine,c:compare}[e.key.length===1?e.key.toLowerCase():e.key];
  if(k&&!e.repeat){e.preventDefault();k()}
});

/* ---- start ---- */
async function connectServer(){
  if(!/^http:$/.test(location.protocol)||!/^(127\.0\.0\.1|localhost)$/.test(location.hostname))return;
  let x;try{const r=await fetch('api/sets',{signal:AbortSignal.timeout(5000)});if(!r.ok)return;x=await r.json()}catch(e){return}
  if(x?.app!=='shadowing')return;
  srv=true;Object.assign(media,x.audio);phoneAt=x.phone||'';
  $('phoneBox').hidden=!phoneAt;$('phoneNote').textContent='The app saves each video you add as one file in '+phoneAt+'. On the phone, open Settings, tap Add a script and pick that file. For the picture in Watch, use a YouTube link: it keeps the file small.';
  for(const s of x.sets){if(!sets[s.id])customIds.push(s.id);sets[s.id]=s;saved.add(s.id)}
  $('keepNote').textContent=droid?'The app keeps its own copy on this phone, so you only need to pick it once.':'The app saves a copy in its "sets" folder, so you only need to pick it once.';
  for(const id of customIds)if(!saved.has(id))try{await saveSet(id)}catch(e){}
  if(x.unreadable.length)status('These videos could not be read: '+x.unreadable.join(', ')+'. Check set.json in their folders.');
}
(async()=>{
await connectServer();
moveMarks(S.done);delete S.done;
if(!sets[S.set])S.set=firstSet();
persist();document.querySelector('nav button').setAttribute('aria-pressed',true);$('feed').inert=true;drawTabs();
/* The words wait for the first card, so that AnkiDroid isn't busy and Android asks for permission only once. */
if(droid)recall();loadDicts();buildFeed();loadStored();openCards().then(()=>{if(droid&&srv&&(face||S.home==='shadowing'||S.decks))loadVocab()});
  try{
    const c=window.claude;if(!c?.use)return;
    const [d,u]=await Promise.all([c.use('db'),c.use('user')]);if(!d||!u)return;
    const id=await u.id();if(!id)return;db=d;uid=id;
    const snap=await db.doc('data/users/'+uid+'/state').get();
    const col=await db.collection('data/users/'+uid).get();
    for(const s of col.docs){if(!s.id.startsWith('set_'))continue;try{const x=JSON.parse(s.data().set);if(!sets[x.id]){sets[x.id]=x;customIds.push(x.id)}}catch(e){}}
    if(snap.exists){
      const r=JSON.parse(snap.data().S||'{}');
      moveMarks(r.done);
      for(const id in r.box||{}){const b=S.box[id]??={};for(const n in r.box[id])if(!b[n]||r.box[id][n][1]>b[n][1]||(r.box[id][n][1]===b[n][1]&&(r.at||0)>savedAt))b[n]=r.box[id][n]}
      if((r.at||0)>savedAt){Object.assign(S.pos,r.pos||{});for(const k of ['speed','filter',...(r.box?['rep']:[]),...(r.v===2?['auto']:[])])if(r[k]!=null)S[k]=r[k]}
      Object.assign(S.yt,r.yt||{},S.yt);
    }
    for(const id of customIds)if(sets[id])saveSetDb(sets[id]);
    if(!sets[S.set])S.set=firstSet();
    persist();buildFeed();if(!audio.el)loadStored();
  }catch(e){}
})();
}
