const thaiStocks = [
  ['PTT','ปตท.','พลังงาน'],['AOT','ท่าอากาศยานไทย','ขนส่ง'],['CPALL','ซีพี ออลล์','ค้าปลีก'],['DELTA','เดลต้า อีเลคโทรนิคส์','เทคโนโลยี'],['ADVANC','แอดวานซ์ อินโฟร์ฯ','สื่อสาร'],['GULF','กัลฟ์ เอ็นเนอร์จีฯ','พลังงาน'],['KBANK','ธนาคารกสิกรไทย','ธนาคาร'],['SCB','เอสซีบี เอกซ์','ธนาคาร'],['BDMS','กรุงเทพดุสิตเวชการ','การแพทย์'],['TRUE','ทรู คอร์ปอเรชั่น','สื่อสาร'],['CRC','เซ็นทรัล รีเทล','ค้าปลีก'],['PTTEP','ปตท.สำรวจและผลิต','พลังงาน'],['BBL','ธนาคารกรุงเทพ','ธนาคาร'],['KTB','ธนาคารกรุงไทย','ธนาคาร'],['OR','ปตท. น้ำมันและการค้าปลีก','พลังงาน']
];
const usStocks = [
  ['NVDA','NVIDIA','Technology'],['AAPL','Apple','Technology'],['MSFT','Microsoft','Technology'],['AMZN','Amazon','Consumer'],['GOOGL','Alphabet','Technology'],['META','Meta Platforms','Technology'],['TSLA','Tesla','Automotive'],['AVGO','Broadcom','Technology'],['LLY','Eli Lilly','Healthcare'],['JPM','JPMorgan Chase','Finance'],['V','Visa','Finance'],['WMT','Walmart','Retail'],['COST','Costco','Retail'],['NFLX','Netflix','Media'],['AMD','Advanced Micro Devices','Technology']
];
let cryptoAssets = [];
let selectedMarket = 'All';
let historyPending = false;
const stored = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
let watchlist = new Set(stored('ms-watchlist', []));
let page = 1;
const pageSize = 25;
const assetKey = a => `${a.market}:${a.symbol}`;
const money = (n, currency='USD') => new Intl.NumberFormat('en-US',{style:'currency',currency,minimumFractionDigits:n<1?4:2,maximumFractionDigits:n<1?6:2}).format(n);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function makeStock(items, market) { return items.map(([symbol,name,sector])=>({symbol,name,sector,market,price:null,change:null,trend:'รอข้อมูล',signal:'รายการติดตาม'})); }
let stocks=[...makeStock(thaiStocks,'Thai'),...makeStock(usStocks,'US')];
function scoreCellHtml(asset) {
  const score = Number.isFinite(asset.score) ? Math.round(asset.score) : 0;
  const tier = score >= 60 ? 'high' : score >= 40 ? 'strong' : score >= 20 ? 'mid' : score > 0 ? 'low' : 'zero';
  const label = score >= 60 ? 'เด่นมาก' : score >= 40 ? 'น่าจับตา' : score >= 20 ? 'ปานกลาง' : score > 0 ? 'เริ่มต้น' : '—';
  const pct = Math.min(100, Math.max(0, score));
  const earlyTag = asset.earlyCycle && Number.isFinite(asset.earlyScore) && asset.earlyScore > 0
    ? `<span class="score-early" title="คะแนน Early-Cycle">Early ${Math.round(asset.earlyScore)}</span>`
    : '';
  return `<td class="align-right score-cell"><div class="score-box score-${tier}" title="คะแนนสัญญาณ ${score} คะแนน (${label})"><div class="score-head"><b class="score-val">${score}</b><span class="score-unit">pts</span></div><div class="score-meter"><div class="score-meter-fill" style="width:${pct}%"></div></div><span class="score-tier">${label}</span>${earlyTag}</div></td>`;
}
function row(asset) {
  const crypto=asset.market==='Crypto', type=asset.market.toLowerCase(), symbol=asset.symbol;
  const logo=crypto?(symbol.slice(0,1)):asset.market==='Thai'?'฿':symbol.slice(0,1);
  const price=asset.price!==null&&Number.isFinite(asset.price)?money(asset.price,asset.currency||(asset.market==='Thai'?'THB':'USD')):'—';
  const isUp=asset.change!==null&&asset.change>=0;
  const changeText=!Number.isFinite(asset.change)?'—':`${isUp?'+':''}${asset.change.toFixed(2)}%`;
  const badge=asset.market==='Thai'?'SET':asset.market==='US'?'US STOCK':'CRYPTO';
  const signals=(asset.signals||[]).filter(s=>!['relative-strength','liquidity','strong-close'].includes(s.type)||qualityFresh(asset));
  const customCash=document.querySelector('#liquidity-min')?.value;
  if(customCash!==undefined&&customCash!==''&&qualityFresh(asset)&&Number.isFinite(asset.avgTurnover20)&&['THB','USD','USDT'].includes(asset.liquidityCurrency)&&asset.avgTurnover20>=Number(customCash)*1000000){
    for(let i=signals.length-1;i>=0;i--)if(signals[i].type==='liquidity')signals.splice(i,1);
    signals.push({type:'liquidity',label:`Liquidity ≥${Number(customCash)}M ${asset.liquidityCurrency}`,description:'ผ่านมูลค่าเฉลี่ย 20 แท่งปิดขั้นต่ำที่กำหนดเอง'});
  }
  const rsiText=Number.isFinite(asset.rsi)?asset.rsi.toFixed(1):'—';
  const rsiClass=asset.rsi>=70?'rsi-hot':asset.rsi>=55?'rsi-strong':Number.isFinite(asset.rsi)&&asset.rsi<30?'rsi-low':'';
  const badges=signals.length?signals.map(s=>`<span class="signal-badge ${s.type}" title="${esc(s.description)}">${s.type==='breakout'?'↗ ':s.type==='volume'?'▴ ':s.type==='macd'?'✦ ':s.type==='rsi-high'?'! ':''}${esc(s.label)}</span>`).join(' '):`<span class="signal-empty">${crypto?(asset.historyUnavailable?'ข้อมูลกราฟไม่พร้อม':historyPending?'กำลังวิเคราะห์':'ยังไม่พบสัญญาณ'):asset.hasMarketData?'ยังไม่พบสัญญาณ':'รอข้อมูลตลาด'}</span>`;
  const age=asset.priceDate?Math.floor((Date.now()-Date.parse(asset.priceDate))/86400000):null;
  const metadata=asset.priceDate?`<small class="signal-empty" title="${esc(asset.historySource||asset.priceSource||'แท่งปิดรายวัน')}">สัญญาณปิด ${esc(asset.priceDate)}${asset.historyStale||asset.updateError||age>(crypto?1:4)?' · ข้อมูลเก่า/ล่าช้า':''}${Number.isFinite(asset.techPrice)?` · ราคาวิเคราะห์ ${money(asset.techPrice,asset.currency||'USD')}`:''}</small>`:'';
  const quoteTime=new Date(asset.quoteUpdatedAt||asset.quoteAt||'');
  const quoteLabel=(Number.isFinite(quoteTime.getTime())?new Intl.DateTimeFormat('th-TH',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(quoteTime):asset.quoteDate||'')+(asset.quoteStale?' · ราคาล่าช้า':'');
  const rs=n=>Number.isFinite(n)?`${n>=0?'+':''}${n.toFixed(2)} pp`:'—';
  const turnover=Number.isFinite(asset.avgTurnover20)&&asset.liquidityCurrency?`${asset.liquidityBasis?.startsWith('estimated')?'≈':''}${new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2}).format(asset.avgTurnover20)} ${esc(asset.liquidityCurrency)}`:'—';
  const quality=`<small class="signal-empty metric-detail" title="${esc(asset.rsSource||'ข้อมูล benchmark ไม่ครบ')}">RS20 ${rs(asset.relativeStrength20)} · RS60 ${rs(asset.relativeStrength60)} vs ${esc(asset.rsBenchmark||'—')}</small><small class="signal-empty metric-detail" title="${esc(asset.liquidityBasis||'')}">มูลค่าเฉลี่ย20D ${turnover} · ปิดในแท่ง ${Number.isFinite(asset.closeLocation)?(asset.closeLocation*100).toFixed(0)+'%':'—'}</small>`;
  return `<tr><td><div class="asset-cell"><button class="watch-star" data-watch="${esc(assetKey(asset))}" aria-label="ติดตาม ${esc(symbol)}" aria-pressed="${watchlist.has(assetKey(asset))}">${watchlist.has(assetKey(asset))?'★':'☆'}</button><span class="coin-logo ${type}">${esc(logo)}</span><button type="button" class="asset-detail-btn" data-detail="${esc(assetKey(asset))}"><span class="asset-name">${esc(asset.name)}</span><span class="asset-symbol">${esc(symbol)}${asset.sector?` · ${esc(asset.sector)}`:''}</span>${metadata}</button></div></td><td><span class="market-badge ${type}">${badge}</span></td>${scoreCellHtml(asset)}<td class="align-right price">${price}<small class="signal-empty metric-detail">${asset.quoteType==='15m'?'แท่ง 15m · ':crypto?'ราคาอ้างอิง · ':'ปิดรายวัน · '}${esc(quoteLabel)}</small></td><td class="align-right ${asset.change===null?'':isUp?'change-up':'change-down'}">${changeText}</td><td class="align-right ${rsiClass}">${rsiText}</td><td class="signals-cell">${badges}<small class="signal-empty metric-detail">Volume ${Number.isFinite(asset.volumeRatio)?asset.volumeRatio.toFixed(2)+'×':'—'} · ระยะจาก High20 ${Number.isFinite(asset.breakoutDistance)?asset.breakoutDistance.toFixed(2)+'%':'—'} (แท่งปิด)</small>${quality}</td></tr>`;
}
function qualityFresh(a, now=new Date()){
  if(a.historyUnavailable||a.historyStale||a.updateError||!a.priceDate||!a.snapshotAt)return false;
  const snapshotAge=now.getTime()-Date.parse(a.snapshotAt);
  if(!Number.isFinite(snapshotAge)||snapshotAge<0||snapshotAge>3*3600000)return false;
  const zone=a.market==='Thai'?'Asia/Bangkok':a.market==='US'?'America/New_York':'UTC';
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
  const date=new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00Z`);
  const minutes=Number(parts.hour)*60+Number(parts.minute);
  if(a.market==='Crypto'||minutes<(a.market==='Thai'?17*60+15:16*60+30))date.setUTCDate(date.getUTCDate()-1);
  if(a.market!=='Crypto')while([0,6].includes(date.getUTCDay()))date.setUTCDate(date.getUTCDate()-1);
  return a.priceDate===date.toISOString().slice(0,10);
}
function earlyFresh(a, now=new Date()){
  if(!a.earlyCycle||a.quoteStale||!qualityFresh(a,now))return false;
  if(a.market==='Crypto'){const age=now.getTime()-Date.parse(a.quoteUpdatedAt);if(!Number.isFinite(age)||age<0||age>2*3600000)return false;}
  return true;
}
function matchesFilters(a){
  const types=[...document.querySelectorAll('[data-condition]:checked')].map(e=>e.value);
   const customLiquidity=document.querySelector('#liquidity-min').value;
   const checks=types.map(t=>t==='liquidity'&&customLiquidity!==''?qualityFresh(a)&&['THB','USD','USDT'].includes(a.liquidityCurrency)&&Number.isFinite(a.avgTurnover20)&&a.avgTurnover20>=Number(customLiquidity)*1000000:(a.signals||[]).some(s=>s.type===t)&&(!['relative-strength','liquidity','strong-close'].includes(t)||qualityFresh(a)));
   if(types.includes('early-cycle')&&!earlyFresh(a))return false;
  const mode=document.querySelector('#filter-mode').value;
  if(checks.length && !(mode==='and'?checks.every(Boolean):checks.some(Boolean)))return false;
  for(const [id,field,op] of [['rsi-min','rsi','min'],['rsi-max','rsi','max'],['volume-min','volumeRatio','min'],['score-min','score','min']]){
    const raw=document.querySelector('#'+id).value;
    if(raw!==''&&(!Number.isFinite(a[field])||(op==='min'?a[field]<Number(raw):a[field]>Number(raw))))return false;
  }
  const rsMin=document.querySelector('#rs-min').value;
  if(rsMin!==''){const field=document.querySelector('#rs-period').value==='60'?'relativeStrength60':'relativeStrength20';if(!qualityFresh(a)||!Number.isFinite(a[field])||a[field]<Number(rsMin))return false;}
  const cashMin=document.querySelector('#liquidity-min').value;
  if(cashMin!==''&&(!Number.isFinite(Number(cashMin))||Number(cashMin)<0||!qualityFresh(a)||!['THB','USD','USDT'].includes(a.liquidityCurrency)||!Number.isFinite(a.avgTurnover20)||a.avgTurnover20<Number(cashMin)*1000000))return false;
  const closeMin=document.querySelector('#close-min').value;
  if(closeMin!==''&&(!qualityFresh(a)||!Number.isFinite(a.closeLocation)||a.closeLocation*100<Number(closeMin)))return false;
  return !document.querySelector('#watch-only').checked||watchlist.has(assetKey(a));
}
function render(){
  const q=document.querySelector('#search').value.trim().toLowerCase();
  const signalFilter=document.querySelector('#signal-filter').value;
  const all=[...cryptoAssets,...stocks];
  const filtered=all.filter(a=>(selectedMarket==='All'||a.market===selectedMarket)&&(!q||`${a.symbol} ${a.name} ${a.sector||''}`.toLowerCase().includes(q))&&(signalFilter==='all'||(a.signals||[]).some(s=>s.type===signalFilter))&&matchesFilters(a));
   const earlyMode=signalFilter==='early-cycle'||[...document.querySelectorAll('[data-condition]:checked')].some(e=>e.value==='early-cycle');
   if(['relative-strength','liquidity','strong-close'].includes(signalFilter))for(let i=filtered.length-1;i>=0;i--)if(!qualityFresh(filtered[i]))filtered.splice(i,1);
   if(earlyMode)for(let i=filtered.length-1;i>=0;i--)if(!earlyFresh(filtered[i]))filtered.splice(i,1);
   filtered.sort((a,b)=>(earlyMode?(b.earlyScore||0)-(a.earlyScore||0):0)||(b.score||0)-(a.score||0)||(b.change??-Infinity)-(a.change??-Infinity));
  const pages=Math.max(1,Math.ceil(filtered.length/pageSize));page=Math.min(page,pages);
  const visible=filtered.slice((page-1)*pageSize,page*pageSize);
  document.querySelector('#asset-rows').innerHTML=visible.length?visible.map(row).join(''):'<tr><td colspan="7" class="loading-row">ไม่พบสินทรัพย์ที่ค้นหา</td></tr>';
  document.querySelector('#asset-count').textContent=all.length.toLocaleString('en-US');
  const usTabCount=document.querySelector('#us-tab-count');if(usTabCount)usTabCount.textContent=stocks.filter(a=>a.market==='US').length;
  const allTabCount=document.querySelector('.tab[data-market="All"] span');if(allTabCount)allTabCount.textContent=all.length;
  const cryptoTabCount=document.querySelector('.tab[data-market="Crypto"] span');if(cryptoTabCount)cryptoTabCount.textContent=cryptoAssets.length;
  document.querySelector('#up-count').textContent=all.filter(a=>a.change>0).length.toLocaleString('en-US');
  document.querySelector('#showing').textContent=`แสดง ${visible.length} จาก ${filtered.length} รายการ`;
  document.querySelector('#page-label').textContent=`หน้า ${page} / ${pages}`;
  document.querySelector('#page-prev').disabled=page===1;
  document.querySelector('#page-next').disabled=page===pages;
  document.querySelectorAll('[data-market]').forEach(el=>el.classList.toggle('active',el.dataset.market===selectedMarket&&el.classList.contains('tab')));
  document.querySelectorAll('.market-link').forEach(el=>el.classList.toggle('selected',el.dataset.market===selectedMarket));
}
async function loadStockSnapshot(){
  const note=document.querySelector('#data-note');
  try{
    const response=await fetch(`data/stocks.json?updated=${Date.now()}`,{cache:'no-store',signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw new Error(`HTTP ${response.status}`);
    const snapshot=await response.json();
    if(!Array.isArray(snapshot.assets)||snapshot.assets.length===0)throw new Error('Empty stock snapshot');
    stocks=snapshot.assets.map(asset=>({...asset,hasMarketData:true,snapshotAt:snapshot.generatedAt,updateError:asset.updateError||(snapshot.keptPreviousSnapshot?snapshot.updateError:undefined)}));
    const generated=snapshot.generatedAt?new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(new Date(snapshot.generatedAt)):'—';
    note.textContent=`หุ้นอัปเดต ${generated} จาก Yahoo Finance · ราคาแท่ง 15m เมื่อมีข้อมูล / ปิดปรับสิทธิ · สัญญาณรายวัน · ล่าช้าหรือใช้ข้อมูลเดิม ${stocks.filter(a=>a.historyStale||a.updateError).length} รายการ`;
    for(const market of ['Thai','US'])globalThis.MarketUpdates?.update(market,snapshot,stocks.filter(a=>a.market===market));
    try{localStorage.setItem('ms-stock-snapshot',JSON.stringify(snapshot));}catch{}
    render();
  }catch(error){
    const cached=stored('ms-stock-snapshot',null);
    if(!stocks.some(a=>a.hasMarketData)&&Array.isArray(cached?.assets)){
      stocks=cached.assets.map(asset=>({...asset,hasMarketData:true,snapshotAt:cached.generatedAt,updateError:'Cached snapshot'}));
      for(const market of ['Thai','US'])globalThis.MarketUpdates?.update(market,cached,stocks.filter(a=>a.market===market));
    }else stocks=stocks.map(a=>({...a,updateError:'Stock refresh failed'}));
    for(const market of ['Thai','US'])globalThis.MarketUpdates?.failed(market);
    note.textContent='อัปเดตหุ้นไม่สำเร็จ · แสดงรายการ/ข้อมูลรอบก่อน ไม่ใช้คัดกรองต้นรอบ';
    render();
  }
}
function ema(values,period){
  if(values.length<period)return [];
  const alpha=2/(period+1), out=Array(values.length).fill(null);
  let seed=values.slice(0,period).reduce((sum,v)=>sum+v,0)/period;
  out[period-1]=seed;
  for(let i=period;i<values.length;i++){seed=values[i]*alpha+seed*(1-alpha);out[i]=seed;}
  return out;
}
function rsiSeries(values,period=14){
  const out=Array(values.length).fill(null);
  if(values.length<=period)return out;
  let gain=0,loss=0;
  for(let i=1;i<=period;i++){const delta=values[i]-values[i-1];gain+=Math.max(delta,0);loss+=Math.max(-delta,0);}
  gain/=period;loss/=period;
  const value=()=>gain===0&&loss===0?50:loss===0?100:100-(100/(1+gain/loss));
  out[period]=value();
  for(let i=period+1;i<values.length;i++){const delta=values[i]-values[i-1];gain=(gain*(period-1)+Math.max(delta,0))/period;loss=(loss*(period-1)+Math.max(-delta,0))/period;out[i]=value();}
  return out;
}
function analyzeHistory(asset,candles){
  if(candles.length<27)return;
  const closes=candles.map(c=>c.close), highs=candles.map(c=>c.high), volumes=candles.map(c=>c.volume);
  const i=closes.length-1, rsi=rsiSeries(closes), fast=ema(closes,12), slow=ema(closes,26);
  const macd=closes.map((_,n)=>fast[n]!==null&&slow[n]!==null?fast[n]-slow[n]:null);
  const macdSignalInput=macd.filter(Number.isFinite), macdSignal=ema(macdSignalInput,9);
  const currentMacdSignal=macdSignal.at(-1), previousMacdSignal=macdSignal.at(-2);
  const currentMacd=macd.at(-1), previousMacd=macd.at(-2);
  const ema20=ema(closes,20).at(-1), ema50=ema(closes,50).at(-1);
  const previous20High=Math.max(...highs.slice(-21,-1));
  const averageVolume=volumes.slice(-21,-1).reduce((a,b)=>a+b,0)/20;
  const volumeRatio=averageVolume?volumes[i]/averageVolume:0;
  asset.rsi=rsi[i];asset.volumeRatio=volumeRatio;asset.signals=[];asset.score=0;
  const add=(type,label,description,score)=>{asset.signals.push({type,label,description});asset.score+=score;};
  if(closes[i]>previous20High){add('breakout','20D Breakout',`ราคาปิด ${money(closes[i])} ทะลุจุดสูงสุด 20 วันก่อนหน้า ${money(previous20High)}`,35);}
  if(asset.rsi>=70){add('rsi-high',`RSI ${asset.rsi.toFixed(0)} · ร้อนแรง`,'RSI มากกว่า 70: โมเมนตัมสูง แต่อาจเข้าเขตซื้อมากเกินไป',0);}
  else if(asset.rsi>=55){add('rsi-momentum',`RSI ${asset.rsi.toFixed(0)} · โมเมนตัม`,'RSI อยู่ระหว่าง 55–70 แสดงโมเมนตัมเชิงบวก',15);}
  else if(asset.rsi<30){add('rsi-low',`RSI ${asset.rsi.toFixed(0)} · Oversold`,'RSI ต่ำกว่า 30 อาจอยู่ในเขตขายมากเกินไป ไม่ใช่สัญญาณซื้อโดยลำพัง',10);}
  if(volumeRatio>=1.5){add('volume',`Volume ${volumeRatio.toFixed(1)}×`,'ปริมาณซื้อขายรายวันมากกว่าค่าเฉลี่ย 20 วันอย่างน้อย 1.5 เท่า',20);}
  if(Number.isFinite(currentMacdSignal)&&Number.isFinite(previousMacdSignal)&&previousMacd<=previousMacdSignal&&currentMacd>currentMacdSignal){add('macd','MACD Golden Cross','เส้น MACD ตัดขึ้นเหนือเส้น Signal',20);}
  if(ema20&&ema50&&closes[i]>ema20&&ema20>ema50){add('trend','ขาขึ้น EMA20/50','ราคายืนเหนือ EMA20 และ EMA20 อยู่เหนือ EMA50',10);}
  asset.techPrice=closes[i];asset.historyUnavailable=false;
  asset.breakoutDistance=(closes[i]/previous20High-1)*100;
}
async function loadCrypto(){
  const count=document.querySelector('#crypto-count');
  const status=document.querySelector('#crypto-data-status');
  status.textContent='กำลังโหลดข้อมูลวิเคราะห์คริปโท...';
  try {
    const response=await fetch(`data/crypto.json?updated=${Date.now()}`,{cache:'no-store',signal:AbortSignal.timeout(20000)});
    if(!response.ok) throw new Error(`HTTP ${response.status}`);
    const snapshot=await response.json();
    if(!Array.isArray(snapshot.assets)||!snapshot.assets.length)throw new Error('Empty crypto snapshot');
    cryptoAssets=snapshot.assets.map(a=>({...a,snapshotAt:snapshot.generatedAt,updateError:a.updateError||a.historyUpdateError||snapshot.updateError}));
    globalThis.MarketUpdates?.update('Crypto',snapshot,cryptoAssets);
    document.querySelector('.status small').textContent=`Crypto: ${snapshot.source} snapshot`;
    count.textContent=cryptoAssets.length;
    const generated=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(new Date(snapshot.generatedAt));
    const analyzed=cryptoAssets.filter(a=>Number.isFinite(a.rsi)).length;
    status.textContent=`Crypto Top ${cryptoAssets.length} ตาม Market Cap (${snapshot.source}) · วิเคราะห์ได้ ${analyzed}/${cryptoAssets.length} · อัปเดต ${generated}${snapshot.updateError?' · ใช้ข้อมูลรอบก่อน':''} · สัญญาณจากแท่งปิดรายวัน; ประวัติ USD/USDT ตามแหล่งข้อมูล`;
    try{localStorage.setItem('ms-crypto-snapshot',JSON.stringify(snapshot));}catch{}
  } catch(error) {
    const cached=stored('ms-crypto-snapshot',null);
    if(!cryptoAssets.length&&Array.isArray(cached?.assets)){cryptoAssets=cached.assets.map(a=>({...a,snapshotAt:cached.generatedAt,updateError:'Cached snapshot'}));globalThis.MarketUpdates?.update('Crypto',cached,cryptoAssets);}
    else cryptoAssets=cryptoAssets.map(a=>({...a,updateError:'Crypto refresh failed'}));
    globalThis.MarketUpdates?.failed('Crypto');
    count.textContent=cryptoAssets.length;
    status.textContent=cryptoAssets.length?'อัปเดตคริปโทไม่สำเร็จ · แสดงข้อมูลที่โหลดสำเร็จครั้งก่อน (ดูวันแท่งปิดรายตัว)':'ยังโหลดข้อมูลคริปโทไม่ได้ กรุณาลองรีเฟรช';
  }
  render();
}
let refreshInFlight=null;
function refreshMarketData(){
  if(refreshInFlight)return refreshInFlight;
  const button=document.querySelector('#refresh');button.disabled=true;
  refreshInFlight=Promise.allSettled([loadCrypto(),loadStockSnapshot(),globalThis.MarketIndices?.load()]).finally(()=>{refreshInFlight=null;button.disabled=false;globalThis.MarketUpdates?.checked();});
  return refreshInFlight;
}
document.querySelector('#today').textContent=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium'}).format(new Date());
document.querySelector('#year').textContent=new Date().getFullYear();
document.querySelector('.tab[data-market="US"]').insertAdjacentHTML('beforeend',' <span id="us-tab-count"></span>');
const brandCore=document.querySelector('.art-core');
if(brandCore){const image=document.createElement('img');image.src='marketscope-icon.png';image.alt='MarketScope';image.className='brand-symbol';image.width=68;image.height=68;brandCore.replaceChildren(image);}
document.querySelectorAll('[data-market]').forEach(el=>el.addEventListener('click',()=>{selectedMarket=el.dataset.market;page=1;render();if(el.classList.contains('market-link'))document.querySelector('#screener').scrollIntoView({behavior:'smooth'});}));
document.querySelector('#search').addEventListener('input',()=>{page=1;render();});
document.querySelector('#signal-filter').addEventListener('change',()=>{page=1;render();});
document.querySelector('#refresh').addEventListener('click',refreshMarketData);
const filters=document.createElement('section');
filters.className='advanced-filters';
filters.innerHTML=`<h3>เงื่อนไขคัดกรอง</h3><div class="filter-grid"><label>รูปแบบ <select id="filter-mode"><option value="and">ตรงทุกข้อ (AND)</option><option value="or">อย่างน้อยหนึ่งข้อ (OR)</option></select></label><label>Preset <select id="preset"><option value="">เลือกชุดเงื่อนไข</option><option value="breakout">Breakout แข็งแรง</option><option value="momentum">โมเมนตัมขาขึ้น</option><option value="oversold">Oversold</option></select></label><label>RSI ต่ำสุด <input id="rsi-min" type="number" min="0" max="100"></label><label>RSI สูงสุด <input id="rsi-max" type="number" min="0" max="100"></label><label>Volume ขั้นต่ำ (×) <input id="volume-min" type="number" min="0" step="0.1"></label><label>คะแนนขั้นต่ำ <input id="score-min" type="number" min="0"></label></div><div class="condition-list">${[['breakout','Breakout 20D'],['rsi-high','RSI ≥70'],['rsi-momentum','RSI 55–70'],['volume','Volume Spike'],['macd','MACD Cross'],['trend','EMA ขาขึ้น'],['rsi-low','Oversold']].map(([v,l])=>`<label><input data-condition type="checkbox" value="${v}"> ${l}</label>`).join('')}</div><div class="filter-actions"><button id="save-filters">บันทึกตัวกรอง</button><button id="reset-filters">ล้างเงื่อนไข</button><label><input id="watch-only" type="checkbox"> เฉพาะ Watchlist</label><button id="export-watch">ส่งออก Watchlist สำหรับ LINE</button><span id="filter-message" role="status"></span></div><small>Watchlist บันทึกในเบราว์เซอร์นี้ · LINE ใช้รายการที่ส่งออกไปตั้งค่าใน GitHub Secrets</small>`;
document.querySelector('.table-wrap').before(filters);
filters.querySelector('.filter-grid').insertAdjacentHTML('beforeend','<label>ช่วง Relative Strength<select id="rs-period"><option value="20">20 แท่งปิด</option><option value="60">60 แท่งปิด</option></select></label><label>RS ขั้นต่ำ (ส่วนต่าง pp)<input id="rs-min" type="number" step="0.1" placeholder="ไม่กรอง"></label><label>มูลค่าเฉลี่ย20D ขั้นต่ำ (ล้าน)<input id="liquidity-min" type="number" min="0" step="0.1" placeholder="หน่วย THB/USD/USDT รายตัว"></label><label>ปิดในแท่งขั้นต่ำ (%)<input id="close-min" type="number" min="0" max="100" step="1" placeholder="เช่น 75"></label>');
filters.querySelector('.condition-list').insertAdjacentHTML('beforeend','<label><input data-condition type="checkbox" value="relative-strength"> RS เหนือตลาด 20+60D</label><label><input data-condition type="checkbox" value="liquidity"> สภาพคล่องผ่านเกณฑ์</label><label><input data-condition type="checkbox" value="strong-close"> Strong Close</label>');
document.querySelector('#preset').insertAdjacentHTML('beforeend','<option value="leaders">Market Leaders · RS + Liquidity</option><option value="quality-breakout">Breakout Quality · ปิดแข็งแรง</option>');
document.querySelector('#signal-filter').insertAdjacentHTML('beforeend','<option value="relative-strength">Relative Strength</option><option value="liquidity">Liquidity</option><option value="strong-close">Strong Close</option>');
filters.insertAdjacentHTML('beforeend','<p class="quality-guide">RS คือผลตอบแทนส่วนต่างกับ SET / S&P 500 / BTC บนวันเดียวกัน (pp ไม่ใช่ RSI) · Liquidity เริ่มต้น: ไทย 20M THB, US 10M USD, Crypto 5M USD/USDT · มูลค่าหุ้นประมาณจากปิดปรับสิทธิ × Volume; Yahoo crypto ใช้ Volume USD ที่รายงาน และ Binance ใช้ QuoteVolume USDT · Strong Close: ปิด ≥75% ของช่วง High–Low และ Volume ≥1.5× · ใช้แท่งปิดที่ไม่ล่าช้าเท่านั้น</p>');
document.querySelector('#preset').insertAdjacentHTML('beforeend','<option value="early">ต้นรอบรายวัน · ไม่ไล่ราคา</option>');
document.querySelector('#signal-filter').insertAdjacentHTML('beforeend','<option value="early-cycle">ต้นรอบรายวัน</option>');
filters.querySelector('.condition-list').insertAdjacentHTML('afterbegin','<label><input data-condition type="checkbox" value="early-cycle"> ต้นรอบรายวัน</label>');
filters.insertAdjacentHTML('beforeend','<p class="crypto-data-status">ต้นรอบ: ฐาน 20 วันกว้าง ≤15% · เพิ่งตัด EMA20/MACD หรือเริ่ม Breakout · RSI 45–65 · Volume ≥1.2× · ราคาเหนือ EMA20 ไม่เกิน 5% และห่าง High20 −5 ถึง +3% · ใช้แท่งปิดและ snapshot ไม่เกิน 3 ชั่วโมงเท่านั้น (วันหยุดตลาดอาจถูกระบุว่าล่าช้า) · เป็นรายการศึกษาต่อ ไม่ใช่คำแนะนำซื้อ</p>');
const pagination=document.createElement('div');pagination.className='pagination';
pagination.innerHTML='<button id="page-prev">← ก่อนหน้า</button><span id="page-label"></span><button id="page-next">ถัดไป →</button>';
document.querySelector('.table-wrap').after(pagination);
const numericFilterIds=['rsi-min','rsi-max','volume-min','score-min','rs-min','liquidity-min','close-min'];
const filterState=()=>({mode:document.querySelector('#filter-mode').value,market:selectedMarket,rsPeriod:document.querySelector('#rs-period').value,types:[...document.querySelectorAll('[data-condition]:checked')].map(e=>e.value),values:Object.fromEntries(numericFilterIds.map(id=>[id,document.querySelector('#'+id).value]))});
function applyFilterState(s){document.querySelector('#filter-mode').value=s.mode||'and';selectedMarket=s.market||'All';document.querySelector('#rs-period').value=s.rsPeriod||'20';document.querySelectorAll('[data-condition]').forEach(e=>e.checked=(s.types||[]).includes(e.value));for(const id of numericFilterIds)document.querySelector('#'+id).value=s.values?.[id]??'';document.querySelector('#signal-filter').value='all';page=1;render();}
filters.addEventListener('change',()=>{page=1;render();});
document.querySelector('#preset').addEventListener('change',e=>{const presets={leaders:{types:['relative-strength','liquidity']},'quality-breakout':{types:['breakout','volume','strong-close','liquidity'],values:{'volume-min':1.5,'close-min':75}},early:{types:['early-cycle'],values:{'rsi-min':45,'rsi-max':65,'volume-min':1.2}},breakout:{types:['breakout','volume'],values:{'rsi-min':55,'rsi-max':70,'volume-min':1.5}},momentum:{types:['trend','rsi-momentum'],values:{'rsi-min':55,'rsi-max':69.9}},oversold:{types:['rsi-low'],values:{'rsi-max':29.9}}};if(presets[e.target.value])applyFilterState({...presets[e.target.value],market:selectedMarket});});
document.querySelector('#save-filters').addEventListener('click',()=>{try{localStorage.setItem('ms-filters',JSON.stringify(filterState()));document.querySelector('#filter-message').textContent='บันทึกแล้ว';}catch{document.querySelector('#filter-message').textContent='เบราว์เซอร์ไม่อนุญาตให้บันทึก';}});
document.querySelector('#reset-filters').addEventListener('click',()=>{document.querySelector('#preset').value='';applyFilterState({});});
document.querySelector('#page-prev').addEventListener('click',()=>{page--;render();});
document.querySelector('#page-next').addEventListener('click',()=>{page++;render();});
document.querySelector('#asset-rows').addEventListener('click',e=>{
  const watchBtn=e.target.closest('[data-watch]');
  if(watchBtn){const key=watchBtn.dataset.watch;watchlist.has(key)?watchlist.delete(key):watchlist.add(key);try{localStorage.setItem('ms-watchlist',JSON.stringify([...watchlist]));}catch{}render();return;}
  const detailBtn=e.target.closest('[data-detail]');
  if(detailBtn){const all=[...cryptoAssets,...stocks];const asset=all.find(a=>assetKey(a)===detailBtn.dataset.detail);if(asset)openAssetDetail(asset);}
});
function openAssetDetail(asset){
  const dialog=document.querySelector('#asset-detail-dialog');
  if(!dialog)return;
  const cur=asset.currency||(asset.market==='Thai'?'THB':'USD');
  document.querySelector('#detail-title').textContent=`${asset.symbol} · ${asset.name}`;
  document.querySelector('#detail-subtitle').textContent=`${asset.market} · ปิดวิเคราะห์ ${asset.priceDate||'—'}`;
  const fmt=(n,suffix='')=>Number.isFinite(n)?`${n.toFixed(2)}${suffix}`:'—';
  const condLabels=[
    ['tightBase','ฐาน 20D แคบ (≤15%)'],
    ['recentTurn','เพิ่งกลับตัว EMA20/MACD/Breakout'],
    ['trendImproving','EMA20 & MACD Hist ดีขึ้น'],
    ['healthyRsi','RSI อยู่ในโซน 45–65'],
    ['volumeConfirmation','Volume ≥ 1.2×'],
    ['notExtended','ยังไม่ไล่ราคา (≤5% เหนือ EMA20)']
  ];
  const ec=asset.earlyConditions||{};
  const checklistHtml=Object.keys(ec).length?`<h3>เกณฑ์ต้นรอบรายวัน (${asset.earlyScore??0}%)</h3><div class="early-checklist">${condLabels.map(([k,label])=>`<div class="early-item ${ec[k]?'pass':'fail'}"><span>${label}</span><b>${ec[k]?'✓ ผ่าน':'✗'}</b></div>`).join('')}</div>`:'';
  const pfUrl=`portfolio.html?symbol=${encodeURIComponent(asset.symbol)}&market=${encodeURIComponent(asset.market)}&currency=${encodeURIComponent(asset.liquidityCurrency||cur)}`;
  const cpUrl=`average-cost.html?symbol=${encodeURIComponent(asset.symbol)}&currency=${encodeURIComponent(asset.liquidityCurrency||cur)}`;
  document.querySelector('#detail-body').innerHTML=`
    <div class="detail-metrics">
      <div class="detail-metric"><small>ราคาล่าสุด</small><b>${Number.isFinite(asset.price)?money(asset.price,cur):'—'}</b></div>
      <div class="detail-metric"><small>RSI (14)</small><b>${Number.isFinite(asset.rsi)?asset.rsi.toFixed(1):'—'}</b></div>
      <div class="detail-metric"><small>คะแนนสัญญาณ</small><b>${asset.score??0} pts</b></div>
      <div class="detail-metric"><small>EMA 20 / EMA 50</small><b>${Number.isFinite(asset.ema20)?money(asset.ema20,cur):'—'} / ${Number.isFinite(asset.ema50)?money(asset.ema50,cur):'—'}</b></div>
      <div class="detail-metric"><small>High 20D (ห่าง)</small><b>${Number.isFinite(asset.high20)?money(asset.high20,cur):'—'} (${fmt(asset.breakoutDistance,'%')})</b></div>
      <div class="detail-metric"><small>RS20 / RS60 vs ${esc(asset.rsBenchmark||'ตลาด')}</small><b>${fmt(asset.relativeStrength20,' pp')} / ${fmt(asset.relativeStrength60,' pp')}</b></div>
    </div>
    ${checklistHtml}
    <div class="detail-actions">
      <a class="detail-link-btn" href="${pfUrl}">+ เพิ่มเข้า Portfolio</a>
      <a class="detail-link-btn secondary" href="${cpUrl}">วางแผนซื้อเพิ่ม (CostPilot)</a>
    </div>`;
  dialog.showModal?.();
}
document.querySelector('#close-detail-dialog')?.addEventListener('click',()=>document.querySelector('#asset-detail-dialog')?.close?.());
document.querySelector('#export-watch').addEventListener('click',()=>{const blob=new Blob([JSON.stringify([...watchlist],null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='watchlist.json';a.click();URL.revokeObjectURL(url);});
applyFilterState(stored('ms-filters',{}));
const cryptoStatus=document.createElement('p');cryptoStatus.id='crypto-data-status';cryptoStatus.className='crypto-data-status';cryptoStatus.setAttribute('role','status');document.querySelector('.signals-guide').after(cryptoStatus);
document.querySelector('thead th:nth-child(4)').textContent='หุ้น vs ปิดก่อนหน้า / Crypto 24h';
globalThis.MarketUpdates?.start(refreshMarketData);
refreshMarketData();
