"""Assemble the reviewed December 2026 release. Run from apps/web after preparing the source extracts."""
from pathlib import Path
from openpyxl import load_workbook
import json,sys

stage=Path(sys.argv[1])
out=Path('lib/market')
out.mkdir(parents=True,exist_ok=True)
def read(name):
    return json.loads((stage/(name+".json")).read_text())
def emit(filename,name,rows,kind):
    s='// Derived public aggregates. Sources, dates and credits in docs/modules/national-market.md.\n'
    s+='import type { '+kind+' } from "./types";\n'
    s+='export const '+name+':readonly '+kind+'[] = [\n'
    s+=''.join('  '+json.dumps(r,ensure_ascii=False,separators=(',',':'))+',\n' for r in rows)
    (out/(filename+'.ts')).write_text(s+'];\n')
areas=read('land')
census,care,employment,housing,transport,sites,shapes=map(read,['census','care','employment','housing','transport','sites','outlines'])
pop={str(r[2]):r[6] for r in list(load_workbook(stage/'pop.xlsx',read_only=True,data_only=True)['Table 1'].values)[5:-4]}
assert len(areas)==548 and set(areas)==set(pop)==set(employment)==set(shapes)
assert sum(pop.values())==27613654 and sum(housing.values())==72468
assert all(set(x)<=set(areas) for x in [care,housing,transport,sites])
assert len(census)==547 and len(care)==531
rows=[]
for code,(name,hospitals,roads,medical) in sorted(areas.items()):
    # Cautious historical joins. No allocation of the former East Arnhem to successor areas.
    old=None if code in ['71500','71700','72800','79399'] else '25250' if code=='24700' else code
    facts=census.get(old,{})
    assert old is None or facts
    employers=employment[code]
    stops=transport.get(code,{})
    rows.append([code,name,pop[code],old,*care.get(code,[None,None,None]),employers['employers'],employers['healthEmployers'],
      housing.get(code),hospitals,sites.get(code,0),roads,medical,
      *[stops.get(k) for k in ('stops','yes','no','unknown')],
      *[facts.get(k) for k in ('need','population','noCar','dwellings','rented','tenureTotal','unemployed','labourForce','unpaid','commuters')]])
for i in range(4):
    emit('areas-'+str(i),'batch'+str(i),rows[i*137:(i+1)*137],'RecordRow')
emit('outlines','shapes',[[k,*v] for k,v in sorted(shapes.items())],'Outline')
emit('sda','sda',read('sda'),'Accommodation')
