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
let screenerMode = stored('ms-screener-mode', 'longterm') === 'swing' ? 'swing' : 'longterm';
let page = 1;
const pageSize = 25;
const assetKey = a => `${a.market}:${a.symbol}`;
function buildPortfolioLookup(holdings) {
  const keys = new Set();
  const syms = new Set();
  for (const h of (Array.isArray(holdings) ? holdings : [])) {
    const sym = String(h?.symbol || '').trim().toUpperCase();
    if (!sym) continue;
    const market = h?.market || 'Other';
    keys.add(`${market}:${sym}`);
    syms.add(sym);
    if (market === 'Crypto' && sym.endsWith('THB') && sym.length > 3) syms.add(sym.slice(0, -3));
    if (market === 'Crypto' && sym.endsWith('USDT') && sym.length > 4) syms.add(sym.slice(0, -4));
  }
  return { keys, syms };
}
let portfolioLookup = buildPortfolioLookup(stored('ms-portfolio-holdings', []));
const isInPortfolio = a => portfolioLookup.keys.has(assetKey(a)) || portfolioLookup.syms.has(String(a?.symbol || '').toUpperCase());
const money = (n, currency='USD') => new Intl.NumberFormat('en-US',{style:'currency',currency,minimumFractionDigits:n<1?4:2,maximumFractionDigits:n<1?6:2}).format(n);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function makeStock(items, market) { return items.map(([symbol,name,sector])=>({symbol,name,sector,market,price:null,change:null,trend:'รอข้อมูล',signal:'รายการติดตาม'})); }
let stocks=[...makeStock(thaiStocks,'Thai'),...makeStock(usStocks,'US')];
function scoreCellHtml(asset) {
  if (screenerMode === 'longterm') {
    const hasDca = Number.isFinite(asset.accumulationScore);
    const score = hasDca ? Math.round(asset.accumulationScore) : 0;
    const zone = asset.accumulationZone || (score >= 75 ? 'deep-value' : score >= 58 ? 'accumulate' : score >= 38 ? 'fair' : 'overheated');
    const tierMap = { 'deep-value': ['high', 'สะสมเข้มข้น'], accumulate: ['strong', 'ทยอยสะสม'], fair: ['mid', 'DCA ปกติ'], overheated: ['overheated', 'ชะลอซื้อ'] };
    const [tier, label] = hasDca ? (tierMap[zone] || ['mid', 'DCA ปกติ']) : ['zero', '—'];
    const pct = Math.min(100, Math.max(0, score));
    const mayerTag = Number.isFinite(asset.mayerMultiple)
      ? `<span class="score-early" title="ราคา / EMA200">M ${asset.mayerMultiple.toFixed(2)}×</span>`
      : '';
    return `<td class="align-right score-cell"><div class="score-box score-${tier}" title="คะแนนโซนสะสม DCA ${score}/100 (${label})"><div class="score-head"><b class="score-val">${hasDca ? score : '—'}</b><span class="score-unit">dca</span></div><div class="score-meter"><div class="score-meter-fill" style="width:${pct}%"></div></div><span class="score-tier">${label}</span>${mayerTag}</div></td>`;
  }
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
  const heldBadge=isInPortfolio(asset)?'<span class="in-portfolio-badge" title="สินทรัพย์นี้มีอยู่ในพอร์ตของคุณ">ถือในพอร์ต</span>':'';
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
  let rightColHtml;
  if (screenerMode === 'longterm') {
    const zoneHtml = asset.accumulationZone
      ? `<span class="zone-badge ${esc(asset.accumulationZone)}">${esc(asset.accumulationLabel || asset.accumulationZone)}</span>`
      : '<span class="signal-empty">รอข้อมูลเทรนด์ระยะยาว</span>';
    const qualityPill = asset.dcaQualityTier === 'high'
      ? ` <span class="zone-badge deep-value" title="ผ่านเกณฑ์สภาพคล่องและคุณภาพพื้นฐาน/ขนาดตลาด">${crypto ? '🏆 Blue-Chip' : '🏆 คุณภาพเด่น'}</span>`
      : '';
    const ema200Str = Number.isFinite(asset.ema200Distance)
      ? `vs EMA200 ${asset.ema200Distance >= 0 ? '+' : ''}${asset.ema200Distance.toFixed(1)}%${Number.isFinite(asset.mayerMultiple) ? ` (Mayer ${asset.mayerMultiple.toFixed(2)}×)` : ''}`
      : 'EMA200 —';
    const ddStr = Number.isFinite(asset.high52wDistance) ? `52W High ${asset.high52wDistance.toFixed(1)}%` : '52W —';
    const wRsiStr = Number.isFinite(asset.weeklyRsi) ? `W-RSI ${asset.weeklyRsi.toFixed(1)}` : '';
    const fundChips = [];
    if (Number.isFinite(asset.trailingPE)) fundChips.push(`<span class="fund-chip">P/E ${asset.trailingPE.toFixed(1)}</span>`);
    if (Number.isFinite(asset.forwardPE)) fundChips.push(`<span class="fund-chip">Fwd P/E ${asset.forwardPE.toFixed(1)}</span>`);
    if (Number.isFinite(asset.dividendYield)) fundChips.push(`<span class="fund-chip">Div ${asset.dividendYield.toFixed(2)}%</span>`);
    if (Number.isFinite(asset.roe)) fundChips.push(`<span class="fund-chip">ROE ${asset.roe.toFixed(1)}%</span>`);
    const fundHtml = fundChips.length ? `<div class="fund-row">${fundChips.join('')}</div>` : '';
    const warnHtml = asset.dcaQualityWarning ? `<small class="signal-empty metric-detail" style="color:#fbbf24">⚠ ${esc(asset.dcaQualityWarning)}</small>` : '';
    rightColHtml = `${zoneHtml}${qualityPill}<small class="signal-empty metric-detail">${ema200Str} · ${ddStr}${wRsiStr ? ' · ' + wRsiStr : ''}</small>${fundHtml}${warnHtml}${quality}`;
  } else {
    rightColHtml = `${badges}<small class="signal-empty metric-detail">Volume ${Number.isFinite(asset.volumeRatio)?asset.volumeRatio.toFixed(2)+'×':'—'} · ระยะจาก High20 ${Number.isFinite(asset.breakoutDistance)?asset.breakoutDistance.toFixed(2)+'%':'—'} (แท่งปิด)</small>${quality}`;
  }
  return `<tr><td><div class="asset-cell"><button class="watch-star" data-watch="${esc(assetKey(asset))}" aria-label="ติดตาม ${esc(symbol)}" aria-pressed="${watchlist.has(assetKey(asset))}">${watchlist.has(assetKey(asset))?'★':'☆'}</button><span class="coin-logo ${type}">${esc(logo)}</span><button type="button" class="asset-detail-btn" data-detail="${esc(assetKey(asset))}"><span class="asset-name">${esc(asset.name)}${heldBadge}</span><span class="asset-symbol">${esc(symbol)}${asset.sector?` · ${esc(asset.sector)}`:''}</span>${metadata}</button></div></td><td><span class="market-badge ${type}">${badge}</span></td>${scoreCellHtml(asset)}<td class="align-right price">${price}<small class="signal-empty metric-detail">${asset.quoteType==='15m'?'แท่ง 15m · ':crypto?'ราคาอ้างอิง · ':'ปิดรายวัน · '}${esc(quoteLabel)}</small></td><td class="align-right ${asset.change===null?'':isUp?'change-up':'change-down'}">${changeText}</td><td class="align-right ${rsiClass}">${rsiText}</td><td class="signals-cell">${rightColHtml}</td></tr>`;
}
function qualityFresh(a, now=new Date()){
  if(a.historyUnavailable||a.historyStale||a.updateError||!a.priceDate||!a.snapshotAt)return false;
  const snapshotAge=now.getTime()-Date.parse(a.snapshotAt);
  if(!Number.isFinite(snapshotAge)||snapshotAge<0||snapshotAge>3*3600000)return false;
  if(typeof a.historyTarget==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(a.historyTarget))return a.priceDate===a.historyTarget;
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
  for(const [id,field,op] of [['rsi-min','rsi','min'],['rsi-max','rsi','max'],['volume-min','volumeRatio','min'],['score-min',(typeof screenerMode!=='undefined'&&screenerMode==='longterm')?'accumulationScore':'score','min']]){
    const raw=document.querySelector('#'+id).value;
    if(raw!==''&&(!Number.isFinite(a[field])||(op==='min'?a[field]<Number(raw):a[field]>Number(raw))))return false;
  }
  const rsMin=document.querySelector('#rs-min').value;
  if(rsMin!==''){const field=document.querySelector('#rs-period').value==='60'?'relativeStrength60':'relativeStrength20';if(!qualityFresh(a)||!Number.isFinite(a[field])||a[field]<Number(rsMin))return false;}
  const cashMin=document.querySelector('#liquidity-min').value;
  if(cashMin!==''&&(!Number.isFinite(Number(cashMin))||Number(cashMin)<0||!qualityFresh(a)||!['THB','USD','USDT'].includes(a.liquidityCurrency)||!Number.isFinite(a.avgTurnover20)||a.avgTurnover20<Number(cashMin)*1000000))return false;
  const closeMin=document.querySelector('#close-min').value;
  if(closeMin!==''&&(!qualityFresh(a)||!Number.isFinite(a.closeLocation)||a.closeLocation*100<Number(closeMin)))return false;
  const zoneFilter=document.querySelector('#zone-filter')?.value||'';
  if(zoneFilter!==''&&a.accumulationZone!==zoneFilter)return false;
  const divMin=document.querySelector('#div-min')?.value??'';
  if(divMin!==''&&(!Number.isFinite(a.dividendYield)||a.dividendYield<Number(divMin)))return false;
  const peMax=document.querySelector('#pe-max')?.value??'';
  if(peMax!==''&&(!Number.isFinite(a.trailingPE)||a.trailingPE>Number(peMax)))return false;
  const mayerMax=document.querySelector('#mayer-max')?.value??'';
  if(mayerMax!==''&&(!Number.isFinite(a.mayerMultiple)||a.mayerMultiple>Number(mayerMax)))return false;
  if(document.querySelector('#quality-dca-only')?.checked&&(a.dcaQualityWarning||a.liquidityPassed===false))return false;
  if(document.querySelector('#portfolio-only')?.checked&&typeof isInPortfolio==='function'&&!isInPortfolio(a))return false;
  return !document.querySelector('#watch-only').checked||watchlist.has(assetKey(a));
}
let sortBy='score';
let sortDir='desc';
function compareAssets(a,b,earlyMode){
  const dir=sortDir==='asc'?1:-1;
  if(sortBy==='symbol')return dir*String(a.symbol||'').localeCompare(String(b.symbol||''));
  if(sortBy==='score'){
    if(screenerMode==='longterm'){
      const av=Number.isFinite(a.accumulationScore)?a.accumulationScore:-1;
      const bv=Number.isFinite(b.accumulationScore)?b.accumulationScore:-1;
      if(av!==bv)return dir*(av-bv);
      return (b.score||0)-(a.score||0);
    }
    return (earlyMode?dir*((a.earlyScore||0)-(b.earlyScore||0)):0)
      || dir*((a.score||0)-(b.score||0))
      || ((b.change??-Infinity)-(a.change??-Infinity));
  }
  const av=Number.isFinite(a[sortBy])?a[sortBy]:(sortDir==='asc'?Infinity:-Infinity);
  const bv=Number.isFinite(b[sortBy])?b[sortBy]:(sortDir==='asc'?Infinity:-Infinity);
  if(av!==bv)return dir*(av-bv);
  return (b.score||0)-(a.score||0);
}
function render(){
  const q=document.querySelector('#search').value.trim().toLowerCase();
  const signalFilter=document.querySelector('#signal-filter').value;
  const all=[...cryptoAssets,...stocks];
  const filtered=all.filter(a=>(selectedMarket==='All'||a.market===selectedMarket)&&(!q||`${a.symbol} ${a.name} ${a.sector||''}`.toLowerCase().includes(q))&&(signalFilter==='all'||(a.signals||[]).some(s=>s.type===signalFilter))&&matchesFilters(a));
   const earlyMode=signalFilter==='early-cycle'||[...document.querySelectorAll('[data-condition]:checked')].some(e=>e.value==='early-cycle');
   if(['relative-strength','liquidity','strong-close'].includes(signalFilter))for(let i=filtered.length-1;i>=0;i--)if(!qualityFresh(filtered[i]))filtered.splice(i,1);
   if(earlyMode)for(let i=filtered.length-1;i>=0;i--)if(!earlyFresh(filtered[i]))filtered.splice(i,1);
   filtered.sort((a,b)=>compareAssets(a,b,earlyMode));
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
  document.querySelectorAll('.mode-btn[data-mode]').forEach(btn=>{
    const active=btn.dataset.mode===screenerMode;
    btn.classList.toggle('active',active);
    btn.setAttribute('aria-selected',String(active));
  });
  const scoreColLabel=document.querySelector('#score-col-label');
  if(scoreColLabel)scoreColLabel.textContent=screenerMode==='longterm'?'โซนสะสม DCA':'คะแนน';
  const signalsColLabel=document.querySelector('#signals-col-label');
  if(signalsColLabel)signalsColLabel.textContent=screenerMode==='longterm'?'โซนสะสม · เทรนด์ใหญ่ · พื้นฐาน':'สัญญาณเทคนิค';
  document.querySelectorAll('.sort-btn[data-sort]').forEach(btn=>{
    const active=btn.dataset.sort===sortBy;
    btn.classList.toggle('active',active);
    const icon=btn.querySelector('.sort-icon');
    if(icon)icon.textContent=active?(sortDir==='asc'?'↑':'↓'):'↕';
    const th=btn.closest('th');
    if(th){active?th.setAttribute('aria-sort',sortDir==='asc'?'ascending':'descending'):th.removeAttribute('aria-sort');}
  });
  if(typeof renderEtfFlows==='function')renderEtfFlows();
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
let etfFlowsSnapshot=stored('ms-etf-flows',null);
let etfStripOpen=true;
function fmtFlowM(n){
  if(!Number.isFinite(n))return '—';
  const sign=n>0?'+':n<0?'-':'';
  return `${sign}$${Math.abs(n).toFixed(1)}M`;
}
function renderEtfFlows(){
  const host=document.querySelector('#crypto-etf-strip');
  if(!host)return;
  const visible=etfStripOpen&&(selectedMarket==='All'||selectedMarket==='Crypto');
  host.hidden=!visible;
  const toggleBtn=document.querySelector('#toggle-etf-strip');
  if(toggleBtn)toggleBtn.classList.toggle('active',visible);
  if(!visible)return;
  if(!etfFlowsSnapshot?.assets){
    host.innerHTML='<div class="etf-flow-head"><h3>📊 Crypto Spot ETF Flows (BTC · ETH)</h3><small>กำลังโหลดข้อมูลเงินไหลเข้า/ไหลออก...</small></div>';
    return;
  }
  const updated=etfFlowsSnapshot.generatedAt
    ? new Intl.DateTimeFormat('th-TH',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(new Date(etfFlowsSnapshot.generatedAt))
    : '—';
  const cards=['BTC','ETH'].map(sym=>{
    const entry=etfFlowsSnapshot.assets[sym]||{};
    const flows=entry.flows;
    const market=Array.isArray(entry.etfMarket)?entry.etfMarket:[];
    const title=sym==='BTC'?'₿ US Spot Bitcoin ETF':'Ξ US Spot Ethereum ETF';
    let bodyHtml='';
    if(flows&&Number.isFinite(flows.latestNetFlow)){
      const isIn=flows.latestNetFlow>=0;
      const streak=Number(flows.streakDays)||0;
      const streakHtml=streak!==0
        ? `<span class="etf-streak ${streak>0?'inflow':'outflow'}">${streak>0?`ไหลเข้าติดกัน ${streak} วัน`:`ไหลออกติดกัน ${Math.abs(streak)} วัน`}</span>`
        : '';
      const recent=Array.isArray(flows.recent)?flows.recent:[];
      const maxAbs=Math.max(1,...recent.map(r=>Math.abs(Number(r.total)||0)));
      const barsHtml=recent.length
        ? `<div class="etf-bars" title="กระแสเงินสุทธิ 14 วันทำการล่าสุด (US$M)">${recent.map(r=>{
            const v=Number(r.total)||0;
            const h=Math.max(8,Math.round((Math.abs(v)/maxAbs)*100));
            return `<div class="etf-bar-col" title="${esc(r.date)}: ${fmtFlowM(v)}"><div class="etf-bar ${v>=0?'inflow':'outflow'}" style="height:${h}%"></div></div>`;
          }).join('')}</div>`
        : '';
      const fundChips=(flows.topFunds||[]).map(f=>`<span class="etf-fund-chip ${f.flow>=0?'inflow':'outflow'}">${esc(f.ticker)} ${fmtFlowM(f.flow)}</span>`).join('');
      bodyHtml=`
        <div class="etf-card-top"><span class="etf-card-title">${title}</span>${streakHtml}</div>
        <div class="etf-big-flow ${isIn?'inflow':'outflow'}">${fmtFlowM(flows.latestNetFlow)} <small style="font-size:12px;font-weight:600">${isIn?'ไหลเข้าสุทธิ':'ไหลออกสุทธิ'}</small></div>
        <div class="etf-sub-stats">
          <span>ล่าสุด: ${esc(flows.latestDate||'—')}${flows.stale?' (รอบก่อน)':''}</span>
          <span>5 วัน: <b class="${(flows.flow5d||0)>=0?'change-up':'change-down'}">${fmtFlowM(flows.flow5d)}</b></span>
          <span>14 วัน: <b class="${(flows.flow14d||0)>=0?'change-up':'change-down'}">${fmtFlowM(flows.flow14d)}</b></span>
        </div>
        ${barsHtml}
        ${fundChips?`<div class="etf-fund-chips">${fundChips}</div>`:''}`;
    } else {
      bodyHtml=`<div class="etf-card-top"><span class="etf-card-title">${title}</span></div><small class="signal-empty">กำลังรอข้อมูล Farside Net Flow รอบล่าสุด</small>`;
    }
    const mktChips=market.length
      ? `<div class="etf-fund-chips">${market.map(m=>`<span class="etf-fund-chip ${m.changePct>=0?'inflow':'outflow'}" title="ราคา $${m.price} · วอลุ่ม $${m.dollarVolumeM??'—'}M">${esc(m.ticker)} ${m.changePct>=0?'+':''}${m.changePct.toFixed(1)}%${Number.isFinite(m.dollarVolumeM)?` · Vol $${m.dollarVolumeM.toFixed(0)}M`:''}</span>`).join('')}</div>`
      : '';
    return `<article class="etf-card">${bodyHtml}${mktChips}</article>`;
  }).join('');
  host.innerHTML=`
    <div class="etf-flow-head">
      <h3>📊 Crypto Spot ETF Flows · เงินไหลเข้า/ไหลออก (US$M)</h3>
      <small>อัปเดต ${esc(updated)} (รีเฟรชอัตโนมัติทุก 30 นาที) · แหล่งข้อมูล: Farside Investors &amp; Yahoo Finance</small>
    </div>
    <div class="etf-flow-grid">${cards}</div>`;
}
async function loadEtfFlows(){
  try{
    const response=await fetch(`data/etf_flows.json?updated=${Date.now()}`,{cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw new Error(`HTTP ${response.status}`);
    const snap=await response.json();
    if(snap&&snap.assets){
      etfFlowsSnapshot=snap;
      try{localStorage.setItem('ms-etf-flows',JSON.stringify(snap));}catch{}
    }
  }catch{}
  renderEtfFlows();
}
let refreshInFlight=null;
function refreshMarketData(){
  if(refreshInFlight)return refreshInFlight;
  const button=document.querySelector('#refresh');button.disabled=true;
  refreshInFlight=Promise.allSettled([loadCrypto(),loadStockSnapshot(),typeof loadEtfFlows==='function'?loadEtfFlows():Promise.resolve(),globalThis.MarketIndices?.load()]).finally(()=>{refreshInFlight=null;button.disabled=false;globalThis.MarketUpdates?.checked();});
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
filters.querySelector('.filter-grid').insertAdjacentHTML('beforeend','<label>ช่วง Relative Strength<select id="rs-period"><option value="20">20 แท่งปิด</option><option value="60">60 แท่งปิด</option></select></label><label>RS ขั้นต่ำ (ส่วนต่าง pp)<input id="rs-min" type="number" step="0.1" placeholder="ไม่กรอง"></label><label>มูลค่าเฉลี่ย20D ขั้นต่ำ (ล้าน)<input id="liquidity-min" type="number" min="0" step="0.1" placeholder="หน่วย THB/USD/USDT รายตัว"></label><label>ปิดในแท่งขั้นต่ำ (%)<input id="close-min" type="number" min="0" max="100" step="1" placeholder="เช่น 75"></label><label>โซนสะสม (DCA)<select id="zone-filter"><option value="">ทุกโซน</option><option value="deep-value">สะสมเข้มข้น · Deep Value</option><option value="accumulate">ทยอยสะสม · Accumulate</option><option value="fair">DCA ปกติ · Fair</option><option value="overheated">ชะลอ/ร้อนแรง · Overheated</option></select></label><label>ปันผลขั้นต่ำ (% Div)<input id="div-min" type="number" min="0" step="0.1" placeholder="เช่น 3"></label><label>P/E สูงสุด<input id="pe-max" type="number" min="0" step="1" placeholder="เช่น 25"></label><label>Mayer สูงสุด (vs EMA200)<input id="mayer-max" type="number" min="0" step="0.05" placeholder="เช่น 1.0"></label>');
filters.querySelector('.condition-list').insertAdjacentHTML('beforeend','<label><input data-condition type="checkbox" value="relative-strength"> RS เหนือตลาด 20+60D</label><label><input data-condition type="checkbox" value="liquidity"> สภาพคล่องผ่านเกณฑ์</label><label><input data-condition type="checkbox" value="strong-close"> Strong Close</label>');
filters.querySelector('#watch-only').closest('label').insertAdjacentHTML('afterend','<label><input id="portfolio-only" type="checkbox"> เฉพาะที่ถือในพอร์ต</label><label><input id="quality-dca-only" type="checkbox"> 🏆 เฉพาะของดี (ซ่อนติดเตือนคุณภาพ)</label>');
document.querySelector('#preset').insertAdjacentHTML('beforeend','<option value="dca-quality">🏆 ของดีน่า DCA (Quality + Value)</option><option value="dca-deep">🌱 โซนสะสมเข้มข้น (Deep Value)</option><option value="dca-dividend">💰 หุ้นปันผลเด่น (Div ≥3% · P/E ≤25)</option><option value="dca-crypto-mayer">₿ Crypto โซนสะสม (Mayer ≤1.0)</option><option value="leaders">Market Leaders · RS + Liquidity</option><option value="quality-breakout">Breakout Quality · ปิดแข็งแรง</option>');
document.querySelector('#signal-filter').insertAdjacentHTML('beforeend','<option value="relative-strength">Relative Strength</option><option value="liquidity">Liquidity</option><option value="strong-close">Strong Close</option>');
filters.insertAdjacentHTML('beforeend','<p class="quality-guide">RS คือผลตอบแทนส่วนต่างกับ SET / S&P 500 / BTC บนวันเดียวกัน (pp ไม่ใช่ RSI) · Liquidity เริ่มต้น: ไทย 20M THB, US 10M USD, Crypto 5M USD/USDT · มูลค่าหุ้นประมาณจากปิดปรับสิทธิ × Volume; Yahoo crypto ใช้ Volume USD ที่รายงาน และ Binance ใช้ QuoteVolume USDT · Strong Close: ปิด ≥75% ของช่วง High–Low และ Volume ≥1.5× · ใช้แท่งปิดที่ไม่ล่าช้าเท่านั้น</p>');
document.querySelector('#preset').insertAdjacentHTML('beforeend','<option value="early">ต้นรอบรายวัน · ไม่ไล่ราคา</option>');
document.querySelector('#signal-filter').insertAdjacentHTML('beforeend','<option value="early-cycle">ต้นรอบรายวัน</option>');
filters.querySelector('.condition-list').insertAdjacentHTML('afterbegin','<label><input data-condition type="checkbox" value="early-cycle"> ต้นรอบรายวัน</label>');
filters.insertAdjacentHTML('beforeend','<p class="crypto-data-status">ต้นรอบ: ฐาน 20 วันกว้าง ≤15% · เพิ่งตัด EMA20/MACD หรือเริ่ม Breakout · RSI 45–65 · Volume ≥1.2× · ราคาเหนือ EMA20 ไม่เกิน 5% และห่าง High20 −5 ถึง +3% · ใช้แท่งปิดและ snapshot ไม่เกิน 3 ชั่วโมงเท่านั้น (วันหยุดตลาดอาจถูกระบุว่าล่าช้า) · เป็นรายการศึกษาต่อ ไม่ใช่คำแนะนำซื้อ</p>');
const pagination=document.createElement('div');pagination.className='pagination';
pagination.innerHTML='<button id="page-prev">← ก่อนหน้า</button><span id="page-label"></span><button id="page-next">ถัดไป →</button>';
document.querySelector('.table-wrap').after(pagination);
const numericFilterIds=['rsi-min','rsi-max','volume-min','score-min','rs-min','liquidity-min','close-min','div-min','pe-max','mayer-max'];
const filterState=()=>({mode:document.querySelector('#filter-mode').value,market:selectedMarket,rsPeriod:document.querySelector('#rs-period').value,zone:document.querySelector('#zone-filter')?.value||'',portfolioOnly:Boolean(document.querySelector('#portfolio-only')?.checked),qualityDcaOnly:Boolean(document.querySelector('#quality-dca-only')?.checked),types:[...document.querySelectorAll('[data-condition]:checked')].map(e=>e.value),values:Object.fromEntries(numericFilterIds.map(id=>[id,document.querySelector('#'+id)?.value??'']))});
function applyFilterState(s){document.querySelector('#filter-mode').value=s.mode||'and';selectedMarket=s.market||'All';document.querySelector('#rs-period').value=s.rsPeriod||'20';const zf=document.querySelector('#zone-filter');if(zf)zf.value=s.zone||'';const po=document.querySelector('#portfolio-only');if(po)po.checked=Boolean(s.portfolioOnly);const qo=document.querySelector('#quality-dca-only');if(qo)qo.checked=Boolean(s.qualityDcaOnly);document.querySelectorAll('[data-condition]').forEach(e=>e.checked=(s.types||[]).includes(e.value));for(const id of numericFilterIds){const el=document.querySelector('#'+id);if(el)el.value=s.values?.[id]??'';}document.querySelector('#signal-filter').value='all';page=1;render();}
filters.addEventListener('change',()=>{page=1;render();});
document.querySelector('#preset').addEventListener('change',e=>{const presets={'dca-quality':{qualityDcaOnly:true,values:{'score-min':65},screenerMode:'longterm'},'dca-deep':{zone:'deep-value',qualityDcaOnly:true,screenerMode:'longterm'},'dca-dividend':{qualityDcaOnly:true,values:{'div-min':3,'pe-max':25},screenerMode:'longterm'},'dca-crypto-mayer':{market:'Crypto',qualityDcaOnly:true,values:{'mayer-max':1.0},screenerMode:'longterm'},leaders:{types:['relative-strength','liquidity'],screenerMode:'swing'},'quality-breakout':{types:['breakout','volume','strong-close','liquidity'],values:{'volume-min':1.5,'close-min':75},screenerMode:'swing'},early:{types:['early-cycle'],values:{'rsi-min':45,'rsi-max':65,'volume-min':1.2},screenerMode:'swing'},breakout:{types:['breakout','volume'],values:{'rsi-min':55,'rsi-max':70,'volume-min':1.5},screenerMode:'swing'},momentum:{types:['trend','rsi-momentum'],values:{'rsi-min':55,'rsi-max':69.9},screenerMode:'swing'},oversold:{types:['rsi-low'],values:{'rsi-max':29.9},screenerMode:'swing'}};const p=presets[e.target.value];if(p){if(p.screenerMode){screenerMode=p.screenerMode;try{localStorage.setItem('ms-screener-mode',screenerMode);}catch{}}applyFilterState({...p,market:p.market||selectedMarket});}});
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
  const wlUrl=`watchlist.html?asset=${encodeURIComponent(assetKey(asset))}`;
  const cpUrl=`average-cost.html?symbol=${encodeURIComponent(asset.symbol)}&currency=${encodeURIComponent(asset.liquidityCurrency||cur)}`;
  const hasChart=Array.isArray(asset.returnHistory)&&asset.returnHistory.length>=2;
  document.querySelector('#detail-body').innerHTML=`
    ${hasChart?'<div class="detail-chart-section"><div id="detail-pro-chart"></div></div>':''}
    <div class="detail-metrics">
      <div class="detail-metric"><small>ราคาล่าสุด</small><b>${Number.isFinite(asset.price)?money(asset.price,cur):'—'}</b></div>
      <div class="detail-metric"><small>RSI (14) / W-RSI</small><b>${Number.isFinite(asset.rsi)?asset.rsi.toFixed(1):'—'} / ${Number.isFinite(asset.weeklyRsi)?asset.weeklyRsi.toFixed(1):'—'}</b></div>
      <div class="detail-metric"><small>โซนสะสม DCA</small><b>${esc(asset.accumulationLabel||'—')}${Number.isFinite(asset.accumulationScore)?` (${asset.accumulationScore})`:''}</b></div>
      <div class="detail-metric"><small>EMA 20 / 50 / 200</small><b>${Number.isFinite(asset.ema20)?money(asset.ema20,cur):'—'} / ${Number.isFinite(asset.ema50)?money(asset.ema50,cur):'—'} / ${Number.isFinite(asset.ema200)?money(asset.ema200,cur):'—'}</b></div>
      <div class="detail-metric"><small>Mayer Multiple / vs EMA200</small><b>${Number.isFinite(asset.mayerMultiple)?asset.mayerMultiple.toFixed(2)+'×':'—'} (${fmt(asset.ema200Distance,'%')})</b></div>
      <div class="detail-metric"><small>RS20 / RS60 vs ${esc(asset.rsBenchmark||'ตลาด')}</small><b>${fmt(asset.relativeStrength20,' pp')} / ${fmt(asset.relativeStrength60,' pp')}</b></div>
      ${Number.isFinite(asset.atr14)?`<div class="detail-metric"><small>ATR (14) / Stop (2×ATR)</small><b>${money(asset.atr14,cur)} / ${Number.isFinite(asset.suggestedStop)?money(asset.suggestedStop,cur):'—'}</b></div>`:''}
      ${Number.isFinite(asset.high52w)?`<div class="detail-metric"><small>52W High (ห่าง)</small><b>${money(asset.high52w,cur)} (${fmt(asset.high52wDistance,'%')})</b></div>`:''}
      ${(Number.isFinite(asset.trailingPE)||Number.isFinite(asset.dividendYield)||Number.isFinite(asset.roe))?`<div class="detail-metric"><small>พื้นฐาน (P/E · Div · ROE)</small><b>${Number.isFinite(asset.trailingPE)?asset.trailingPE.toFixed(1):'—'} · ${Number.isFinite(asset.dividendYield)?asset.dividendYield.toFixed(2)+'%':'—'} · ${Number.isFinite(asset.roe)?asset.roe.toFixed(1)+'%':'—'}</b></div>`:''}
    </div>
    ${checklistHtml}
    <div class="detail-actions">
      <a class="detail-link-btn" href="${wlUrl}">★ ดูข้อมูลเชิงลึก (Watchlist)</a>
      <a class="detail-link-btn secondary" href="${cpUrl}">วางแผนซื้อเพิ่ม (CostPilot)</a>
    </div>`;
  dialog.showModal?.();
  if(hasChart&&window.MarketCharts&&typeof window.MarketCharts.mountPriceChart==='function'){
    const host=document.querySelector('#detail-pro-chart');
    if(host){
      window.MarketCharts.mountPriceChart(host,{
        points:asset.returnHistory,
        symbol:asset.symbol,
        currency:cur,
        high20:asset.high20,
        atrStop:asset.suggestedStop,
        height:250
      });
    }
  }
}
document.querySelectorAll('.mode-btn[data-mode]').forEach(btn=>btn.addEventListener('click',()=>{
  screenerMode=btn.dataset.mode==='swing'?'swing':'longterm';
  try{localStorage.setItem('ms-screener-mode',screenerMode);}catch{}
  sortBy='score';sortDir='desc';page=1;render();
}));
document.querySelectorAll('.sort-btn[data-sort]').forEach(btn=>btn.addEventListener('click',()=>{
  const col=btn.dataset.sort;
  if(sortBy===col){sortDir=sortDir==='desc'?'asc':'desc';}
  else{sortBy=col;sortDir=col==='symbol'?'asc':'desc';}
  page=1;render();
}));
document.querySelector('#close-detail-dialog')?.addEventListener('click',()=>document.querySelector('#asset-detail-dialog')?.close?.());
document.querySelector('#export-watch').addEventListener('click',()=>{const blob=new Blob([JSON.stringify([...watchlist],null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='watchlist.json';a.click();URL.revokeObjectURL(url);});
applyFilterState(stored('ms-filters',{}));
const cryptoStatus=document.createElement('p');cryptoStatus.id='crypto-data-status';cryptoStatus.className='crypto-data-status';cryptoStatus.setAttribute('role','status');document.querySelector('.signals-guide').after(cryptoStatus);
globalThis.MarketUpdates?.start(refreshMarketData);
refreshMarketData();
