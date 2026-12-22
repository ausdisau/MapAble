"""NDIA SDA statistics at 30 September 2026. 2016 SA3 by state. © National Disability Insurance Scheme Agency 2013.
Creative Commons Attribution 4.0. https://creativecommons.org/licenses/by/4.0/
Source files from dataresearch.ndis.gov.au/media/{id}/download?attachment=
4616 participant demand and usage, 4618 enrolled dwellings. Rules 4617, 4620.
Aggregates by state and SA3 title across all design and building types. Never infer missing cells as zero.
Counts of enrolled dwellings do not establish vacancy or capacity. No subtraction of dwelling and person counts.
"""
from pathlib import Path
import csv, json, collections
base=Path('.')
cells=collections.defaultdict(list)
regions={}
columns={
    '4616':'RprtDt,State,SA4Rgn,SA3Rgn,RmtnsDsc,SDASts,SDAElgblDsgnCatgry,SDAElgblBldTyp,PrtcpntCnt',
    '4618':'RprtDt,State,SA4Rgn,SA3Rgn,RmtnsDsc,DsnCtgry,BldngTyp,MxRsdnts,SDATyp,DwlgnAgeBnd,EnrlmntYr,EnrldLastQtr,DwellingCnt',
}
for source,header in columns.items():
    with (base/('sda-'+source+'.csv')).open(encoding='utf-8-sig',newline='') as stream:
        data=csv.reader(stream)
        assert next(data)==header.split(',')
        for row in data:
            if not row or row[0]!='30Sep2026':
                continue
            assert len(row)==len(header.split(','))
            _,state,sa4,sa3,*_=row
            assert state in {'NSW','VIC','QLD','SA','WA','NT','ACT','TAS'}
            if sa3 in ('','Other','Missing','Unknown','ALL'):
                continue
            region=(state,sa3)
            assert regions.setdefault(region,sa4)==sa4
            key={'1. SDA in use':0,'2. SDA eligible - not yet using':1}[row[5]] if source=='4616' else 2
            raw=row[-1].strip()
            assert raw in ('<11','n.p.') or raw.isdecimal() and int(raw)>0
            cells[region,key].append(int(raw) if raw.isdecimal() else None)
def total(values):
    if not values or None in values:
        return None
    return sum(values)
rows=[[*region,*[total(cells.get((region,i))) for i in range(3)]] for region in sorted(regions)]
assert ['NSW','Ryde - Hunters Hill',229,58,147] in rows
print('Rows',len(rows),'complete',sum(None not in row for row in rows))
for i in range(2,5):
    print('metric',i,'numeric',sum(row[i]!=None for row in rows),'sum of available',sum(row[i] for row in rows if row[i]!=None))
print([row for row in rows if None in row][:10])
(base/'sda.json').write_text(json.dumps(rows,separators=(',',':'))+'\n')
