"""Build sights/ (sightseeing spots for the whole U.S.) from one OpenStreetMap file.
Usage: python build_sights.py <file.osm.pbf> <output folder>   (needs `osmium`; same download as build_places.py)
Only places with their own Wikipedia or Wikidata entry, which keeps out most small ones.
Output: one file per half-degree square, rows of [name, lat, lon, what it is, rank, reach]. rank: 3 national park or similar, 2 well known, 1 the rest.
reach: how many miles the place stretches from its middle, so a big park still counts as near a road that runs along its edge."""
import collections, json, math, os, re, sys, time
import osmium
SRC, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True); T0 = time.time()
def log(*a): print(round(time.time() - T0), "s", *a, flush=True)
NATIONAL = re.compile(r"\bNational (Park|Monument|Seashore|Lakeshore|Memorial|Military Park|Battlefield|Historic(al)? (Park|Site)|Recreation Area|Preserve|Scenic Area)\b")
STATE = re.compile(r"\bState (Park|Historic(al)? (Park|Site)|Natural Area|Beach|Recreation Area)\b|\bTribal Park\b")
TOUR = {"museum": "Museum", "zoo": "Zoo", "aquarium": "Aquarium", "theme_park": "Theme park", "attraction": "Attraction", "viewpoint": "Viewpoint"}
PARKED = re.compile(r"^[A-Z]{1,4}[- ]?\d+[A-Z]?\d*$")  # a parked tank or plane known only by its model, like M60
RENAME = {"Barringer Crater": "Meteor Crater"}  # what people call it
EXTRA = [("The Alamo", ("Museum", 2), 29.426, -98.4861, 0)]  # famous places the map tags in a way the rules miss
OLD = {"fort": "Historic fort", "battlefield": "Battlefield", "archaeological_site": "Ancient site", "ship": "Historic ship", "castle": "Historic house", "monument": "Monument"}
def sight(t):
    """(what it is, rank) or None"""
    nm = t.get("name", "")
    if not nm or len(nm) > 80 or PARKED.match(nm) or t.get("access") in ("private", "no") or "wikidata" not in t and "wikipedia" not in t: return None
    if any(k.startswith(("disused:", "abandoned:", "demolished:", "removed:", "was:")) for k in t) or t.get("disused") == "yes" or t.get("attraction") == "animal" or "species" in t: return None
    area = t.get("boundary") in ("national_park", "protected_area") or t.get("leisure") in ("park", "nature_reserve") or t.get("tourism") in TOUR or "historic" in t
    m = NATIONAL.search(nm)
    if area and m: return "National " + m.group(1).lower(), 3
    if area and STATE.search(nm): return "State park or site", 2
    w = "wikipedia" in t; k = t.get("tourism")
    if k in TOUR: return TOUR[k], 2 if w and k != "viewpoint" else 1
    if t.get("historic") in OLD and w: return OLD[t["historic"]], 1
    if t.get("man_made") == "lighthouse" and w: return "Lighthouse", 1
    if t.get("waterway") == "waterfall": return "Waterfall", 1
    if t.get("natural") in ("arch", "cave_entrance", "geyser") : return {"arch": "Natural arch", "cave_entrance": "Cave", "geyser": "Geyser"}[t["natural"]], 1
    return None
KEYS = osmium.filter.KeyFilter("wikidata", "wikipedia"); ent = osmium.osm
rel, ways, need = [], {}, set()
for o in osmium.FileProcessor(SRC, ent.RELATION).with_filter(KEYS):
    s = sight(dict((t.k, t.v) for t in o.tags))
    if s: r = [m.ref for m in o.members if m.type == "w" and m.role in ("outer", "")]; rel.append((o.tags["name"], s, r)); need.update(r)
log(len(rel), "large places,", len(need), "outline pieces")
own, nodes = [], set()
for o in osmium.FileProcessor(SRC, ent.WAY).with_filter(KEYS):
    s = sight(dict((t.k, t.v) for t in o.tags))
    if s: r = [n.ref for n in o.nodes]; own.append((o.tags["name"], s, r)); nodes.update(r)
if need:
    for o in osmium.FileProcessor(SRC, ent.WAY).with_filter(osmium.filter.IdFilter(need)): r = [n.ref for n in o.nodes][::5]; ways[o.id] = r; nodes.update(r)
log(len(own), "drawn places,", len(nodes), "points needed")
spot, rows = {}, []
if nodes:
    for o in osmium.FileProcessor(SRC, ent.NODE).with_filter(osmium.filter.IdFilter(nodes)): spot[o.id] = (o.location.lat, o.location.lon)
for o in osmium.FileProcessor(SRC, ent.NODE).with_filter(KEYS):
    s = sight(dict((t.k, t.v) for t in o.tags))
    if s: rows.append((o.tags["name"], s, o.location.lat, o.location.lon, 0))
def shape(name, s, refs):
    p = [spot[i] for i in refs if i in spot]
    if not p: return
    a, b, c, d = min(x for x, _ in p), max(x for x, _ in p), min(y for _, y in p), max(y for _, y in p); la, lo = (a + b) / 2, (c + d) / 2
    if d - c < 5: rows.append((name, s, la, lo, min(40, round(min((b - a) * 69, (d - c) * 69 * math.cos(math.radians(la))) / 2, 1))))
for n, s, r in own: shape(n, s, r)
for n, s, r in rel: shape(n, s, [i for w in r for i in ways.get(w, ())])
rows = [(RENAME.get(r[0], r[0]), *r[1:]) for r in rows] + EXTRA
rows.sort(key=lambda r: (-r[1][1], -r[4])); cells, seen, count = collections.defaultdict(list), collections.defaultdict(list), collections.Counter()
for n, (what, rank), la, lo, reach in rows:
    if any(abs(la - a) < .3 and abs(lo - b) < .3 for a, b in seen[n.lower()]): continue
    seen[n.lower()].append((la, lo)); count[rank] += 1
    cells[f"{math.floor(la * 2)}_{math.floor(lo * 2)}"].append([n, round(la, 4), round(lo, 4), what, rank, reach])
size = 0
for c, r in cells.items():
    p = os.path.join(OUT, c + ".json"); json.dump(r, open(p, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":")); size += os.path.getsize(p)
json.dump(sorted(cells), open(os.path.join(OUT, "index.json"), "w"), separators=(",", ":"))
log(dict(count), len(cells), "files", round(size / 1e6, 2), "MB, largest", max(map(len, cells.values())))
