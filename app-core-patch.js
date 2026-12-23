// Patch: ensemble = weight*BK + (1-weight)*POOL (Pin only if differs from BK)
(function () {
  if (typeof ensembleProbs !== "function") return;
  ensembleProbs = function (m) {
    const w = state.ensembleWeight;
    const t = state.settings.temperature;
    const bk = (m.bk || [33, 33, 34]).map(x => x / 100);
    const pool = (m.pool || [33, 33, 34]).map(x => x / 100);
    const pinRaw = (m.pin || m.bk || [33, 33, 34]).map(x => x / 100);
    // if pin ≈ bk, use pool as second source (otherwise pin is useless copy)
    const diff = pinRaw.reduce((s, p, i) => s + Math.abs(p - bk[i]), 0);
    const second = diff < 0.02 ? pool : pinRaw;
    const mixed = bk.map((b, i) => w * b + (1 - w) * second[i]);
    return softmaxTemp(
      mixed.map(x => x * 100),
      t
    );
  };
})();
