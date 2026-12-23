// Real archive backtest + auto-learn (loads archive.json from GitHub)
const ARCHIVE_URLS=[
  "https://raw.githubusercontent.com/tigrrostov2248-hash/FonBet-Grok/main/archive.json",
  "https://cdn.jsdelivr.net/gh/tigrrostov2248-hash/FonBet-Grok@main/archive.json"
];
state.archive=state.archive||[];

async function loadArchive(){
  for(const base of ARCHIVE_URLS){
    try{
      const r=await fetch(base+(base.includes("?")?"&":"?")+"t="+Date.now(),{cache:"no-store",mode:"cors"});
      if(!r.ok) throw new Error("HTTP "+r.status);
      const data=await r.json();
      if(!Array.isArray(data)||!data.length) throw new Error("empty archive");
      state.archive=data;
      return data;
    }catch(e){console.warn("archive",e)}
  }
  return state.archive;
}

function soft100(arr){
  const p=arr.map(x=>x>1?x/100:x);
  const s=p.reduce((a,b)=>a+b,0)||1;
  return p.map(x=>x/s);
}

function mixProbs(m,w){
  const bk=soft100(m.bk||[33,33,34]);
  const pin=soft100(m.pin||m.bk||[33,33,34]);
  const pool=soft100(m.pool||[33,33,34]);
  // ensemble: w on BK, (1-w) on pool (public) — pin often = bk in our feed
  const mixed=bk.map((b,i)=>w*b+(1-w)*pool[i]);
  const s=mixed.reduce((a,b)=>a+b,0)||1;
  return mixed.map(x=>x/s);
}

function archiveLogloss(w){
  let total=0,n=0;
  for(const d of state.archive){
    for(const m of d.matches||[]){
      if(m.outcome==null) continue;
      const p=mixProbs(m,w);
      total+=logloss(p,m.outcome); n++;
    }
  }
  return n?total/n:null;
}

function fitWeightFromArchive(){
  if(!state.archive.length) return null;
  let bestW=0.5,best=1e9;
  for(let w=0.05;w<=0.95;w+=0.05){
    const ll=archiveLogloss(w);
    if(ll!=null&&ll<best){best=ll;bestW=w}
  }
  return {weight:bestW,logloss:best};
}

function autoLearnFromArchive(){
  const fit=fitWeightFromArchive();
  if(!fit){setStatus("Архив пуст — нечего учить","err");return}
  state.ensembleWeight=fit.weight;
  state.settings.weightBK=Math.round(fit.weight*100);
  const el=$("#setWeightBK"); if(el) el.value=state.settings.weightBK;
  state.learnLog.unshift({
    tirazh:"archive",
    weight:fit.weight,
    loglossBK:fit.logloss.toFixed(3),
    loglossPin:fit.logloss.toFixed(3),
    note:"auto-fit archive "+state.archive.length+" тиражей"
  });
  state.learnLog=state.learnLog.slice(0,60);
  saveState(); renderLearn();
  setStatus(`Обучено на ${state.archive.length} тиражах → вес БК ${(fit.weight*100).toFixed(0)}% (ll ${fit.logloss.toFixed(3)})`,"ok");
}

function strategyPicksOnDraw(d, name){
  const picks=[];
  for(const m of d.matches){
    const ens=mixProbs(m,state.ensembleWeight);
    const pool=soft100(m.pool||[33,33,34]);
    if(name==="anti"){
      const ratio=ens.map((e,i)=>e/Math.max(pool[i],0.01));
      picks.push(ratio.indexOf(Math.max(...ratio)));
    }else if(name==="pool"){
      picks.push(pool.indexOf(Math.max(...pool)));
    }else{
      // favorites by ensemble
      picks.push(ens.indexOf(Math.max(...ens)));
    }
  }
  return picks;
}

function runBacktestReal(){
  const el=$("#backtestResults");
  if(!el) return;
  el.innerHTML=`<p class="muted">Загрузка архива…</p>`;
  loadArchive().then(arch=>{
    if(!arch||!arch.length){
      el.innerHTML=`<p class="err">Архив недоступен</p>`;
      return;
    }
    const names=[
      {id:"fav",title:"Фавориты (эвс)"},
      {id:"anti",title:"Анти-публика"},
      {id:"pool",title:"Фавориты пула"}
    ];
    let html=`<p class="muted mb8">Тиражей в архиве: <b>${arch.length}</b>. Полные 15 исходов только.</p>`;
    html+=`<table><tr><th>Стратегия</th><th>Тиражей</th><th>Сред. угад.</th><th>9+</th><th>ROI≈</th></tr>`;
    for(const s of names){
      let used=0,sumC=0,hit9=0,sumEv=0,sumCost=0;
      for(const d of arch){
        const outs=(d.matches||[]).map(m=>m.outcome);
        if(outs.length!==15||outs.some(o=>o==null)) continue;
        const picks=strategyPicksOnDraw(d,s.id).map(o=>[o]);
        const c=outs.reduce((a,o,i)=>a+(picks[i][0]===o?1:0),0);
        used++; sumC+=c; if(c>=9) hit9++;
        // crude EV proxy: cost 50, payout share rough
        const cost=50;
        sumCost+=cost;
        const fund=(d.fund||d.pool*0.9||0);
        // if 9+ assume share of category — very rough: only count when hit
        if(c>=9){
          const share={9:0.32,10:0.18,11:0.1,12:0.1,13:0.1,14:0.1,15:0.1}[c]||0.1;
          const winners=Math.max(1,Math.round((d.stakes||100000)*share*0.12));
          let pay=(fund*share)/(winners+1);
          if(c===15) pay+=(d.jackpot||0)/(winners+1);
          sumEv+=pay-cost;
        } else sumEv-=cost;
      }
      const avg=used?sumC/used:0;
      const h9=used?hit9/used:0;
      const roi=sumCost?sumEv/sumCost:0;
      html+=`<tr><td>${s.title}</td><td>${used}</td><td>${avg.toFixed(1)}</td><td>${(h9*100).toFixed(0)}%</td><td class="${roi>=0?"ok":"err"}">${(roi*100).toFixed(0)}%</td></tr>`;
    }
    html+=`</table><p class="muted mt8">ROI грубый (1 колонка × 50₽, оценка выплат). Комиссия рынка ≈10% — минус нормален.</p>`;
    // fit weight tip
    const fit=fitWeightFromArchive();
    if(fit) html+=`<p class="mt8">Оптимальный вес БК по log-loss архива: <b>${(fit.weight*100).toFixed(0)}%</b> (ll ${fit.logloss.toFixed(3)}). <button id="btnAutoLearn" class="primary" style="min-height:36px;margin-top:6px">Применить обучение</button></p>`;
    el.innerHTML=html;
    const b=$("#btnAutoLearn"); if(b) b.onclick=autoLearnFromArchive;
  });
}

// hook over stub
function runBacktest(){runBacktestReal()}

// enhance warmStart to use archive if present
const _warmStart=typeof warmStart==="function"?warmStart:null;
warmStart=function(){
  if(state.archive&&state.archive.length){autoLearnFromArchive();return}
  loadArchive().then(()=>{if(state.archive.length)autoLearnFromArchive();else if(_warmStart)_warmStart()});
};

// load archive in background
setTimeout(()=>loadArchive().then(a=>{if(a&&a.length)console.log("archive",a.length)}),1200);
