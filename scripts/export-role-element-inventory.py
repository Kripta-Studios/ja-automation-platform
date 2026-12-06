"""Export the disposable browser audit. Usage: py scripts/export-role-element-inventory.py RUN_DIR DEST_DIR."""
import csv
import gzip
import json
import re
import hashlib
from collections import defaultdict
import sys
from collections import Counter
from pathlib import Path
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter

run, dest = map(Path, sys.argv[1:3])
dest.mkdir(parents=True, exist_ok=True)
roles = ('owner', 'worker', 'chief')
data = [json.loads((run / (r + '.json')).read_text(encoding='utf-8-sig')) for r in roles]
columns = ['elementId','role','route','state','selector','context','kind','tag','inputType','label','expected','clicked','observed','status','href','ownerControl','disabled','expanded','equivalentClickId','targetRendered','publishedView','reviewClass','nearbyControls','valueType']
w = Workbook()
summary = w.active
summary.title = 'Coverage'
totals = Counter()

def safe(value):
    # All strings, including fixture text starting with "=", are evidence, never workbook formulas.
    if isinstance(value, str):
        value = re.sub(r'[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}', '[fixture email]', value)
    if isinstance(value, str) and value.startswith(('=', '+', '-', '@')):
        return "'" + value
    return value

def decorate(sheet, widths):
    sheet.freeze_panes='C2' if sheet.title in roles else 'A2'
    sheet.auto_filter.ref=sheet.dimensions
    for cell in sheet[1]:
        cell.font=Font(color='FFFFFF',bold=True)
        cell.fill=PatternFill('solid',fgColor='274860')
    for i, size in enumerate(widths,1):
        sheet.column_dimensions[get_column_letter(i)].width=size

summary.append(['Role','Screens reached','Element observations','Clicked rows','Pass','Gap','Unverified','Amount / duration observations'])
scope=w.create_sheet('Template scope')
scope.append(['Role','Source page template','Outcome','Reason or evidence'])
src=Path(__file__).resolve().parents[1]/'apps/portal/src/routes/app'
section_names='time reports expenses projects pay documents notifications profile planning approvals billing finance ledger accounting audit'.split()
templates={'/'+name for name in section_names}
for page in src.rglob('+page.svelte'):
    part=page.parent.relative_to(src).as_posix()
    if part in ('[section]','[...rest]'): continue
    templates.add('/' if part=='.' else '/'+part.replace('[id]',':id').replace('[token]',':token'))
for result in data:
    reached={r['route'].split('?')[0] for r in result['screens'] if r['http']==200}
    for template in sorted(templates):
        if template in reached: status,note='Rendered','A linked example appears in Routes.'
        elif template in ('/login','/login/two-factor','/invite/:token','/mfa-enrollment','/restricted','/document-unavailable','/notifications/:id'):
            status,note='Outside read-only sweep','Authentication, a conditional boundary, or a read-on-open notification.'
        else: status,note='No rendered example','The signed-in crawl found no link to this template in the sampled fixture or role. This is not a permission verdict.'
        scope.append([result['role'],template,status,note])
decorate(scope,[12,42,26,100])
categories=w.create_sheet('Review categories')
categories.append(['Role','Element category','Observations'])
routes=w.create_sheet('Routes')
routes.append(['Role','Source route','HTTP status','Landed route','Element observations','Clicked rows','Pass','Gap','Unverified'])
with gzip.open(dest/'elements.csv.gz','wt',encoding='utf-8-sig',newline='') as stream:
    writer=csv.writer(stream)
    writer.writerow(columns)
    for result in data:
        role=result['role']
        sheet=w.create_sheet(role)
        sheet.append(columns)
        rows=result['rows']
        by_dest={}
        action_parents=defaultdict(list)
        class_counts=Counter()
        landed={x['landed'] for x in result['screens'] if x['http']==200}
        for row in rows:
            if row['kind']=='action':
                parts=row['selector'].split('>')
                for distance in (1,2):
                    if len(parts)>distance:
                        parent='>'.join(parts[:-distance])
                        action_parents[(row['route'],parent)].append(row)
            signature='|'.join(row[k] for k in ('role','route','state','selector','kind','label'))
            row['elementId']=hashlib.sha256(signature.encode()).hexdigest()[:16]
            if row['href'] and row['clicked'] and row['status']=='pass':
                by_dest.setdefault((row['href'],row['state']),row['elementId'])
        for row in rows:
            row['equivalentClickId']=by_dest.get((row['href'],row['state']),'') if not row['clicked'] else ''
            row['targetRendered']=row['href'].split('#')[0] in landed if row['href'] else None
            row['publishedView']=sys.argv[3] if len(sys.argv)>3 else 'Disposable synthetic tenant'
            row['nearbyControls']=''
            kind=row['kind']
            row['valueType']=('financial amount' if re.search(r'(?:[$€£¥]|\b(?:EUR|USD|GBP|BRL|SAR|AED|CAD|CHF|AUD|JPY|MXN)\b)',row['label'],re.I) and re.search(r'\d',row['label']) else ('duration' if kind=='duration' else ('status' if kind=='status' else '')))
            if kind in ('amount','duration','status','number or date') and not row['ownerControl']:
                parts=row['selector'].split('>')
                for distance in (1,2):
                    if len(parts)<=distance: continue
                    close=action_parents.get((row['route'],'>'.join(parts[:-distance])),[])
                    choices=list(dict.fromkeys((x['label'] or x['tag'])+' ['+x['elementId']+']' for x in close))
                    if choices:
                        row['nearbyControls']=' | '.join(choices[:4]);break
            if row['disabled']: cls='Disabled state observed'
            elif kind=='action' and row['clicked'] and row['status']=='pass': cls='Action outcome verified'
            elif kind=='action' and row['clicked']: cls='Action attempted, outcome unverified' if row['status']=='unverified' else 'Control outcome gap'
            elif kind=='action' and row['equivalentClickId']: cls='Unclicked action with equivalent target'
            elif kind=='action' and row['tag'] in ('input','select','textarea'): cls='Input field, no submission'
            elif kind=='action': cls='Untested visible action'
            elif kind in ('amount','duration') and row['ownerControl']: cls='Value inside actionable control'
            elif kind in ('amount','duration') and row['nearbyControls']: cls='Plain value with a neighboring control'
            elif kind in ('amount','duration') and not re.search(r'[1-9]',row['label']): cls='Plain zero value, no neighboring control'
            elif kind in ('amount','duration'): cls='Plain nonzero value, no neighboring control'
            elif kind=='status': cls='Status text, semantic meaning unverified'
            elif kind=='number or date': cls='Other number, identifier or date'
            else: cls='Informational copy or label'
            row['reviewClass']=cls
            class_counts[cls]+=1
        for cls,count in sorted(class_counts.items()): categories.append([role,cls,count])
        c=Counter(row['status'] for row in rows)
        clicked=sum(row['clicked'] for row in rows)
        money=sum(row['kind'] in ('amount','duration') for row in rows)
        summary.append([role,len(result['screens']),len(rows),clicked,c['pass'],c['gap'],c['unverified'],money])
        totals.update(c)
        totals['clicked']+=clicked
        totals['screens']+=len(result['screens'])
        totals['rows']+=len(rows)
        totals['monetary or duration']+=money
        for row in rows:
            values=[safe(row.get(k)) for k in columns]
            writer.writerow(values)
            sheet.append(values)
        for screen in result['screens']:
            rs=[r for r in rows if r['route']==screen['route']]
            a=Counter(r['status'] for r in rs)
            routes.append([role,screen['route'],screen['http'],screen['landed'],len(rs),sum(r['clicked'] for r in rs),a['pass'],a['gap'],a['unverified']])
        decorate(sheet,[21,10,32,28,65,32,18,14,14,48,54,10,76,15,32,45,12,12,22,18,28,44,80,20])
summary.append(['Total',totals['screens'],totals['rows'],totals['clicked'],totals['pass'],totals['gap'],totals['unverified'],totals['monetary or duration']])
decorate(summary,[15,20,24,17,14,14,14,30])
decorate(categories,[12,54,18])
decorate(routes,[12,42,16,42,22,18,14,14,15])
w.save(dest/'role-elements.xlsx')
(dest/'totals.json').write_text(json.dumps({'roles':{x['role']:{'screens':len(x['screens']),'elements':len(x['rows']),'clicked':sum(r['clicked'] for r in x['rows']),'status':dict(Counter(r['status'] for r in x['rows']))} for x in data},'total':dict(totals)},indent=2)+'\n',encoding='utf-8')
