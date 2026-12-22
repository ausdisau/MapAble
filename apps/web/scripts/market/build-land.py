import json,collections,shapely
from python_calamine import CalamineWorkbook as Workbook
from pathlib import Path
g=json.loads(Path("geo.json").read_text())
names={f["attributes"]["LGA_CODE_2026"]:f["attributes"]["LGA_NAME_2026"] for f in g['features'] if f['attributes']['LGA_CODE_2026'].isdigit() and not f['attributes']['LGA_CODE_2026'].endswith(('9499','9799'))}
assert len(names)==548
def rows(name):
 b=Workbook.from_path(name+".xlsx")
 it=b.get_sheet_by_index(0)
 yield from it.iter_rows()
lga,mb=rows('LGA'),rows('MB')
assert next(lga)[:2]==['MB_CODE_2026','LGA_CODE_2026'] and next(mb)[:2]==['MB_CODE_2026','MB_CATEGORY_2026']
mapping={str(row[0]):(str(row[1]),row[-1]) for row in lga if str(row[1]) in names}
areas=collections.defaultdict(collections.Counter)
for row in mb:
 if str(row[0]) not in mapping:continue
 code,km=mapping.pop(str(row[0]))
 areas[code][row[1]]+=float(km)
assert not mapping and set(areas)==set(names)
print(sum(areas.values(),collections.Counter()),areas['16700'],flush=True)
features=json.loads(Path("geo-full.json").read_text())['features']
polygons={f['properties']['LGA_CODE_2026']:shapely.geometry.shape(f['geometry']) for f in features if f['geometry']}
assert set(polygons)==set(names)
tree=shapely.STRtree(list(polygons.values()))
keys=list(polygons)
hospital=json.loads(Path("hospitals.json").read_text())
counts=collections.Counter()
missing=0
seen=set()
for row in hospital["result"]:
 if row['reporting_unit_type']['reporting_unit_type_code']!='H' or row['closed'] or row['private']:continue
 assert row["reporting_unit_code"] not in seen
 seen.add(row["reporting_unit_code"])
 if row.get('latitude') is None or row.get('longitude') is None:
  missing+=1; continue
 hits=tree.query(shapely.Point(row['longitude'],row['latitude']),predicate='within')
 if len(hits)==1:counts[keys[hits[0]]]+=1
 else:missing+=1
print(len(counts),sum(counts.values()),missing,counts['16700'],flush=True)
assert sum(counts.values())+missing==len(seen)
Path('land.json').write_text(json.dumps({k:[v,counts[k],round(areas[k]['Transport']*100,2),round(areas[k]['Hospital/Medical']*100,2)] for k,v in sorted(names.items())},separators=(',',':')))
