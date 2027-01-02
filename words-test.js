/* node words-test.js checks words.js. */
/* kuromoji's browser version reads its dictionary this way. */
globalThis.XMLHttpRequest=class{open(m,url){this.url=url}send(){const b=require('fs').readFileSync(this.url);this.status=200;this.response=b.buffer.slice(b.byteOffset,b.byteOffset+b.length);this.onload()}};
const assert=require('assert'),{all}=require('./words.js'),kuromoji=require('./kuromoji/kuromoji.js');
kuromoji.builder({dicPath:'kuromoji/'}).build((err,t)=>{
  assert.ifError(err);
  const one=(x,heard=[],s=0,e=4)=>all(t,{lines:[{s,e,x}],heard})[0],list=x=>one(x).map(w=>w.x).join('|');
  assert.equal(list('昨日は寿司を食べていました。'),'昨日|は|寿司|を|食べていました|。');
  assert.equal(list('日本語を勉強しています'),'日本語|を|勉強しています');
  assert.equal(list('学生です'),'学生|です');
  const w=one('昨日は寿司を食べていました。');
  assert.equal(w[4].b,'食べる');assert.deepEqual(w[4].f[0],['食べ','たべ']);assert.deepEqual(w.map(x=>x.c),[1,0,1,0,1,0]);
  assert.equal(one('日本は')[0].f[0][1],'にほん');
  /* No letter may get lost, or a tap would look up the wrong word. */
  for(const x of ['「えっ!?」\n\u3000ＡＢＣ 123、𠮟る😀 ｶﾀｶﾅ…','はい','♪','（田中） 行くぞ。\nもう'])assert.equal(one(x).map(w=>w.x).join(''),x);
  /* By letters: 寿司 comes after 3 of 13. */
  assert.deepEqual([w[0].t,w[2].t],[0,.92]);
  /* By what was heard: a pause before 食べて. Something else that was heard changes nothing. */
  const h=one('昨日は寿司を食べた',[[.2,'昨日'],[.8,'は'],[1,'寿司'],[1.5,'を'],[3,'食べた']]);
  assert.equal(h.find(x=>x.x==='食べた').t,3);assert.equal(h.find(x=>x.x==='寿司').t,1);
  assert.deepEqual(one('昨日は寿司',[[1,'ラーメン']]).map(x=>x.t),one('昨日は寿司').map(x=>x.t));
  /* A whole sentence without times of its own, then a long pause. */
  assert.equal(one('昨日は寿司',[[1,'昨日は寿司'],[9,'え']])[2].t,1.6);
  /* Whisper cuts Japanese anywhere, also inside a word, and some pieces have no time of their own. */
  const p=one('昨日は寿司を食べた',[[.2,'昨'],[.4,'日は'],[1,'寿'],[1,'司を'],[3,'食'],[3.2,'べた']]);
  assert.equal(p.find(x=>x.x==='食べた').t,3);for(let i=1;i<p.length;i++)assert(p[i].t>=p[i-1].t);
  for(let i=1;i<h.length;i++)assert(h[i].t>=h[i-1].t);
  console.log('ok',process.argv[2]?JSON.stringify(one(process.argv[2])):'');
});
