import shapely, json, re, collections
from pathlib import Path
features=json.loads(Path("geo-full.json").read_text())['features']
polygons={f['properties']['LGA_CODE_2026']:shapely.geometry.shape(f['geometry']) for f in features if f['geometry']}
assert len(polygons)==548
tree=shapely.STRtree(list(polygons.values()))
keys=list(polygons)
counts=collections.Counter()
html=Path("cp-map").read_text()
pairs=re.findall(r'toilets\[\d+\] = \{\s*lat:\s*(-?\d+\.\d+),\s*lng:\s*(\d+\.\d+)',html)
assert len(pairs)==len(re.findall(r'toilets\[\d+\] =',html))==434
for lat,lng in set(pairs):
 hits=tree.query(shapely.Point(float(lng),float(lat)),predicate='within')
 if len(hits)==1:counts[keys[hits[0]]]+=1
print(len(pairs),len(set(pairs)),sum(counts.values()),len(counts),counts['16700'])
Path('sites.json').write_text(json.dumps(counts))
