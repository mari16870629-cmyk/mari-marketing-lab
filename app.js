'use strict';

const TABS=['日報','競合研究','実践','発信アイデア'];
const STATE='学習記録';
const STATE_HEADERS=['日時','記録ID','種類','値','操作ID'];
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=value=>String(value??'').normalize('NFKC').toLowerCase().trim();
const dateOf=r=>String(r['日付']||r['観測日']||r['研究日']||'').replace(/\//g,'-').replace(/-(\d)(?=-|$)/g,'-0$1');
const category=r=>r['カテゴリー']||({'ポジショニング':'差別化','Jobs to Be Done':'顧客理解'}[r['マーケティング原理']])||r['マーケティング原理']||'未分類';
const key=(type,r)=>JSON.stringify([type,dateOf(r),r['テーマ']||r['アクション']||r['原投稿URL']||r['発信者']||'']);
const emptyDB=()=>Object.fromEntries(TABS.map(t=>[t,[]]));
const storage={get(k,f){try{return JSON.parse(localStorage.getItem(k))??f}catch{return f}},set(k,v){localStorage.setItem(k,JSON.stringify(v))}};
let DB=emptyDB(),states=storage.get('mari-encrypted-learning-v1',{});
let tab='日報',mode='all',busy=false,installPrompt;
let connected=false,activeDetail=null,syncQueue=Promise.resolve();
const fields=['q','from','to','theme','category','author','media'];
function notice(message=''){$('message').hidden=!message;$('message').textContent=message}
function persist(){storage.set('mari-encrypted-learning-v1',states)}
function records(t){return [...(DB[t]||[])].sort((a,b)=>dateOf(b).localeCompare(dateOf(a)))}
function state(t,r){return states[key(t,r)]||{}}
function link(v){try{const u=new URL(v);if(['https:','http:'].includes(u.protocol))return '<a href="'+esc(u.href)+'" target="_blank" rel="noopener noreferrer">原投稿・資料を開く</a>'}catch{}return esc(v)}
function details(r){return '<dl>'+Object.entries(r).filter(([k,v])=>k&&v!==''&&v!=null).map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+link(v)+'</dd>').join('')+'</dl>'}
function detailFields(t,r){
  if(t==='日報')return {...r,'カテゴリー':category(r),'参考資料・原投稿URL':r['参考資料・原投稿URL']||r['参考資料URL']||'未記録（関連する競合研究も参照）'};
  if(t==='競合研究')return {...r,...Object.fromEntries(['反応が生まれる理由','再現可能なマーケティング技術','自分のビジネスへの応用','確認済みの事実','分析仮説'].map(k=>[k,r[k]||'未記録']))};
  return r;
}
function related(r){return (DB['競合研究']||[]).filter(x=>dateOf(x)===dateOf(r))}
function match(t,r){
  const assoc=t==='日報'?related(r):[],text=norm([...Object.values(r),...assoc.flatMap(Object.values),category(r)].join(' '));
  const selected=$('category').value,d=dateOf(r);
  return norm($('q').value).split(/\s+/).every(w=>text.includes(w)) &&
    (!$('from').value||d>=$('from').value)&&(!$('to').value||d<=$('to').value)&&
    (!norm($('theme').value)||norm(r['テーマ']||r['マーケティング原理']||'').includes(norm($('theme').value)))&&
    (!selected||selected===category(r))&&
    (!norm($('author').value)||norm([r['発信者'],...assoc.map(x=>x['発信者'])].join(' ')).includes(norm($('author').value)))&&
    (!$('media').value||[r['媒体'],...assoc.map(x=>x['媒体'])].includes($('media').value))&&
    (t!=='日報'||mode==='all'||(mode==='unread'?!state(t,r).read:state(t,r).favorite));
}
function isConfirmed(r){
  return /^(原投稿確認済み|正式分析済み)$/.test(r['検証状態']||'')&&!!r['原投稿URL']&&!/未視聴|未確認|検索説明欄のみ/.test(r['確認範囲']||'');
}
function label(t,r){
  if(t==='競合研究')return isConfirmed(r)?'原投稿確認済み':'正式分析外・要確認';
  if(t==='日報')return r['調査状況']||'調査状況未記入';
  if(t==='実践')return state(t,r).practice?.status||r['状態']||'未実施';
  return r['状態']||'';
}
function title(t,r){return r['テーマ']||r['発信者']||r['アクション']||r['フック・タイトル']||'記録'}
function controls(t,r,i){
  const s=state(t,r);
  if(t==='日報')return '<div class="actions"><button data-action="read" data-index="'+i+'">'+(s.read?'✓ 読了済み':'読了にする')+'</button><button data-action="favorite" data-index="'+i+'">'+(s.favorite?'★ お気に入り':'☆ お気に入り')+'</button><button data-action="action" data-index="'+i+'">'+(s.action?'✓ 実践完了':'実践チェック')+'</button></div>';
  if(t==='実践')return '<button data-action="open" data-index="'+i+'">実践を記録</button>';
  return '';
}
let visible=[];
function card(t,r,i){
  const summary=r['3分要約']||r['悩み・欲求']||r['フック・タイトル']||r['検証指標']||'';
  return '<article class="card" data-card="'+i+'"><div class="topline"><span class="date">'+esc(dateOf(r)+(t==='日報'?' · '+category(r):t==='競合研究'?' · '+(r['媒体']||''):''))+'</span><span class="pill">'+esc(label(t,r))+'</span></div><h3><button class="open" data-action="open" data-index="'+i+'">'+esc(title(t,r))+'</button></h3><p>'+esc(summary)+'</p>'+(t==='日報'&&r['最重要アクション']?'<div class="action"><strong>今日の行動</strong><br>'+esc(r['最重要アクション'])+'</div>':'')+controls(t,r,i)+'</article>';
}
function render(){
  const reports=records('日報'),done=reports.filter(r=>state('日報',r).read).length;
  $('count').textContent=reports.length+'件の研究ログ';$('progress').textContent='読了 '+done+'件 / '+reports.length+'件　・　未読 '+(reports.length-done)+'件';
  $('bar').style.width=(reports.length?done/reports.length*100:0)+'%';
  $('filters').hidden=tab!=='日報';$('chips').hidden=tab!=='日報'&&tab!=='講義';
  const cats=[...new Set(reports.map(category))].sort(),current=$('category').value;
  $('category').innerHTML='<option value="">すべて</option>'+cats.map(c=>'<option>'+esc(c)+'</option>').join('');
  if(cats.includes(current))$('category').value=current;
  $('chips').innerHTML=['',...cats].map(c=>'<button data-category="'+esc(c)+'" class="'+(c===$('category').value?'active':'')+'">'+esc(c||'全カテゴリー')+'</button>').join('');
  visible=records(tab==='講義'?'日報':tab).filter(r=>match(tab==='講義'?'日報':tab,r));
  if(tab==='講義'){
    const groups=Object.groupBy?Object.groupBy(visible,r=>r['マーケティング原理']||'未分類'):visible.reduce((g,r)=>{(g[r['マーケティング原理']||'未分類']??=[]).push(r);return g},{});
    $('items').innerHTML=Object.entries(groups).map(([principle,rows])=>'<article class="card"><h3>'+esc(principle)+'</h3><p>'+rows.length+'件の研究日報</p>'+rows.map(r=>'<button class="open" data-action="open" data-index="'+visible.indexOf(r)+'">'+esc(dateOf(r)+'　'+r['テーマ'])+'</button>').join('')+'</article>').join('');
  }else $('items').innerHTML=visible.map((r,i)=>card(tab,r,i)).join('');
  if(!visible.length)$('items').innerHTML='<div class="empty">該当する記録はありません。'+(!reports.length?' 専用鍵を登録するか、「更新」を押してください。':'')+'</div>';
}
function openDetail(t,r){
  activeDetail={t,r};let html='<div class="date">'+esc(dateOf(r))+'</div><h2>'+esc(title(t,r))+'</h2><p class="pill">'+esc(label(t,r))+'</p>'+details(detailFields(t,r));
  if(t==='日報'){
    html+='<h3>関連する競合研究</h3>'+related(r).map(x=>'<p>'+esc(x['発信者']+'（'+label('競合研究',x)+'）')+'　'+link(x['原投稿URL'])+'</p>').join('');
    html+=controls(t,r,-1);
  }
  if(t==='実践'){
    const p=state(t,r).practice||{},status=p.status||r['状態'];
    html+='<form id="practiceForm"><label>実践日<input name="date" type="date" required value="'+esc(p.date||dateOf(r))+'"></label><label>状態<select name="status">'+['未実施','実施中','完了'].map(s=>'<option '+(status===s?'selected':'')+'>'+s+'</option>').join('')+'</select></label><label>検証指標<input name="metric" value="'+esc(p.metric??r['検証指標'])+'"></label><label>実測結果<textarea name="result">'+esc(p.result??r['実測結果'])+'</textarea></label><label>改善点<textarea name="improvement">'+esc(p.improvement??r['次の改善'])+'</textarea></label><button class="primary">保存する</button></form>';
  }
  $('detailBody').innerHTML=html;if(!$('detail').open)$('detail').showModal();
  if($('practiceForm'))$('practiceForm').onsubmit=async e=>{e.preventDefault();await update(t,r,'practice',Object.fromEntries(new FormData(e.target)));$('detail').close()};
}
async function update(t,r,kind,value){
  const id=key(t,r);
  (states[id]??={})[kind]=value;
  try{persist();render();notice('この端末に学習記録を保存しました。');}catch(e){notice('学習記録の保存に失敗しました。 '+e.message)}
}
function act(e){
  const b=e.target.closest('[data-action]');if(!b){const card=e.target.closest('[data-card]');if(card&&!e.target.closest('a,button,input,select,textarea'))openDetail(tab,visible[Number(card.dataset.card)]);return}
  const i=Number(b.dataset.index),t=i===-1?activeDetail.t:tab==='講義'?'日報':tab,r=i===-1?activeDetail.r:visible[i];if(!r)return;
  if(b.dataset.action==='open')openDetail(t,r);else{const kind=b.dataset.action;update(t,r,kind,!state(t,r)[kind]);if(i===-1)openDetail(t,r)}
}
const b64=encoded=>Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
const utf8=new TextEncoder();
let keyJwk=storage.get('mari-private-key-v1',null),privateKey=null;
async function publicJson(path){
  const response=await fetch(path,{cache:'no-store'});
  if(!response.ok)throw Error('研究データの取得に失敗しました（'+response.status+'）');
  return response.json();
}
async function loadKey(jwk){
  const publicKey=await publicJson('./public-key.json');
  if(!jwk||jwk.kty!=='RSA'||!jwk.d||jwk.n!==publicKey.n||jwk.e!==publicKey.e)throw Error('この研究室専用の鍵ファイルではありません。');
  return crypto.subtle.importKey('jwk',jwk,{name:'RSA-OAEP',hash:'SHA-256'},false,['decrypt']);
}
async function decrypt(entry){
  const raw=await crypto.subtle.decrypt({name:'RSA-OAEP'},privateKey,b64(entry.key));
  const aes=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
  const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:b64(entry.iv),additionalData:utf8.encode(entry.date)},aes,b64(entry.ciphertext));
  const data=JSON.parse(new TextDecoder().decode(clear));
  if(!TABS.every(t=>Array.isArray(data[t])))throw Error('日報の形式が不正です。');
  return data;
}
async function refresh(){
  if(busy)return;
  if(!keyJwk){notice('最初に「専用鍵を登録」を押して、専用鍵ファイルを選んでください。');return}
  busy=true;$('refresh').disabled=true;$('connection').textContent='研究日報を読み込み中…';
  try{
    privateKey??=await loadKey(keyJwk);
    const archive=await publicJson('./research-data.json');
    if(archive.version!==1||!Array.isArray(archive.entries))throw Error('研究日報のファイル形式が不正です。');
    const fresh=emptyDB(),seen=new Set();
    for(const entry of archive.entries){
      if(seen.has(entry.date))continue;
      seen.add(entry.date);
      const report=await decrypt(entry);
      for(const t of TABS)fresh[t].push(...report[t]);
    }
    DB=fresh;render();$('connection').textContent='最新の日報を表示中';notice('');
  }catch(e){$('connection').textContent='読み込みエラー';notice('日報を読み込めませんでした。鍵と通信を確認して更新してください。 '+e.message);}
  finally{busy=false;$('refresh').disabled=false}
}
$('items').addEventListener('click',act);$('detailBody').addEventListener('click',act);$('close').onclick=()=>$('detail').close();
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;mode='all';document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('active',x.dataset.mode===mode));document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===b));render()});
fields.forEach(id=>$(id).addEventListener('input',render));
$('reset').onclick=()=>{fields.forEach(id=>$(id).value='');render()};
$('chips').onclick=e=>{const b=e.target.closest('[data-category]');if(b){$('category').value=b.dataset.category;render()}};
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('active',x===b));render()});
$('unlock').onclick=()=>{$('keyFile').click()};
$('keyFile').onchange=async e=>{
  try{
    const file=e.target.files[0];if(!file)return;
    const value=JSON.parse(await file.text());
    const imported=await loadKey(value.privateKey);
    storage.set('mari-private-key-v1',value.privateKey);
    keyJwk=value.privateKey;privateKey=imported;
    notice('専用鍵を登録しました。');await refresh();
  }catch(error){notice('鍵を登録できませんでした。 '+error.message);}
};
$('refresh').onclick=refresh;
$('export').onclick=()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,states},null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='mari-learning-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
$('restore').onchange=async e=>{
  try{
    const file=e.target.files[0];if(!file)return;const data=JSON.parse(await file.text());
    if(data.version!==1||!data.states||typeof data.states!=='object'||Array.isArray(data.states))throw Error('学習記録バックアップ形式を確認してください。');
    if(!confirm('この端末の学習記録をバックアップ内容で置き換えますか？'))return;
    states=data.states;persist();render();notice('学習記録を復元しました。');
  }catch(error){notice('復元できませんでした。 '+error.message);}
};
$('clear').onclick=()=>{if(confirm('この端末の専用鍵と学習記録を消去しますか？')){localStorage.removeItem('mari-private-key-v1');localStorage.removeItem('mari-encrypted-learning-v1');location.reload()}};
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false});
$('install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('install').hidden=true}};
if('serviceWorker'in navigator&&location.protocol==='https:')navigator.serviceWorker.register('./sw.js').catch(()=>{});
render();
if(keyJwk)refresh();
