import json,shapely
from pathlib import Path
f=json.loads(Path("geo-full.json").read_text())['features']
def project(lon,lat):
 return (round((lon-95)*9),round((-lat-7)*10))
def path(r):
 p=[]
 for x,y in r.coords:
  point='%s,%s'%project(x,y)
  if not p or p[-1]!=point:p.append(point)
 return 'M'+' '.join(p)+'Z' if len(set(p))>=3 else ''
out={}
for row in f:
 code=row['properties']['LGA_CODE_2026']
 if not row['geometry']:continue
 g=shapely.geometry.shape(row['geometry'])
 full=sorted(shapely.get_parts(g),key=lambda p:-p.area)
 pin=full[0].representative_point()
 simple=g.simplify(.14,preserve_topology=False)
 parts=[x for x in shapely.get_parts(simple) if x.geom_type=='Polygon'] or [full[0].simplify(.08,preserve_topology=True)]
 d=''.join(path(x.exterior)+''.join(path(r) for r in x.interiors) for x in parts)
 out[code]=[*project(pin.x,pin.y),d]
print(len(out),len(json.dumps(out)),sum(1 for x in out.values() if not x[2]),out["16700"])
Path("outlines.json").write_text(json.dumps(out,separators=(',',':')))
