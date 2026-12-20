'use strict';
let SHEET='';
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
let DB=storage.get('mari-db',emptyDB()),states=storage.get('mari-state',{}),pending=storage.get('mari-pending',[]);
let tab='日報',mode='all',token='',clientId=storage.get('mari-client',''),busy=false,installPrompt;
SHEET=storage.get('mari-sheet','');
let connected=false,activeDetail=null,syncQueue=Promise.resolve();
const fields=['q','from','to','theme','category','author','media'];
function notice(message=''){$('message').hidden=!message;$('message').textContent=message}
function persist(){storage.set('mari-db',DB);storage.set('mari-state',states);storage.set('mari-pending',pending)}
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
  if(!visible.length)$('items').innerHTML='<div class="empty">該当する記録はありません。'+(!reports.length?' Google接続またはバックアップの読み込みを行ってください。':'')+'</div>';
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
  const id=key(t,r),event=[new Date().toISOString(),id,kind,JSON.stringify(value),crypto.randomUUID()];
  (states[id]??={})[kind]=value;pending.push(event);
  try{persist();render();if(connected)await queueFlush();else notice('端末に保存しました。Google接続時に同期します。')}catch(e){notice('保存または同期に失敗しました。再試行してください。 '+e.message)}
}
function act(e){
  const b=e.target.closest('[data-action]');if(!b){const card=e.target.closest('[data-card]');if(card&&!e.target.closest('a,button,input,select,textarea'))openDetail(tab,visible[Number(card.dataset.card)]);return}
  const i=Number(b.dataset.index),t=i===-1?activeDetail.t:tab==='講義'?'日報':tab,r=i===-1?activeDetail.r:visible[i];if(!r)return;
  if(b.dataset.action==='open')openDetail(t,r);else{const kind=b.dataset.action;update(t,r,kind,!state(t,r)[kind]);if(i===-1)openDetail(t,r)}
}
function rowsToObjects(rows){const [headers=[],...rest]=rows||[];return rest.filter(row=>row.some(Boolean)).map(row=>Object.fromEntries(headers.filter(Boolean).map(h=>[h,row[headers.indexOf(h)]??''])))}
function applyEvents(rows){
  states={};for(const row of [...rows,...pending]){try{if(row.length>=5)(states[row[1]]??={})[row[2]]=JSON.parse(row[3])}catch{}}
}
async function api(path='',options={}){
  const res=await fetch('https://sheets.googleapis.com/v4/spreadsheets/'+SHEET+path,{...options,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}});
  const body=await res.json();if(!res.ok){if(res.status===401){connected=false;token='';$('connection').textContent='再接続してください'}throw Error(body.error?.message||'Googleエラー '+res.status)}return body;
}
async function values(name){return (await api('/values/'+encodeURIComponent("'"+name+"'")+'?valueRenderOption=FORMATTED_VALUE')).values||[]}
async function ensureState(){
  const {sheets=[]}=await api('?fields=sheets(properties(title))');
  if(!sheets.some(s=>s.properties.title===STATE)){
    try{await api(':batchUpdate',{method:'POST',body:JSON.stringify({requests:[{addSheet:{properties:{title:STATE,gridProperties:{frozenRowCount:1}}}}]})})}catch(e){const retry=await api('?fields=sheets(properties(title))');if(!retry.sheets.some(s=>s.properties.title===STATE))throw e}
  }
  const rows=await values(STATE);
  if(!rows.length)await api('/values/'+encodeURIComponent("'"+STATE+"'!A1:E1")+'?valueInputOption=RAW',{method:'PUT',body:JSON.stringify({values:[STATE_HEADERS]})});
  else if(JSON.stringify(rows[0])!==JSON.stringify(STATE_HEADERS))throw Error('学習記録シートの見出しが一致しません。');
}
async function flush(){
  if(!pending.length)return;
  await ensureState();const rows=await values(STATE),known=new Set(rows.slice(1).map(r=>r[4])),batch=pending.filter(r=>!known.has(r[4]));
  if(batch.length)await api('/values/'+encodeURIComponent("'"+STATE+"'!A:E")+':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',{method:'POST',body:JSON.stringify({values:batch})});
  const committed=new Set([...known,...batch.map(r=>r[4])]);pending=pending.filter(r=>!committed.has(r[4]));
  applyEvents((await values(STATE)).slice(1));persist();render();notice('Googleシートに同期しました。');
}
function queueFlush(){
  syncQueue=syncQueue.catch(()=>{}).then(flush);
  return syncQueue;
}
async function refresh(){
  if(!token){notice('Google接続を行ってから更新してください。');return}
  if(busy)return;busy=true;$('connection').textContent='読み込み中…';$('refresh').disabled=true;
  try{const result=await Promise.all(TABS.map(values));DB=Object.fromEntries(TABS.map((t,i)=>[t,rowsToObjects(result[i])]));
    const meta=await api('?fields=sheets(properties(title))');const hasState=meta.sheets.some(s=>s.properties.title===STATE);
    applyEvents(hasState?(await values(STATE)).slice(1):[]);connected=true;await queueFlush();persist();render();$('connection').textContent='Googleシート接続済み';notice('最新の研究データを読み込みました。');
  }catch(e){notice('更新できませんでした。保存済みデータを表示します。 '+e.message);$('connection').textContent='更新エラー';}finally{busy=false;$('refresh').disabled=false}
}
function connect(){
  if(!clientId||!SHEET){notice('Google接続には研究シートURLとクライアントIDの設定が必要です。下の「データの登録・設定」を開いてください。');return}
  const request=()=>google.accounts.oauth2.initTokenClient({client_id:clientId,scope:'https://www.googleapis.com/auth/spreadsheets',callback:async r=>{if(r.error){notice('Google認証エラー '+r.error);return}token=r.access_token;await refresh()},error_callback:e=>notice('Google認証を完了できませんでした。 '+e.type)}).requestAccessToken({prompt:''});
  if(window.google?.accounts?.oauth2)request();else notice('認証の準備中です。Google接続ボタンをもう一度押してください。');
}
function loadIdentity(){if(!clientId||document.querySelector('#gis'))return;const script=document.createElement('script');script.id='gis';script.src='https://accounts.google.com/gsi/client';script.async=true;script.onerror=()=>notice('Google認証の読み込みに失敗しました。');document.head.append(script)}
$('items').addEventListener('click',act);$('detailBody').addEventListener('click',act);$('close').onclick=()=>$('detail').close();
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;mode='all';document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('active',x.dataset.mode===mode));document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===b));render()});
fields.forEach(id=>$(id).addEventListener('input',render));
$('reset').onclick=()=>{fields.forEach(id=>$(id).value='');render()};
$('chips').onclick=e=>{const b=e.target.closest('[data-category]');if(b){$('category').value=b.dataset.category;render()}};
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('active',x===b));render()});
function showSheetLink(){const link=$('sheetLink');link.hidden=!SHEET;if(SHEET)link.href='https://docs.google.com/spreadsheets/d/'+SHEET+'/edit'}
$('client').value=clientId;
$('sheet').value=SHEET?'https://docs.google.com/spreadsheets/d/'+SHEET+'/edit':'';
showSheetLink();
$('saveClient').onclick=()=>{
  const match=$('sheet').value.trim().match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]+)(?:\/|$)/);
  const nextClient=$('client').value.trim();
  if(!match||!/^[A-Za-z0-9_.-]+\.apps\.googleusercontent\.com$/.test(nextClient)){notice('研究シートURLとGoogleクライアントIDを確認してください。');return}
  if(SHEET&&SHEET!==match[1]){notice('別のシートに接続する場合は、端末データのバックアップと消去を先に行ってください。');return}
  SHEET=match[1];clientId=nextClient;token='';connected=false;
  storage.set('mari-sheet',SHEET);storage.set('mari-client',clientId);
  showSheetLink();loadIdentity();notice('接続設定を保存しました。');
};
$('connect').onclick=connect;$('refresh').onclick=refresh;
$('import').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;const data=JSON.parse(await file.text()),source=data.DB||data;
  if(!TABS.every(t=>Array.isArray(source[t])&&source[t].every(r=>r&&typeof r==='object'&&!Array.isArray(r))))throw Error('4つのシートのJSON形式を確認してください。');
  DB=source;persist();render();notice('端末にバックアップを読み込みました。')}catch(err){notice('読み込めませんでした。 '+err.message)}};
$('export').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify({DB},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='mari-research-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
$('clear').onclick=()=>{if(confirm('この端末に保存した研究データと未同期の学習記録を消去しますか？')){['mari-db','mari-state','mari-pending','mari-client','mari-sheet'].forEach(k=>localStorage.removeItem(k));location.reload()}};
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false});
$('install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('install').hidden=true}};
if('serviceWorker'in navigator&&['https:','http:'].includes(location.protocol))navigator.serviceWorker.register('./sw.js').catch(()=>{});
loadIdentity();render();if(records('日報').length)$('connection').textContent='端末の保存データ';

