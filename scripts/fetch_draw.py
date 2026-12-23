#!/usr/bin/env python3
"""Fetch current Fonbet Super15 draw from super15.ru + totobrief.com -> data.json"""
import re, json, html as H, urllib.request
from datetime import datetime, timezone

UA = "Mozilla/5.0 (compatible; TotoLab/1.0; +https://github.com/tigrrostov2248-hash/FonBet-Grok)"

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "ignore")

def parse_num(s):
    return int(re.sub(r"[^0-9]", "", s) or "0")

def parse_float(s):
    return float(s.replace(",", ".").replace(" ", ""))

def clean_team(s):
    for sep in ["—", "–", " - "]:
        if sep in s:
            a, b = s.split(sep, 1)
            return a.strip(), b.strip()
    return s.strip(), ""

def parse_super15(html):
    rows = re.findall(r"<tr[^>]*>(.*?)</tr>", html, re.S | re.I)
    all_m = []
    for r in rows:
        cells = re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", r, re.S | re.I)
        texts = [re.sub(r"<[^>]+>", " ", c) for c in cells]
        texts = [H.unescape(re.sub(r"\s+", " ", t)).strip() for t in texts]
        texts = [t for t in texts if t]
        if texts and texts[0].isdigit() and len(texts) >= 10:
            all_m.append(texts)
    # Prefer block without scores (open draw); else last 15
    open_block = []
    for chunk_start in range(0, len(all_m), 15):
        chunk = all_m[chunk_start:chunk_start + 15]
        if len(chunk) < 15:
            continue
        scored = sum(1 for m in chunk if re.match(r"^\d+:\d+$", m[4].replace(" ", "")))
        if scored == 0:
            open_block = chunk
            break
    if not open_block and len(all_m) >= 15:
        open_block = all_m[-15:]
    matches = []
    for m in open_block:
        home, away = clean_team(m[3])
        bk = [round(float(m[5]), 1), round(float(m[6]), 1), round(float(m[7]), 1)]
        pool = [round(float(m[8]), 1), round(float(m[9]), 1), round(float(m[10]), 1)]
        mm = re.match(r"(\d+)\.(\d+)\s+(\d+:\d+)", m[1])
        if not mm:
            continue
        day, month, tp = int(mm.group(1)), int(mm.group(2)), mm.group(3)
        year = datetime.now().year
        matches.append({
            "n": int(m[0]),
            "home": home,
            "away": away,
            "league": m[2],
            "time": f"{year}-{month:02d}-{day:02d}T{tp}:00+03:00",
            "pool": pool,
            "bk": bk,
            "pin": bk[:],
        })
    return matches

def parse_totobrief_list(html):
    # First open or accepting draw
    # | [Супер15 Фонбет №76](url) | 76 | Прием ставок | ... | 2026-12-24 15:00:00 | pool | jackpot |
    m = re.search(
        r"results/fonbet/(\d+)[^\n]*?№\s*(\d+)[^\n]*?(Прием ставок|Расчет|open)[^\n]*?(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})[^\n]*?([\d\s]+)\s*₽[^\n]*?([\d\s]+)\s*₽",
        html, re.I,
    )
    if not m:
        # simpler table parse
        m2 = re.search(r"fonbet/(\d+)\"[^>]*>\s*Супер15 Фонбет №(\d+)", html)
        if m2:
            return {"internal": m2.group(1), "id": int(m2.group(2))}
        return None
    return {
        "internal": m.group(1),
        "id": int(m.group(2)),
        "status": m.group(3),
        "closeAt": m.group(4).replace(" ", "T") + "+03:00",
        "pool": parse_num(m.group(5)),
        "jackpot": parse_num(m.group(6)),
    }

def parse_totobrief_draw(html):
    out = {}
    for key, field in [
        ("Тираж №", "id"),
        ("Джекпот", "jackpot"),
        ("Пул", "pool"),
        ("Призовой фонд", "fund"),
        ("Сложность", "difficulty"),
        ("Число принятых купонов", "coupons"),
        ("Число ставок", "stakes"),
        ("Дата", "closeAt"),
    ]:
        mm = re.search(rf"{key}</td>\s*<td>([^<]+)", html)
        if not mm:
            continue
        val = mm.group(1).strip()
        if field in ("jackpot", "pool", "fund", "coupons", "stakes", "id"):
            out[field] = parse_num(val)
        elif field == "difficulty":
            out[field] = parse_float(val)
            out["difficultyScore"] = int(round(out[field] * 10)) if out[field] < 20 else int(out[field])
        elif field == "closeAt":
            out[field] = val.replace(" ", "T") + "+03:00" if "T" not in val else val
    return out

def main():
    s15 = get("https://super15.ru/")
    matches = parse_super15(s15)
    if len(matches) != 15:
        raise SystemExit(f"super15: expected 15 matches, got {len(matches)}")

    meta = {"id": 0, "pool": 0, "jackpot": 2000000, "fund": 0, "coupons": 0, "stakes": 0,
            "difficulty": 9.0, "difficultyScore": 70, "closeAt": matches[0]["time"]}

    try:
        lst = get("https://totobrief.com/results/fonbet")
        info = parse_totobrief_list(lst)
        if info and info.get("internal"):
            detail = get(f"https://totobrief.com/results/fonbet/{info['internal']}")
            d = parse_totobrief_draw(detail)
            meta.update({k: v for k, v in d.items() if v})
            if info.get("id"):
                meta["id"] = info["id"]
    except Exception as e:
        print("totobrief warn:", e)

    if not meta.get("id"):
        # fallback: day number heuristic from match dates
        meta["id"] = int(datetime.now().strftime("%j")) % 1000

    data = {
        "id": meta["id"],
        "status": "open",
        "closeAt": meta.get("closeAt") or matches[0]["time"],
        "pool": meta.get("pool") or 0,
        "jackpot": meta.get("jackpot") or 2000000,
        "fund": meta.get("fund") or int((meta.get("pool") or 0) * 0.9),
        "coupons": meta.get("coupons") or 0,
        "stakes": meta.get("stakes") or 0,
        "difficulty": meta.get("difficulty") or 9.0,
        "difficultyScore": meta.get("difficultyScore") or 70,
        "commission": 0.10,
        "source": "super15+totobrief",
        "updatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "fundShares": {"9": 0.32, "10": 0.18, "11": 0.10, "12": 0.10, "13": 0.10, "14": 0.10, "15": 0.10},
        "matches": matches,
    }

    path = "data.json"
    new = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    try:
        old = open(path, encoding="utf-8").read()
    except FileNotFoundError:
        old = ""
    # compare without updatedAt
    def strip_ts(s):
        return re.sub(r'"updatedAt":\s*"[^"]+"', '"updatedAt":""', s)
    if strip_ts(old) == strip_ts(new):
        print("no change")
        return
    open(path, "w", encoding="utf-8").write(new)
    print(f"updated tirazh №{data['id']} pool={data['pool']}")

if __name__ == "__main__":
    main()
