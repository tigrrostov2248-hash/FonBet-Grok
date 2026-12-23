// Real archive backtest + auto-learn
state.archive = state.archive || [];
if (state.archiveEmbedded && state.archiveEmbedded.length && !state.archive.length) {
  state.archive = state.archiveEmbedded.slice();
}

const ARCHIVE_URLS = [
  "https://raw.githubusercontent.com/tigrrostov2248-hash/FonBet-Grok/main/archive.json",
  "https://cdn.jsdelivr.net/gh/tigrrostov2248-hash/FonBet-Grok@main/archive.json"
];

async function loadArchive() {
  if (state.archive && state.archive.length >= 5) return state.archive;
  if (state.archiveEmbedded && state.archiveEmbedded.length) {
    state.archive = state.archiveEmbedded.slice();
    return state.archive;
  }
  for (const base of ARCHIVE_URLS) {
    try {
      const r = await fetch(base + (base.includes("?") ? "&" : "?") + "t=" + Date.now(), {
        cache: "no-store",
        mode: "cors"
      });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const data = await r.json();
      if (!Array.isArray(data) || !data.length || data[0] === undefined) throw new Error("bad archive");
      if (typeof data === "string") throw new Error("placeholder");
      state.archive = data;
      return data;
    } catch (e) {
      console.warn("archive fetch", e);
    }
  }
  return state.archive || [];
}

function soft100(arr) {
  const p = (arr || [33, 33, 34]).map(x => (x > 1 ? x / 100 : x));
  const s = p.reduce((a, b) => a + b, 0) || 1;
  return p.map(x => x / s);
}

function mixProbs(m, w) {
  const bk = soft100(m.bk);
  const pool = soft100(m.pool);
  const mixed = bk.map((b, i) => w * b + (1 - w) * pool[i]);
  const s = mixed.reduce((a, b) => a + b, 0) || 1;
  return mixed.map(x => x / s);
}

function archiveLogloss(w) {
  let total = 0, n = 0;
  for (const d of state.archive || []) {
    for (const m of d.matches || []) {
      if (m.outcome == null) continue;
      total += logloss(mixProbs(m, w), m.outcome);
      n++;
    }
  }
  return n ? total / n : null;
}

function fitWeightFromArchive() {
  if (!state.archive || !state.archive.length) return null;
  let bestW = 0.5, best = 1e9, samples = 0;
  for (let w = 0.05; w <= 0.95 + 1e-9; w += 0.05) {
    const ll = archiveLogloss(w);
    if (ll != null && ll < best) {
      best = ll;
      bestW = Math.round(w * 100) / 100;
    }
  }
  for (const d of state.archive) {
    for (const m of d.matches || []) if (m.outcome != null) samples++;
  }
  if (!samples) return null;
  return { weight: bestW, logloss: best, samples };
}

function autoLearnFromArchive() {
  try {
    if (!state.archive || state.archive.length < 3) {
      if (state.archiveEmbedded && state.archiveEmbedded.length) {
        state.archive = state.archiveEmbedded.slice();
      }
    }
    const fit = fitWeightFromArchive();
    if (!fit) {
      setStatus("Архив пуст — нечего учить", "err");
      alert("Архив пуст. Обнови страницу (hard refresh) и попробуй снова.");
      return;
    }
    state.ensembleWeight = fit.weight;
    state.settings.weightBK = Math.round(fit.weight * 100);
    const el = document.querySelector("#setWeightBK");
    if (el) el.value = state.settings.weightBK;
    state.learnLog = state.learnLog || [];
    state.learnLog.unshift({
      tirazh: "archive",
      weight: fit.weight,
      loglossBK: fit.logloss.toFixed(3),
      loglossPin: fit.logloss.toFixed(3),
      note: "auto-fit " + state.archive.length + " тиражей, n=" + fit.samples
    });
    state.learnLog = state.learnLog.slice(0, 60);
    if (typeof saveState === "function") saveState();
    if (typeof renderLearn === "function") renderLearn();
    if (typeof renderMatches === "function") renderMatches();
    if (state.lastCalc && typeof calcCoupon === "function") calcCoupon();
    const msg =
      "Обучено: вес БК " +
      (fit.weight * 100).toFixed(0) +
      "% (vs пул), log-loss " +
      fit.logloss.toFixed(3) +
      ", матчей " +
      fit.samples;
    setStatus(msg, "ok");
    alert(msg + "\n\nВес применён к прогнозам. Смотри вкладку Обучение и Тираж.");
  } catch (e) {
    console.error(e);
    setStatus("Ошибка обучения: " + (e.message || e), "err");
    alert("Ошибка обучения: " + (e.message || e));
  }
}

function strategyPicksOnDraw(d, name) {
  const picks = [];
  for (const m of d.matches) {
    const ens = mixProbs(m, state.ensembleWeight);
    const pool = soft100(m.pool);
    if (name === "anti") {
      const ratio = ens.map((e, i) => e / Math.max(pool[i], 0.01));
      picks.push(ratio.indexOf(Math.max(...ratio)));
    } else if (name === "pool") {
      picks.push(pool.indexOf(Math.max(...pool)));
    } else {
      picks.push(ens.indexOf(Math.max(...ens)));
    }
  }
  return picks;
}

function runBacktestReal() {
  const el = document.querySelector("#backtestResults");
  if (!el) return;
  el.innerHTML = '<p class="muted">Считаю по архиву…</p>';

  Promise.resolve()
    .then(() => loadArchive())
    .then(arch => {
      if (!arch || !arch.length) {
        el.innerHTML = '<p class="err">Архив недоступен. Сделай hard refresh.</p>';
        return;
      }
      const names = [
        { id: "fav", title: "Фавориты (эвс)" },
        { id: "anti", title: "Анти-публика" },
        { id: "pool", title: "Фавориты пула" }
      ];
      let html =
        '<p class="muted mb8">Тиражей в архиве: <b>' +
        arch.length +
        "</b></p>";
      html +=
        "<table><tr><th>Стратегия</th><th>Тиражей</th><th>Сред. угад.</th><th>9+</th><th>ROI≈</th></tr>";
      for (const s of names) {
        let used = 0,
          sumC = 0,
          hit9 = 0,
          sumEv = 0,
          sumCost = 0;
        for (const d of arch) {
          const outs = (d.matches || []).map(m => m.outcome);
          if (outs.length !== 15 || outs.some(o => o == null)) continue;
          const picks = strategyPicksOnDraw(d, s.id).map(o => [o]);
          const c = outs.reduce((a, o, i) => a + (picks[i][0] === o ? 1 : 0), 0);
          used++;
          sumC += c;
          if (c >= 9) hit9++;
          const cost = 50;
          sumCost += cost;
          const fund = d.fund || d.pool * 0.9 || 0;
          if (c >= 9) {
            const share = { 9: 0.32, 10: 0.18, 11: 0.1, 12: 0.1, 13: 0.1, 14: 0.1, 15: 0.1 }[c] || 0.1;
            const winners = Math.max(1, Math.round((d.stakes || 100000) * share * 0.12));
            let pay = (fund * share) / (winners + 1);
            if (c === 15) pay += (d.jackpot || 0) / (winners + 1);
            sumEv += pay - cost;
          } else sumEv -= cost;
        }
        const avg = used ? sumC / used : 0;
        const h9 = used ? hit9 / used : 0;
        const roi = sumCost ? sumEv / sumCost : 0;
        html +=
          "<tr><td>" +
          s.title +
          "</td><td>" +
          used +
          "</td><td>" +
          avg.toFixed(1) +
          "</td><td>" +
          (h9 * 100).toFixed(0) +
          "%</td><td class=\"" +
          (roi >= 0 ? "ok" : "err") +
          "\"">" +
          (roi * 100).toFixed(0) +
          "%</td></tr>";
      }
      html +=
        '</table><p class="muted mt8">ROI грубый (1×50₽). Комиссия ~10% — минус нормален.</p>';
      const fit = fitWeightFromArchive();
      if (fit) {
        html +=
          '<p class="mt8">Оптимальный вес БК (vs пул): <b>' +
          (fit.weight * 100).toFixed(0) +
          "%</b> · ll " +
          fit.logloss.toFixed(3) +
          '<br><button type="button" id="btnAutoLearn" class="primary" style="min-height:40px;margin-top:8px;width:100%">Применить обучение</button></p>';
      }
      el.innerHTML = html;
    })
    .catch(e => {
      el.innerHTML = '<p class="err">Ошибка: ' + (e.message || e) + "</p>";
    });
}

// Event delegation — works even after innerHTML rebuild
document.addEventListener("click", function (e) {
  const t = e.target;
  if (!t) return;
  if (t.id === "btnAutoLearn" || (t.closest && t.closest("#btnAutoLearn"))) {
    e.preventDefault();
    autoLearnFromArchive();
  }
});

function runBacktest() {
  runBacktestReal();
}

const _warmStartOrig = typeof warmStart === "function" ? warmStart : null;
warmStart = function () {
  if (state.archiveEmbedded && state.archiveEmbedded.length && !(state.archive && state.archive.length)) {
    state.archive = state.archiveEmbedded.slice();
  }
  if (state.archive && state.archive.length) {
    autoLearnFromArchive();
    return;
  }
  loadArchive().then(a => {
    if (a && a.length) autoLearnFromArchive();
    else if (_warmStartOrig) _warmStartOrig();
    else alert("Архив не загрузился");
  });
};

setTimeout(() => {
  loadArchive().then(a => console.log("archive ready", a && a.length));
}, 500);
