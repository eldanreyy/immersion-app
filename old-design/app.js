{
const $=i=>document.getElementById(i);
const BUILT=JSON.parse($('builtin').textContent);
const LS='shadowing.v1';
let S={set:BUILT.id,pos:{},done:{},speed:1,rep:1,auto:false,filter:'gf',yt:{}};
let sets={[BUILT.id]:BUILT};
let customIds=[];
try{const x=JSON.parse(localStorage.getItem(LS)||'null');if(x)Object.assign(S,x.S||{});for(const s of (x?.custom||[])){sets[s.id]=s;customIds.push(s.id)}}catch(e){}
let db=null,uid=null,saveT=null,writing=false,pending=false;
const audio={kind:null,el:null,clips:null};
let takes={},revealed=false,playing=0;

/* The Android app shows this page too, with its own copy of server.py (see android/). */
const droid=window.AndroidApp;
const awake=on=>droid?.awake(on);

/* server.py saves sets and audio in the app's "sets" folder. Without it, the browser keeps them. */
let srv=false,uploads=0;
const saved=new Set(),media={};
async function api(method,path,body){
  const r=await fetch('api/sets'+path,{method,body});const x=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(x.error||'The app folder could not be reached.');return x;
}
const why=e=>e instanceof TypeError?droid?'Close the app, then open it and try again.':'The app\'s server isn\'t running. Open start.bat, then try again.':e.message;

const cur=()=>sets[S.set]||BUILT;
const lines=()=>cur().lines;
const doneSet=()=>new Set(S.done[S.set]||[]);
const visible=l=>S.filter==='all'||l.r==='Good'||(S.filter==='gf'&&l.r==='Fragment');
const vis=()=>lines().filter(visible);
let idx=0;
function clampIdx(){const L=lines();if(!L.length){idx=0;return}const want=S.pos[S.set]??L[0].n;let i=L.findIndex(l=>l.n===want);if(i<0)i=0;idx=i}
const fmt=t=>{t=Math.max(0,Math.floor(t));return Math.floor(t/60)+':'+String(t%60).padStart(2,'0')};
const status=m=>{$('status').textContent=m||''};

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

function renderSetSel(){
  const sel=$('setSel');sel.textContent='';
  for(const id of [BUILT.id,...customIds]){const o=document.createElement('option');o.value=id;o.textContent=sets[id].name;sel.append(o)}
  sel.value=S.set;$('delSetBtn').hidden=S.set===BUILT.id;
}
function renderList(){
  const ul=$('list');ul.textContent='';const d=doneSet();
  lines().forEach((l,i)=>{
    const li=document.createElement('li');if(!visible(l))li.classList.add('hid');if(l.r==='Skip')li.classList.add('skip');if(i===idx)li.classList.add('cur');
    const b=document.createElement('button');b.dataset.i=i;
    const n=document.createElement('span');n.className='n';n.textContent=l.n;
    const t=document.createElement('span');t.className='t';t.lang='ja';t.textContent=l.ja;
    const m=document.createElement('span');m.className=d.has(l.n)?'chk':'m';m.textContent=d.has(l.n)?'✓':(l.r==='Good'?'':l.r);
    b.append(n,t,m);li.append(b);ul.append(li);
  });
}
function renderLine(scroll){
  const L=lines(),l=L[idx];if(!l){$('ja').textContent='This set has no lines.';return}
  const V=vis();const vi=V.indexOf(l);
  $('pos').textContent='Line '+l.n+' of '+L.length+' · '+fmt(l.s);
  const r=$('rate');r.className='pill '+(l.r||'');r.textContent=l.r||'';
  $('ja').textContent=l.ja;
  const d=doneSet();$('doneTag').hidden=!d.has(l.n);
  $('markBtn').setAttribute('aria-pressed',d.has(l.n));$('markBtn').textContent=d.has(l.n)?'✓ Practiced':'✓ Mark practiced';
  const nd=V.filter(x=>d.has(x.n)).length;$('count').textContent=nd+' of '+V.length+' practiced';
  $('bar').style.width=(V.length?nd/V.length*100:0)+'%';
  revealed=false;drawReveal();
  const k=S.set+':'+l.n;$('mineBtn').disabled=!takes[k];$('bothBtn').disabled=!takes[k];
  document.querySelectorAll('#list li').forEach((li,i)=>li.classList.toggle('cur',i===idx));
  if(scroll&&matchMedia('(min-width:900px)').matches){const li=$('list').children[idx];li?.scrollIntoView({block:'nearest'})}
  drawYt();
}
function drawReveal(){
  const l=lines()[idx],b=$('reveal');b.textContent='';b.setAttribute('aria-expanded',revealed);
  if(!l)return;
  if(!revealed){const s=document.createElement('span');s.className='muted';s.textContent='Tap to show English and notes';b.append(s);return}
  const add=(t,c,lang)=>{if(!t)return;const s=document.createElement('span');if(c)s.className=c;if(lang)s.lang=lang;s.textContent=t;b.append(s)};
  add(l.en||'(no English for this line)');
  if(l.std)add('Standard: '+l.std,'muted','ja');
  add(l.note,'muted');
}
function renderChips(){
  document.querySelectorAll('[data-speed]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.speed===+S.speed));
  document.querySelectorAll('[data-rep]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.rep===+S.rep));
  document.querySelectorAll('[data-f]').forEach(b=>{b.setAttribute('aria-pressed',b.dataset.f===S.filter);});
  $('autoBtn').setAttribute('aria-pressed',!!S.auto);
}
function renderAll(scroll){clampIdx();renderSetSel();renderChips();renderList();renderLine(scroll);showSrc();$('clipEx').textContent=(lines()[0]?.a||'…').replace(/_[\d.]+-[\d.]+\.\w+$/,'_…')+'.mp3'}

function go(d){
  const L=lines(),V=vis();if(!V.length)return;stop();
  let i=idx;do{i+=d}while(i>=0&&i<L.length&&!visible(L[i]));
  if(i<0||i>=L.length)return;idx=i;S.pos[S.set]=L[i].n;persist();renderLine(true);
}
function jump(i){stop();idx=i;S.pos[S.set]=lines()[i].n;persist();renderLine(false)}

/* ---- audio ---- */
function showSrc(){
  const st=$('srcState');
  if(audio.kind==='ep')st.innerHTML='<span class="ok">Episode file loaded.</span> Lines play from it.';
  else if(audio.kind==='clips')st.innerHTML='<span class="ok">'+audio.clips.size+' clips loaded.</span>';
  else st.textContent='No audio loaded yet. Load it below to hear each line.';
  $('srcBox').open=!audio.kind;
}
function setEp(file){useEp(URL.createObjectURL(file),/^video/.test(file.type))}
function useEp(url,video){
  const v=$('vid');if(v.src)URL.revokeObjectURL(v.src);
  v.src=url;v.classList.toggle('on',video);
  audio.kind='ep';audio.el=v;audio.clips=null;showSrc();
}
function setClips(files){
  const m=new Map();for(const f of files)m.set(f.name,f);
  const L=lines();const hit=L.filter(l=>m.has(l.a)).length;
  if(!hit){status('None of those files match this set. Clip names should look like '+(L[0]?.a||'')+'.');return false}
  if(audio.clips)for(const u of audio.clips.values())URL.revokeObjectURL(u);
  const u=new Map();for(const l of L)if(m.has(l.a))u.set(l.a,URL.createObjectURL(m.get(l.a)));
  useClips(u);status(hit+' of '+L.length+' lines matched a clip.');return true;
}
function useClips(u){
  audio.kind='clips';audio.clips=u;audio.el=new Audio();$('vid').classList.remove('on');
  showSrc();
}
function clearAudio(){
  stop();const v=$('vid');if(v.src){URL.revokeObjectURL(v.src);v.removeAttribute('src');v.load()}v.classList.remove('on');
  if(audio.kind==='clips'){audio.el.removeAttribute('src');audio.el.load()}
  audio.kind=null;audio.el=null;audio.clips=null;
}
async function upload(id,files,path){
  uploads++;let n=0;
  try{
    for(const f of files){
      status('Saving to the app folder… '+(files.length>1?(n+1)+' of '+files.length:f.name)+'. Keep this page open.');
      media[id]=(await api('PUT','/'+id+path(f),f)).audio;n++;
    }
    status(files.length>1?n+' clips saved in the app folder.':'Audio saved in the app folder.');
  }catch(e){status((files.length>1?n+' of '+files.length+' clips were saved. ':'The audio wasn\'t saved. ')+why(e))}
  uploads--;
}
addEventListener('beforeunload',e=>{if(uploads)e.preventDefault()});
$('epFile').onchange=e=>{const f=e.target.files[0];if(!f)return;stop();setEp(f);e.target.value='';if(srv){upload(S.set,[f],f=>'/episode/'+encodeURIComponent(f.name)+(/^video/.test(f.type)?'?video=1':''));return}idbPut('ep:'+S.set,{f}).then(ok=>status(ok?'Episode file loaded and kept on this device.':'Episode file loaded.'))};
$('clipFiles').onchange=e=>{const fs=[...e.target.files];if(!fs.length)return;e.target.value='';stop();if(setClips(fs)){const keep=fs.filter(f=>lines().some(l=>l.a===f.name));if(srv){upload(S.set,keep,f=>'/clips/'+encodeURIComponent(f.name));return}idbPut('clips:'+S.set,{fs:keep})}};

function wait(ms){return new Promise(r=>setTimeout(r,ms))}
function stop(){playing++;awake(false);const el=audio.el;if(el&&!el.paused)el.pause();$('play').textContent='▶ Play'}
function playSeg(l,token){
  return new Promise(res=>{
    const el=audio.el;if(!el){res(false);return}
    const rate=+S.speed||1;
    const setRate=()=>{el.playbackRate=rate;try{el.preservesPitch=true}catch(e){}};
    if(audio.kind==='clips'){
      const u=audio.clips.get(l.a);if(!u){status('No clip for line '+l.n+'.');res(false);return}
      if(el.src!==u)el.src=u;el.currentTime=0;setRate();
      el.onended=()=>res(true);el.play().catch(()=>{status('Tap Play again to start the audio.');res(false)});
      const chk=()=>{if(token!==playing){el.pause();res(false)}else if(!el.paused)requestAnimationFrame(chk)};requestAnimationFrame(chk);
      return;
    }
    el.onended=()=>res(true);
    const start=()=>{el.currentTime=Math.max(0,l.s-0.05);setRate();el.play().then(()=>{
      const tick=()=>{if(token!==playing){res(false);return}if(el.currentTime>=l.e+0.08||el.ended){el.pause();res(true);return}requestAnimationFrame(tick)};requestAnimationFrame(tick);
    }).catch(()=>{status('Tap Play again to start the audio.');res(false)})};
    if(el.readyState<1)el.addEventListener('loadedmetadata',start,{once:true});else start();
  });
}
async function playLine(){
  const l=lines()[idx];if(!l)return;
  if(!audio.el){status('Load the episode file or the Anki clips first (under "Audio for this set").');$('srcBox').open=true;$('srcBox').scrollIntoView({block:'start'});return}
  const token=++playing;awake(true);$('play').textContent='■ Stop';
  const reps=+S.rep;let n=0;
  while(token===playing){
    const ok=await playSeg(l,token);if(!ok||token!==playing)break;n++;
    if(reps&&n>=reps)break;await wait(700);
  }
  if(token===playing){$('play').textContent='▶ Play';if(S.auto){await wait(900);if(token===playing){go(1);playLine()}}else awake(false)}
}
$('play').onclick=()=>{if($('play').textContent.startsWith('■')){stop();return}playLine()};
$('prev').onclick=()=>go(-1);$('next').onclick=()=>go(1);
$('reveal').onclick=()=>{revealed=!revealed;drawReveal()};

/* ---- recording ---- */
let rec=null,recStream=null,recKey=null,chunks=[];
async function startRec(){
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){status('Recording isn\'t available here. Open this page in Chrome to record.');return false}
  try{recStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})}
  catch(e){status(e.name==='NotFoundError'?'No microphone found.':droid?'To record, allow the microphone for Shadowing in the phone\'s Settings.':'Microphone not available here. In the Claude app recording is off; open this page in Chrome (phone or PC) and allow the microphone.');return false}
  const l=lines()[idx];recKey=S.set+':'+l.n;chunks=[];
  rec=new MediaRecorder(recStream);rec.ondataavailable=e=>e.data.size&&chunks.push(e.data);
  rec.onstop=()=>{recStream.getTracks().forEach(t=>t.stop());const blob=new Blob(chunks,{type:rec.mimeType||'audio/webm'});
    if(takes[recKey])URL.revokeObjectURL(takes[recKey]);takes[recKey]=URL.createObjectURL(blob);
    $('recBtn').classList.remove('live');$('recBtn').textContent='● Record';$('shadowBtn').classList.remove('live');
    status('Take saved for this line. Play it back with "My take".');renderLine(false);rec=null};
  rec.start();return true;
}
function stopRec(){if(rec&&rec.state!=='inactive')rec.stop()}
$('recBtn').onclick=async()=>{
  if(rec){stopRec();return}stop();
  if(await startRec()){$('recBtn').classList.add('live');$('recBtn').textContent='■ Stop';status('Recording… say the line, then tap Stop.')}
};
$('shadowBtn').onclick=async()=>{
  if(rec){stop();stopRec();return}
  if(!audio.el){status('Load the audio first, so there is something to shadow.');return}
  stop();if(!await startRec())return;
  $('shadowBtn').classList.add('live');status('Shadowing: speak along with the audio. Headphones help.');
  const token=++playing;await playSeg(lines()[idx],token);await wait(500);stopRec();
};
const playUrl=u=>new Promise(r=>{const a=new Audio(u);a.onended=()=>r();a.play().catch(()=>r())});
$('mineBtn').onclick=()=>{const u=takes[S.set+':'+lines()[idx].n];if(u){stop();playUrl(u)}};
$('bothBtn').onclick=async()=>{const u=takes[S.set+':'+lines()[idx].n];if(!u)return;stop();
  if(audio.el){const t=++playing;await playSeg(lines()[idx],t);if(t!==playing)return;await wait(500)}
  playUrl(u)};

/* ---- marks, filters, speed ---- */
$('markBtn').onclick=()=>{const l=lines()[idx],d=doneSet();d.has(l.n)?d.delete(l.n):d.add(l.n);S.done[S.set]=[...d];persist();renderList();renderLine(false)};
document.querySelectorAll('[data-speed]').forEach(b=>b.onclick=()=>{S.speed=+b.dataset.speed;if(audio.el)audio.el.playbackRate=S.speed;persist();renderChips()});
document.querySelectorAll('[data-rep]').forEach(b=>b.onclick=()=>{S.rep=+b.dataset.rep;persist();renderChips()});
$('autoBtn').onclick=()=>{S.auto=!S.auto;persist();renderChips()};
document.querySelectorAll('[data-f]').forEach(b=>b.onclick=()=>{S.filter=b.dataset.f;const l=lines()[idx];if(l&&!visible(l)){const i=lines().findIndex((x,j)=>j>idx&&visible(x));if(i>=0){idx=i;S.pos[S.set]=lines()[i].n}}persist();renderList();renderChips();renderLine(true)});
$('list').onclick=e=>{const b=e.target.closest('button[data-i]');if(b){jump(+b.dataset.i);window.scrollTo({top:0,behavior:'smooth'})}};
$('setSel').onchange=e=>{clearAudio();S.set=e.target.value;$('ytUrl').value=S.yt[S.set]||'';persist();renderAll(true);loadStored()};

/* ---- YouTube links ---- */
function ytId(u){u=(u||'').trim();let m=u.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/live\/|\/embed\/)([\w-]{11})/);return m?m[1]:null}
function drawYt(){
  const box=$('ytLink');box.textContent='';const id=ytId(S.yt[S.set]);const l=lines()[idx];
  if(!id||!l)return;const a=document.createElement('a');a.href='https://www.youtube.com/watch?v='+id+'&t='+Math.floor(l.s)+'s';a.target='_blank';a.rel='noopener';
  a.textContent='Open line '+l.n+' on YouTube at '+fmt(l.s);box.append(a);
}
$('ytUrl').oninput=e=>{const v=e.target.value;S.yt[S.set]=v;persist();drawYt();if(v&&!ytId(v))$('ytLink').textContent='That doesn\'t look like a YouTube video link.'};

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
    let s=null,e=null,a='',ja='';
    for(const c of r){const m=c.match(/\[sound:([^\]]+)\]/);if(m){a=m[1];const t=a.match(/_(\d+\.\d+\.\d+\.\d+)-(\d+\.\d+\.\d+\.\d+)\.\w+$/);if(t){s=tsec(t[1]);e=tsec(t[2])}}}
    if(s==null)for(const c of r){const m=c.trim().match(/^\d+_\d+_(\d+\.\d+\.\d+\.\d+)$/);if(m){s=tsec(m[1]);break}}
    if(head&&head.ja>=0)ja=clean(r[head.ja]||'');
    else{const cand=r.filter(c=>!/\[sound:|<img|^\d+_\d+_[\d.]+$/.test(c.trim())&&/[\u3040-\u30ff\u4e00-\u9fff]/.test(c));ja=clean(cand[cand.length-1]||'')}
    if(!ja||s==null)return;
    const g=k=>head&&head[k]>=0?clean(r[head[k]]||''):'';
    const rate=g('r');out.push({n:out.length+1,ja,r:/^(Good|Fragment|Skip)$/.test(rate)?rate:'Good',note:g('note'),std:g('std'),en:g('en'),s,e,a});
  });
  out.sort((x,y)=>x.s-y.s).forEach((l,i)=>{l.n=i+1});
  out.forEach((l,i)=>{if(l.e==null||l.e<=l.s)l.e=out[i+1]?out[i+1].s:l.s+4});
  return out;
}
$('tsvFile').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;e.target.value='';
  const b=new Uint8Array(await f.arrayBuffer());let t;
  const enc=b[0]===255&&b[1]===254?'utf-16le':b[0]===254&&b[1]===255?'utf-16be':'utf-8';
  try{t=new TextDecoder(enc,{fatal:true}).decode(b)}catch(x){t=new TextDecoder('shift_jis').decode(b)}
  $('newTsv').value=t;if(!$('newName').value.trim())$('newName').value=f.name.replace(/\.\w+$/,'');
  const n=parseTsv(t).length;$('importMsg').textContent=n?n+' lines found. Click Add set to save them.':'No lines found in that file. Each row needs the Japanese and a line key or [sound:…] with times.';
};
$('importBtn').onclick=async()=>{
  const L=parseTsv($('newTsv').value);const msg=$('importMsg');
  if(!L.length){msg.textContent='No lines found. Each row needs the Japanese and a line key or [sound:…] with times.';return}
  const name=$('newName').value.trim()||('Set '+(customIds.length+2));
  const id='s'+Date.now().toString(36);sets[id]={id,name,lines:L};customIds.push(id);
  clearAudio();S.set=id;S.pos[id]=1;persist();saveSetDb(sets[id]);
  $('newTsv').value='';$('newName').value='';msg.textContent='Added '+L.length+' lines.';
  $('ytUrl').value='';renderAll(true);window.scrollTo({top:0,behavior:'smooth'});
  if(srv)try{await saveSet(id);msg.textContent='Added '+L.length+' lines and saved them in the app folder.'}
  catch(e){msg.textContent='Added '+L.length+' lines, but only in this browser. '+why(e)}
};
async function saveSet(id){await api('PUT','/'+id,JSON.stringify(sets[id]));saved.add(id);persist()}
$('delSetBtn').onclick=async()=>{
  const id=S.set;if(id===BUILT.id)return;
  if($('delSetBtn').dataset.sure!=='1'){$('delSetBtn').dataset.sure='1';$('delSetBtn').textContent='Tap again to remove "'+sets[id].name+'"';return}
  $('delSetBtn').dataset.sure='';$('delSetBtn').textContent='Remove this set';
  if(uploads){status('Wait until the audio is saved, then remove the set.');return}
  clearAudio();
  if(srv)try{await api('DELETE','/'+id);saved.delete(id);delete media[id]}
  catch(e){status('The set wasn\'t removed. '+why(e));showSrc();loadStored();return}
  customIds=customIds.filter(x=>x!==id);delete sets[id];S.set=BUILT.id;$('ytUrl').value=S.yt[S.set]||'';persist();
  if(db&&uid)db.doc('data/users/'+uid+'/set_'+id).delete().catch(()=>{});
  renderAll(true);loadStored();
};
async function saveSetDb(s){if(!db||!uid)return;try{await db.doc('data/users/'+uid+'/set_'+s.id).set({set:JSON.stringify(s)})}catch(e){}}

/* ---- device storage for media ---- */
function idb(){return new Promise((res,rej)=>{try{const r=indexedDB.open('shadowing',1);r.onupgradeneeded=()=>r.result.createObjectStore('m');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}catch(e){rej(e)}})}
async function idbPut(k,v){try{const d=await idb();return await new Promise(r=>{const t=d.transaction('m','readwrite');t.objectStore('m').put(v,k);t.oncomplete=()=>r(true);t.onerror=t.onabort=()=>r(false)})}catch(e){return false}}
async function idbGet(k){try{const d=await idb();return await new Promise(r=>{const q=d.transaction('m').objectStore('m').get(k);q.onsuccess=()=>r(q.result);q.onerror=()=>r(null)})}catch(e){return null}}
async function loadStored(){
  if(srv){
    const m=media[S.set];if(!m)return;
    if(m.kind==='ep')useEp(m.url,m.video);
    else useClips(new Map(Object.entries(m.clips).map(([k,u])=>[k,new URL(u,location.href).href])));
    status('Using the audio saved in the app folder.');return;
  }
  const want=S.set;const ep=await idbGet('ep:'+want);if(want!==S.set)return;
  if(ep?.f){setEp(ep.f);status('Using the episode file kept on this device.');return}
  const cl=await idbGet('clips:'+want);if(want!==S.set)return;
  if(cl?.fs?.length){setClips(cl.fs)}
}

/* On the phone, leaving the app stops the audio: hidden pages can't tell when a line ends. */
if(droid)document.addEventListener('visibilitychange',()=>{if(document.hidden){stop();stopRec()}});

/* ---- keys ---- */
addEventListener('keydown',e=>{
  if(e.target.closest('input,textarea,select')||e.ctrlKey||e.metaKey||e.altKey)return;
  const k=e.key;
  if(k===' '){e.preventDefault();$('play').click()}
  else if(k==='ArrowRight')go(1);else if(k==='ArrowLeft')go(-1);
  else if(k==='r'||k==='R')$('recBtn').click();else if(k==='s'||k==='S')$('shadowBtn').click();
  else if(k==='m'||k==='M')$('mineBtn').click();else if(k==='p'||k==='P')$('markBtn').click();
});

/* ---- start ---- */
async function connectServer(){
  if(!/^http:$/.test(location.protocol)||!/^(127\.0\.0\.1|localhost)$/.test(location.hostname))return;
  let x;try{const r=await fetch('api/sets',{signal:AbortSignal.timeout(5000)});if(!r.ok)return;x=await r.json()}catch(e){return}
  if(x?.app!=='shadowing')return;
  srv=true;Object.assign(media,x.audio);
  for(const s of x.sets){if(s.id===BUILT.id)continue;if(!sets[s.id])customIds.push(s.id);sets[s.id]=s;saved.add(s.id)}
  $('keepNote').textContent=droid?'The app keeps its own copy on this phone, so you only need to pick it once.':'The app saves a copy in its "sets" folder, so you only need to pick it once.';
  for(const id of customIds)if(!saved.has(id))try{await saveSet(id)}catch(e){}
  if(x.unreadable.length)$('importMsg').textContent='These sets could not be read: '+x.unreadable.join(', ')+'. Check set.json in their folders.';
}
(async()=>{
await connectServer();
if(!sets[S.set])S.set=BUILT.id;
$('ytUrl').value=S.yt[S.set]||'';
renderAll(true);loadStored();
  try{
    const c=window.claude;if(!c?.use)return;
    const [d,u]=await Promise.all([c.use('db'),c.use('user')]);if(!d||!u)return;
    const id=await u.id();if(!id)return;db=d;uid=id;
    const snap=await db.doc('data/users/'+uid+'/state').get();
    const col=await db.collection('data/users/'+uid).get();
    for(const s of col.docs){if(!s.id.startsWith('set_'))continue;try{const x=JSON.parse(s.data().set);if(!sets[x.id]){sets[x.id]=x;customIds.push(x.id)}}catch(e){}}
    if(snap.exists){
      const r=JSON.parse(snap.data().S||'{}');
      for(const k of Object.keys(r.done||{})){S.done[k]=[...new Set([...(S.done[k]||[]),...r.done[k]])]}
      if((r.at||0)>(S.at||0)){Object.assign(S.pos,r.pos||{});for(const k of ['speed','rep','filter','auto'])if(r[k]!=null)S[k]=r[k]}
      Object.assign(S.yt,r.yt||{},S.yt);
    }
    for(const id of customIds)if(sets[id])saveSetDb(sets[id]);
    if(!sets[S.set])S.set=BUILT.id;
    $('ytUrl').value=S.yt[S.set]||'';
    persist();renderAll(false);
  }catch(e){}
})();
}
