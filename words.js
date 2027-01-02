/* Cuts subtitles into words with kuromoji and times each word. app.js runs it as a worker, because loading the dictionary takes a second or two.
   In:  {lines: [{s, e, x}], heard}. heard is [[seconds, text], …] from YouTube's auto-generated subtitles, or empty.
   Out: for each line, its words {x: text, t: when it starts, b: dictionary form, c: 1 if it has a meaning of its own, f: [[text, reading], …]}. */
const JA=/[ぁ-ゖァ-ヺ\u3400-\u9fff々]/,KANJI=/[\u3400-\u9fff々〆]/,LETTER=/[\p{L}\p{N}ー々]/u;
const hira=t=>t.replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96));

/* kuromoji cuts 食べていた into 食べ, て, い and た. Endings go back to their verb, and する to its noun. */
function cut(tokens){
  const out=[];let w=null,verb=false,noun=false;
  for(const k of tokens){
    const x=k.surface_form,p=k.pos,d=k.pos_detail_1,f=[x,KANJI.test(x)&&k.reading&&k.reading!=='*'?x==='日本'?'にほん':hira(k.reading):'']; /* kuromoji says にっぽん */
    const ending=verb&&(p==='助動詞'||(p==='動詞'&&/^(接尾|非自立)$/.test(d))||(p==='形容詞'&&d==='非自立')||(p==='助詞'&&/^(て|で|ちゃ|じゃ|ば|たり|だり|ながら)$/.test(x))||(p==='名詞'&&k.pos_detail_2==='助動詞語幹'));
    const suru=noun&&p==='動詞'&&k.basic_form==='する';
    if(ending||suru){w.x+=x;w.f.push(f);verb=true;noun=false;continue}
    verb=/^(動詞|形容詞)$/.test(p);noun=p==='名詞'&&d==='サ変接続'&&JA.test(x);
    const own=verb||/^(副詞|連体詞|接続詞|感動詞)$/.test(p)||(p==='名詞'&&!/^(非自立|数|接尾|特殊)$/.test(d));
    w={x,b:k.basic_form&&k.basic_form!=='*'?k.basic_form:x,c:own&&JA.test(x)?1:0,f:[f]};out.push(w);
  }
  return out;
}
/* The letters of the auto-generated subtitles, each with its time. Some videos only have whole sentences, so about five letters a second. */
function letters(heard){
  const out=[];
  heard.forEach(([t,x],i)=>{const L=[...hira(x)].filter(c=>LETTER.test(c)),end=Math.min(heard[i+1]?.[0]??Infinity,t+.2*L.length);L.forEach((c,k)=>out.push([c,t+(end-t)*k/L.length]))});
  return out;
}
/* Sets when each word starts. Where the line and what YouTube heard have the same letters, those give the time; between them, and without them,
   the time is spread by the number of letters. */
function time(l,words,all){
  const text=[],at=words.map(w=>{const n=text.length;text.push(...[...hira(w.x)].filter(c=>LETTER.test(c)));return n}),n=text.length;
  const near=all.filter(([,t])=>t>=l.s-.7&&t<=l.e+.7),m=near.length,same=Array.from({length:n+1},()=>new Uint16Array(m+1)),fix=[[0,l.s]];
  for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)same[i][j]=text[i]===near[j][0]?same[i+1][j+1]+1:Math.max(same[i+1][j],same[i][j+1]);
  /* Fewer matches than this are chance. */
  if(same[0][0]>=Math.max(2,n*.4))for(let i=0,j=0;i<n&&j<m;)if(text[i]===near[j][0]&&same[i][j]===same[i+1][j+1]+1){if(i)fix.push([i,Math.max(l.s,Math.min(l.e,near[j][1]))]);i++;j++}else if(same[i+1][j]>=same[i][j+1])i++;else j++;
  const [i0,t0]=fix.at(-1);fix.push([n,fix.length>1?Math.min(l.e,t0+.3*(n-i0)):l.e]);
  words.forEach((w,i)=>{const k=Math.max(1,fix.findIndex(f=>f[0]>=at[i])),[a,s]=fix[k-1],[b,e]=fix[k];w.t=+(b>a?s+(e-s)*(at[i]-a)/(b-a):s).toFixed(2)});
  return words;
}
const all=(tokenizer,{lines,heard})=>{const L=letters(heard);return lines.map(l=>time(l,cut(tokenizer.tokenize(l.x)),L))};

if(typeof importScripts==='function'){
  importScripts('kuromoji/kuromoji.js');
  onmessage=({data})=>kuromoji.builder({dicPath:'/kuromoji/'}).build((err,t)=>{if(err)throw err;postMessage(all(t,data))});
}else module.exports={all};
