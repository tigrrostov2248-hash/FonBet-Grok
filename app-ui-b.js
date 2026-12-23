async function tryUpdate(){
  const statusEl = $("#updateStatus");
  const chip = $("#srcChip");
  setStatus("Обновление…","");
  chip.className = "chip"; chip.textContent = "…";
  const primary = (state.settings.dataUrl || "").trim()
    || "https://raw.githubusercontent.com/tigrrostov2248-hash/FonBet-Grok/main/data.json";
  const mirrors = [
    primary,
    "https://cdn.jsdelivr.net/gh/tigrrostov2248-hash/FonBet-Grok@main/data.json",
    "https://raw.githack.com/tigrrostov2248-hash/FonBet-Grok/main/data.json"
  ];
  let lastErr = null;
  for (const base of mirrors){
    try{
      const url = base + (base.includes("?") ? "&" : "?") + "t=" + Date.now();
      const ctrl = new AbortController();
      const timer = setTimeout(()=>ctrl.abort(), 12000);
      const resp = await fetch(url, {signal: ctrl.signal, cache: "no-store", mode: "cors"});
      clearTimeout(timer);
      if(!resp.ok) throw new Error("HTTP "+resp.status);
      const data = await resp.json();
      if(!data || !Array.isArray(data.matches) || data.matches.length !== 15){
        throw new Error("Нужны 15 matches в data.json");
      }
      const prevId = state.data && state.data.id;
      state.data = Object.assign({}, SNAPSHOT, data, {
        source: "live",
        updatedAt: data.updatedAt || new Date().toISOString()
      });
      state.data.matches.forEach(m=>{ if(!m.pin) m.pin = (m.bk||[]).slice(); });
      if(prevId && prevId !== state.data.id){
        state.picks = Array(15).fill(null).map(()=>[]);
        state.lastCalc = null;
      }
      chip.className = "chip live"; chip.textContent = "live";
      setStatus(`Live · №${state.data.id} · пул ${fmt(state.data.pool)} · ${new Date().toLocaleTimeString("ru-RU")}`, "ok");
      renderHeader(); renderMatches();
      if(state.lastCalc) calcCoupon();
      saveState();
      return;
    }catch(e){
      lastErr = e;
      console.warn("update fail", base, e);
    }
  }
  state.data.source = "error";
  chip.className = "chip err"; chip.textContent = "ошибка";
  setStatus("Не удалось обновить: "+(lastErr && lastErr.message || lastErr)+" · снимок", "err");
}

function switchPage(name){$$(".page").forEach(p=>p.classList.remove("active"));$$(".tab").forEach(t=>t.classList.remove("active"));$("#page-"+name).classList.add("active");$(`.tab[data-page="${name}"]`).classList.add("active");if(name==="coupon")renderCouponPage();if(name==="analytics")renderAnalytics();if(name==="learn")renderLearn();if(name==="mycoupons")renderSaved()}
$$(".tab").forEach(t=>t.addEventListener("click",()=>switchPage(t.dataset.page)));
$("#barOpenCoupon").onclick=()=>switchPage("coupon");
$("#barCalc").onclick=()=>{calcCoupon();switchPage("coupon")};
$("#btnRefresh").onclick=()=>{tryUpdate().catch(e=>setStatus(String(e),"err"))};
$("#btnApplySettings").onclick=()=>{state.settings.weightBK=clamp(+$("#setWeightBK").value,5,95);state.ensembleWeight=state.settings.weightBK/100;state.settings.temperature=clamp(+$("#setTemp").value,0.5,2);state.settings.bank=+$("#setBank").value||1000;state.settings.price=+$("#setPrice").value||50;state.settings.maxDoubles=clamp(+$("#setMaxDoubles").value,0,4);state.settings.commission=clamp(+$("#setComm").value,0,0.2);state.settings.dataUrl=($("#setDataUrl").value||"").trim();saveState();renderMatches();if(state.lastCalc)calcCoupon()};
$("#btnClearAll").onclick=()=>{state.picks=Array(15).fill(null).map(()=>[]);state.lastCalc=null;renderMatches()};
$("#stratFav").onclick=applyFavorites;$("#stratSmart").onclick=applySmartDoubles;$("#stratAnti").onclick=applyAntiPublic;$("#stratOpt").onclick=applyOptimumP9;$("#stratSkew").onclick=applySkewPlus;$("#stratEdge").onclick=applyEdge;
$("#btnSaveCoupon").onclick=saveCoupon;
$("#btnCopyCoupon").onclick=()=>{const labels=["1","X","2"];const txt=state.picks.map((s,i)=>`#${i+1}: ${s.map(o=>labels[o]).join("+")||"—"}`).join("\n");navigator.clipboard.writeText("ТотоЛаб Супер15 №"+state.data.id+"\n"+txt).then(()=>setStatus("Скопировано","ok"))};
$("#btnExportJSON").onclick=()=>{const blob=new Blob([JSON.stringify({picks:state.picks,data:state.data,calc:state.lastCalc},null,2)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="totolab-coupon.json";a.click()};
$("#btnWarmStart").onclick=warmStart;$("#btnManualResult").onclick=openManualResults;$("#btnFixLearn").onclick=fixAndLearn;$("#btnCloseModal").onclick=()=>$("#modalResults").classList.remove("open");
$("#btnRunBacktest").onclick=runBacktest;
$("#drawer").onclick=e=>{if(e.target===$("#drawer"))$("#drawer").classList.remove("open")};
$("#btnExportAll").onclick=()=>{const blob=new Blob([JSON.stringify({settings:state.settings,ensembleWeight:state.ensembleWeight,learnLog:state.learnLog,savedCoupons:state.savedCoupons},null,2)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="totolab-full.json";a.click()};
$("#btnImportJSON").onclick=()=>{const inp=document.createElement("input");inp.type="file";inp.accept=".json";inp.onchange=async()=>{try{const data=JSON.parse(await inp.files[0].text());if(data.picks){state.picks=data.picks;renderMatches();calcCoupon()}if(data.savedCoupons){state.savedCoupons=data.savedCoupons;renderSaved()}if(data.ensembleWeight!=null){state.ensembleWeight=data.ensembleWeight;state.settings.weightBK=Math.round(data.ensembleWeight*100)}saveState();setStatus("Импорт OK","ok")}catch(e){setStatus("Ошибка импорта","err")}};inp.click()};
loadState();
$("#setWeightBK").value=Math.round(state.ensembleWeight*100);
$("#setTemp").value=state.settings.temperature;
$("#setBank").value=state.settings.bank;
$("#setPrice").value=state.settings.price;
$("#setMaxDoubles").value=state.settings.maxDoubles;
$("#setComm").value=state.settings.commission;
$("#setDataUrl").value=state.settings.dataUrl||"https://raw.githubusercontent.com/tigrrostov2248-hash/FonBet-Grok/main/data.json";
renderHeader();renderMatches();renderLearn();
setInterval(updateTimer,30000);
setTimeout(()=>tryUpdate().catch(()=>{}),600);
setInterval(()=>{if(!document.hidden)tryUpdate().catch(()=>{})},5*60*1000);
