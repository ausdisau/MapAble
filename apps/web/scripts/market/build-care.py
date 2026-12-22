"""Attach public 30 September 2026 NDIA counts as historical references, not 2026 boundary estimates.

Inputs from the National Disability Insurance Agency. © National Disability Insurance Scheme Agency 2013.
CC BY 4.0. https://creativecommons.org/licenses/by/4.0/
Participants by LGA data (media/4237), active providers (media/4621). Provider totals describe
agency-managed payments to registered providers serving residents of a service district.
A value may be repeated across many LGAs. Never sum these values or interpret as local availability.
"""
import csv, collections, json, pathlib, re
base=pathlib.Path('.')
state={'1':'NSW','2':'VIC','3':'QLD','4':'SA','5':'WA','6':'TAS','7':'NT','8':'ACT','9':'OT'}
def rows(name,header):
    with (base/name).open(encoding='utf-8-sig',newline='') as f:
        data=csv.reader(f)
        assert next(data)==header.split(',')
        for row in data:
            if row and row[0]=='30SEP2026':
                assert len(row)==len(header.split(','))
                yield row

# Allow formatting differences only. Exclude unverified place renames, state changes, imprecise names and "Other".
def key(s,name):
    name=re.sub(r'(?: \((?:C|A|S|R|DC|M|T|RC|AC|RegC|B|NSW|SA|Tas\.?|Vic\.?|Qld)\))+$','',name.strip())
    if s=='NSW':
        name=re.sub(r' (?:Shire|Regional)$','',name)
    # ABS ASGS Edition 3 LGA change history, 2023 and 2025.
    name={('VIC','Moreland'):'Merri-bek', ('SA','Lower Eyre Peninsula'):'Lower Eyre'}.get((s,name),name)
    return s,re.sub(r'[-/ ]+',' ',name).casefold()

areas=collections.defaultdict(list)
for item in json.loads((base/'geo.json').read_text())['features']:
    a=item['attributes']
    code=a['LGA_CODE_2026']
    if not code.endswith(('9499','9799')) and code[0] in state and a['LGA_NAME_2026']!='Outside Australia':
        areas[key(state[code[0]],a['LGA_NAME_2026'])].append(code)
assert sum(map(len,areas.values()))==548

participants=collections.defaultdict(list)
for _,s,d,n,v in rows('ndia.csv','ReportDt,StateCd,RsdsInSrvcDstrctNm,LGANm2020,PrtcpntCnt'):
    if s not in state.values() or n.endswith(' - Other') or n=='Other':
        continue
    assert v=='<11' or (v.isdecimal() and int(v)>=11)
    participants[key(s,n)].append((v if v=='<11' else int(v),None if d in ('Other','ALL','') else d))
providers=collections.defaultdict(list)
for _,s,d,dis,age,supp,v in rows('care-providers.csv','RprtDt,StateCd,SrvcDstrctNm,DsbltyGrpNm,AgeBnd,SuppClass,PrvdrCnt'):
    if s in state.values() and d not in ('ALL','Other','') and dis==age==supp=='ALL':
        assert v.isdecimal() and int(v)>0
        providers[s,d].append(int(v))
out={}
for k,codes in areas.items():
    # Hold out areas affected by, or under review for, boundary changes in the NT.
    if set(codes) & {'71500','71700','72800','79399'}:
        continue
    if len(codes)!=1 or len(participants.get(k,[]))!=1:
        continue
    count,d=participants[k][0]
    totals=providers.get((k[0],d),[])
    out[codes[0]]=[count,d,totals[0] if len(totals)==1 else None]
assert out['16700']==[2652,'North Sydney',868] and out['10750']==[12894,'Western Sydney',2015]
print('rows',len(out),'suppressed',sum(x[0]=='<11' for x in out.values()),'provider links',sum(x[2]!=None for x in out.values()),'districts',len({(state[i[0]],x[1]) for i,x in out.items() if x[2]!=None}))
print('unmatched',[(k,a) for k,a in areas.items() if a[0] not in out])
print('no providers',[(c,x) for c,x in out.items() if x[2]==None])
(base/'care.json').write_text(json.dumps(out,sort_keys=True,separators=(',',':'))+'\n')
