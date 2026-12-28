"""Build data/ (gas, food and rest stops for the whole U.S.) from one OpenStreetMap file.
Get https://download.geofabrik.de/north-america/us-latest.osm.pbf, then: python build_places.py <file.osm.pbf> <output folder>   (needs `osmium`)
Output: one small file per half-degree square, rows of [kind, name, lat, lon, info, heading].
kind: r rest stop, g gas, f fast food, s restaurant. heading: the way traffic runs beside a rest stop (0-359), or -1 if unsure."""
import collections, json, math, os, sys, time
import osmium
SRC, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True)
N, W = osmium.osm.NODE, osmium.osm.WAY; T0 = time.time()
def log(*a): print(round(time.time() - T0), "s", *a, flush=True)
FOOD = {"fuel": "g", "fast_food": "f", "restaurant": "s"}
def kind(t): return "r" if t.get("highway") == "rest_area" else FOOD.get(t.get("amenity")) or ("g" if t.get("highway") == "services" and t.get("name") else None)
KEEP = ("name", "brand", "operator", "amenity", "highway", "access", "opening_hours", "toilets", "hgv", "shower", "cuisine")
def tags(o): return {k: o.tags[k] for k in KEEP if k in o.tags} | ({"gone": "1"} if any(t.k.startswith(("disused:", "abandoned:", "demolished:")) for t in o.tags) else {})
found, ways, roads, need = [], [], [], set()
for o in osmium.FileProcessor(SRC, W).with_filter(osmium.filter.KeyFilter("amenity", "highway")):
    if kind(o.tags): r = [n.ref for n in o.nodes]; ways.append((tags(o), r)); need.update(r)
    elif o.tags.get("highway") in ("motorway", "trunk") and (o.tags["highway"] == "motorway" or o.tags.get("oneway") == "yes") and o.tags.get("oneway") not in ("no", "-1"):
        r = [n.ref for n in o.nodes]; roads.append(r); need.update(r)
log(len(ways), "places drawn as shapes,", len(roads), "highway pieces,", len(need), "points needed")
spot = {}
for o in osmium.FileProcessor(SRC, N).with_filter(osmium.filter.IdFilter(need)): spot[o.id] = (o.location.lat, o.location.lon)
log(len(spot), "points found"); need = None
for o in osmium.FileProcessor(SRC, N).with_filter(osmium.filter.KeyFilter("amenity", "highway")):
    if kind(o.tags): found.append((tags(o), o.location.lat, o.location.lon))
for t, r in ways:
    p = [spot[i] for i in r if i in spot]
    if p: found.append((t, (min(a for a, _ in p) + max(a for a, _ in p)) / 2, (min(b for _, b in p) + max(b for _, b in p)) / 2))
log(len(found), "places")
# highway pieces near each rest stop
near = collections.defaultdict(list)
for t, la, lo in found:
    if kind(t) == "r":
        for i in (-1, 0, 1):
            for j in (-1, 0, 1): near[(math.floor(la * 50) + i, math.floor(lo * 50) + j)]
for r in roads:
    p = [spot[i] for i in r if i in spot]
    for a, b in zip(p, p[1:]):
        n = int(max(abs(a[0] - b[0]), abs(a[1] - b[1])) * 100) + 1
        for c in {(math.floor((a[0] + (b[0] - a[0]) * k / n) * 50), math.floor((a[1] + (b[1] - a[1]) * k / n) * 50)) for k in range(n + 1)}:
            if c in near: near[c].append((a, b))
def heading(la, lo):
    w, h, seen = math.cos(math.radians(la)) * 69.1, 69.0, []
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            for a, b in near.get((math.floor(la * 50) + i, math.floor(lo * 50) + j), ()):
                ax, ay, dx, dy = (a[1] - lo) * w, (a[0] - la) * h, (b[1] - a[1]) * w, (b[0] - a[0]) * h; L = dx * dx + dy * dy
                if L: k = max(0, min(1, -(ax * dx + ay * dy) / L)); seen.append((math.hypot(ax + k * dx, ay + k * dy), math.degrees(math.atan2(dx, dy)) % 360))
    if not seen: return -1
    d, head = min(seen); other = min((x for x, y in seen if 120 < abs((y - head + 180) % 360 - 180)), default=9)
    return -1 if d > .4 or other < d * 1.25 else round(head) % 360          # in the median, or not beside a highway: don't guess
TRUCK = {"love's", "pilot", "flying j", "ta", "ta express", "travelcenters of america", "petro", "petro stopping centers", "love's travel stop"}
BOUND = {"northbound": 0, "eastbound": 90, "southbound": 180, "westbound": 270}
cells, last, count, good, wrong = collections.defaultdict(list), collections.defaultdict(list), collections.Counter(), 0, []
found.sort(key=lambda x: -len(x[0]))                                       # the better-described copy of a duplicate comes first
for t, la, lo in found:
    k = kind(t)
    if t.get("access") in ("private", "no") or "gone" in t or (k == "g" and t.get("hgv") == "only"): continue
    nm = ((t.get("brand") if k == "g" else "") or t.get("name") or t.get("brand") or "").strip()[:60]; info, head = [], -1
    if k in "fs" and not nm: continue
    if k == "r":
        low = nm.lower(); wc = t.get("toilets"); info.append("Restrooms" if wc == "yes" else "No restrooms" if wc == "no" or "picnic" in low or "parking" in low else "Restrooms not confirmed")
        nm = nm or "Rest stop"; head = heading(la, lo)
        for word, want in BOUND.items():
            if word in low and head >= 0:
                if abs((head - want + 180) % 360 - 180) < 90: good += 1
                else: wrong.append((nm, round(la, 3), round(lo, 3), head)); head = -1    # the name and the map disagree: don't guess
    if k == "g":
        nm = nm or "Gas station"
        if nm.lower() in TRUCK or t.get("shower") == "yes": info.append("Truck stop. Ask about showers")
    if k in "fs" and t.get("cuisine"): info.append(t["cuisine"].split(";")[0].replace("_", " ").capitalize()[:30])
    hrs = t.get("opening_hours", "")
    if hrs in ("24/7", "Mo-Su 00:00-24:00"): info.append("Open 24 hours")
    elif 0 < len(hrs) <= 50: info.append("Hours: " + hrs)
    q = (k, nm.lower()[:5], round(la * 100), round(lo * 100))
    if any(abs(la - a) < .0022 and abs(lo - b) < .0026 and h == head for i in (-1, 0, 1) for j in (-1, 0, 1) for a, b, h in last.get((*q[:2], q[2] + i, q[3] + j), ())): continue
    last[q].append((la, lo, head)); count[k] += 1
    cells[f"{math.floor(la * 2)}_{math.floor(lo * 2)}"].append([k, nm, round(la, 4), round(lo, 4), ". ".join(info)] + ([head] if k == "r" else []))
size = 0
for c, rows in cells.items():
    rows.sort(key=lambda r: (r[0], r[2], r[3])); p = os.path.join(OUT, c + ".json")
    with open(p, "w", encoding="utf-8") as f: json.dump(rows, f, ensure_ascii=False, separators=(",", ":"))
    size += os.path.getsize(p)
json.dump(sorted(cells), open(os.path.join(OUT, "index.json"), "w"), separators=(",", ":"))
log(dict(count), len(cells), "files", round(size / 1e6, 1), "MB, largest", max(len(r) for r in cells.values()))
log("side of the road: names that say a direction agree", good, "disagree", len(wrong), wrong[:8])
