"""Export the disposable browser audit. Usage: py scripts/export-role-element-inventory.py RUN_DIR DEST_DIR."""
import argparse
import csv
import gzip
import json
import re
import hashlib
from collections import defaultdict
from collections import Counter
from pathlib import Path
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter

parser=argparse.ArgumentParser(description="Publish evidence collected from one disposable portal image and tenant")
parser.add_argument("run",type=Path)
parser.add_argument("dest",type=Path)
parser.add_argument("environment",nargs="?",default="Disposable synthetic tenant")
parser.add_argument("--supplement",type=Path,action="append",default=[],help="Additional checkpoint directory from the same fixture")
args=parser.parse_args()
run,dest=args.run,args.dest
dest.mkdir(parents=True, exist_ok=True)
roles = ('owner', 'worker', 'chief')
currencies=r'(?:EUR|USD|GBP|BRL|SAR|AED|CAD|CHF|AUD|JPY|MXN)'
digits=r'[+−-]?\d(?:[\d.,\u00a0\u202f]*\d)?'
money_re=re.compile(rf'(?:[$€£¥]\s*{digits}|\b{currencies}\s+{digits}|{digits}\s+(?:{currencies}\b|[$€£¥]))',re.I)
def load_role(role):
    screens={}
    rows={}
    fixture=None
    def evidence_rank(row):
        return (row['clicked'],row['status']=='pass',not row['observed'].startswith('DOM click'),row['observed'].startswith('Equivalent advertised'),row['observed']!='Rendered in the synthetic browser')
    for folder in [run,*args.supplement]:
        path=folder/(role+'.json')
        if not path.exists(): continue
        chunk=json.loads(path.read_text(encoding='utf-8-sig'))
        if chunk['role']!=role or fixture and chunk.get('fixture')!=fixture: raise ValueError(f'Incompatible checkpoint for {role}')
        fixture=chunk.get('fixture')
        if args.supplement and not fixture: raise ValueError(f'Unsigned fixture checkpoint for {role}')
        for screen in chunk['screens']:
            if screen['route'] not in screens or screen['http']==200: screens[screen['route']]=screen
        for row in chunk['rows']:
            key=tuple(row[k] for k in ('route','state','selector','kind','label'))
            if key not in rows or evidence_rank(row)>evidence_rank(rows[key]): rows[key]=row
    if not rows: raise ValueError(f'No observations for {role}')
    return dict(role=role,rows=list(rows.values()),screens=list(screens.values()))
data=[load_role(role) for role in roles]
columns = ['elementId','role','route','state','selector','context','kind','tag','inputType','label','expected','clicked','observed','status','href','ownerControl','disabled','expanded','equivalentClickId','targetRendered','publishedView','reviewClass','nearbyControls','valueType','interactionEvidence','actionDisposition']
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
    reached=set()
    for screen in result['screens']:
        if screen['http']!=200:continue
        route=screen['route'].split('?')[0]
        for pattern in templates:
            if re.fullmatch(re.escape(pattern).replace(':id','[^/]+').replace(':token','[^/]+'),route):
                reached.add(pattern)
        reached.add(route)
    for template in sorted(templates):
        if template in reached: status,note='Rendered','A linked example appears in Routes.'
        elif template in ('/login','/login/two-factor','/invite/:token','/mfa-enrollment','/restricted','/document-unavailable','/notifications/:id'):
            status,note='Outside read-only sweep','Authentication, a conditional boundary, or a read-on-open notification.'
        else: status,note='No rendered example','The signed-in crawl found no link to this template in the sampled fixture or role. This is not a permission verdict.'
        scope.append([result['role'],template,status,note])
decorate(scope,[12,42,26,100])
triage=w.create_sheet('Triage')
triage.append(['Role','Route','Review class','Count','Example element','Context','Example label','Disposition'])
categories=w.create_sheet('Review categories')
categories.append(['Role','Element category','Observations'])
routes=w.create_sheet('Routes')
routes.append(['Role','Source route','HTTP status','Landed route','Element observations','Clicked rows','Pass','Gap','Unverified','Collection note'])
with gzip.open(dest/'elements.csv.gz','wt',encoding='utf-8-sig',newline='') as stream:
    writer=csv.writer(stream)
    writer.writerow(columns)
    for result in data:
        role=result['role']
        sheet=w.create_sheet(role)
        sheet.append(columns)
        rows=result['rows']
        expanded_run=any('Browser link click (separate tab)' in row['observed'] for row in rows)
        by_dest={}
        action_parents=defaultdict(list)
        class_counts=Counter()
        landed={x['landed'] for x in result['screens'] if x['http']==200}
        for row in rows:
            text=row['label']
            if row['href']=='/[object%20Object]':
                row['href']=''
                row['status']='unverified'
                row['observed']='SVG chart link was rendered. Original collector misread SVGAnimatedString, so its advertised destination was not established by this observation.'
            if row['kind']=='amount' and not money_re.search(text):
                row['kind']='number or date'
                row['status']='unverified'
                row['expected']='Read the displayed configuration or date in context'
                row['observed']='Visible configuration or date text; a currency code alone does not establish a monetary amount.'
            if row['kind']=='amount' and len(money_re.findall(text))>1 and re.search(r'\s[+−=]\s',text):
                row['kind']='calculation explanation'
                row['status']='unverified'
                row['expected']='Show how the displayed components contribute to the total'
                row['observed']='Formula or component breakdown was visible. Arithmetic was not independently reconciled in this crawl.'
            if row['kind']=='duration' and re.search(r'\b\d+\s+days?\b',text,re.I) and not re.search(r'\b(?:hours?|minutes?)\b',text,re.I):
                row['kind']='calendar term'
                row['status']='unverified'
                row['expected']='Display the term in its settings or record context'
                row['observed']='Visible day count. Contractual correctness was not independently checked.'
            # The deployed audit records one DOM observation. Unconfirmed asynchronous disclosures need a targeted retest.
            if row['status']=='gap' and ('Expanded=false |' in row['observed'] or 'Disclosure stayed closed' in row['observed']):
                row['status']='unverified'
                row['observed'] += ' | Immediate observation; asynchronous open was not confirmed.'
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
            row['equivalentClickId']=by_dest.get((row['href'],row['state']),'') if not row['clicked'] and not expanded_run else ''
            row['targetRendered']=row['href'].split('#')[0] in landed if row['href'] else None
            row['publishedView']=args.environment
            row['nearbyControls']=''
            kind=row['kind']
            row['valueType']=('financial amount' if money_re.search(row['label']) else ('duration' if kind=='duration' else ('status' if kind=='status' else '')))
            if kind in ('amount','duration','status','number or date') and not row['ownerControl']:
                parts=row['selector'].split('>')
                for distance in (1,2):
                    if len(parts)<=distance: continue
                    close=action_parents.get((row['route'],'>'.join(parts[:-distance])),[])
                    choices=list(dict.fromkeys((x['label'] or x['tag'])+' ['+x['elementId']+']' for x in close))
                    if choices:
                        row['nearbyControls']=' | '.join(choices[:4]);break
            observation=row['observed']
            if observation.startswith('Equivalent advertised'):
                interaction='Equivalent concrete link verified elsewhere; occurrence unclicked'
            elif observation.startswith('Another control advertised'):
                interaction='Advertised route template sampled; concrete occurrence unclicked'
            elif row['clicked']:
                if observation.startswith('DOM click'): interaction='Native DOM activation of disclosure (no pointer)'
                elif observation.startswith('Browser link click'): interaction='Link via new tab, exact advertised route checked'
                elif observation.startswith('Field received'): interaction='Click verified field focus only'
                elif observation.startswith('Dialog:'): interaction='Edit or review dialog opened'
                elif row['tag']=='summary' or row['expanded'] is not None: interaction='Disclosure or toggle clicked'
                else: interaction='Pointer click, see observation'
            elif row['kind']!='action': interaction='Visible value, status or copy'
            elif row['disabled']: interaction='Disabled control observed'
            elif row['inputType']=='submit': interaction='Submission not performed'
            else: interaction='Action not exercised in this state'
            row['interactionEvidence']=interaction
            if kind!='action': disposition=''
            elif row['clicked'] and row['status']=='pass': disposition='Attempted and observed'
            elif row['clicked']: disposition='Attempted, result unverified'
            elif row['disabled']: disposition='Disabled on this screen'
            elif observation.startswith('Equivalent advertised'): disposition='Identical label and concrete destination were exercised elsewhere'
            elif observation.startswith('Another control advertised'): disposition='Route and fragment represented; this control and record were not exercised'
            elif row['inputType']=='submit': disposition='Form submission excluded from read-only census'
            elif row['tag'] in ('input','select','textarea'): disposition='Input or selection not exercised in this state'
            elif row['tag']=='summary' or row['expanded'] is not None: disposition='Disclosure not exercised in the captured state'
            elif row['tag'] in ('a','area') and not row['href']: disposition='No in-scope normalized navigation target captured'
            elif row['href']: disposition='Visible in-scope link without a direct attempt'
            else: disposition='Other visible control without a direct attempt'
            row['actionDisposition']=disposition

            if row['disabled']: cls='Disabled state observed'
            elif kind=='action' and interaction=='Click verified field focus only': cls='Field focus verified, no data changed'
            elif kind=='action' and row['clicked'] and row['status']=='pass': cls='Action outcome verified'
            elif kind=='action' and row['clicked']: cls='Action attempted, outcome unverified' if row['status']=='unverified' else 'Control outcome gap'
            elif kind=='action' and (row['equivalentClickId'] or observation.startswith('Equivalent advertised')): cls='Unclicked action with equivalent target'
            elif kind=='action' and row['tag'] in ('input','select','textarea'): cls='Input field, no submission'
            elif kind=='action': cls='Untested visible action'
            elif kind in ('amount','duration') and row['ownerControl']: cls='Value inside actionable control'
            elif kind in ('amount','duration') and row['nearbyControls']: cls='Plain value with a neighboring control'
            elif kind in ('amount','duration') and not re.search(r'[1-9]', ' '.join(money_re.findall(row['label'])) if kind=='amount' else row['label']): cls='Plain zero value, no neighboring control'
            elif kind in ('amount','duration'): cls='Plain nonzero value, no neighboring control'
            elif kind=='status': cls='Status text, semantic meaning unverified'
            elif kind=='number or date': cls='Other number, identifier or date'
            else: cls='Informational copy or label'
            row['reviewClass']=cls
            class_counts[cls]+=1
        grouped=defaultdict(list)
        for row in rows:
            cls=row['reviewClass']
            if cls in ('Plain nonzero value, no neighboring control','Plain value with a neighboring control','Control outcome gap','Action attempted, outcome unverified'):
                grouped[(row['route'],cls)].append(row)
        for (route,cls),members in sorted(grouped.items()):
            example=members[0]
            disposition='Needs a targeted click or arithmetic check against its source.' if cls.startswith('Plain') else 'Retest the specific action and expected state.'
            triage.append([role,route,cls,len(members),example['elementId'],safe(example['context']),safe(example['label']),disposition])
        for cls,count in sorted(class_counts.items()): categories.append([role,cls,count])
        c=Counter(row['status'] for row in rows)
        clicked=sum(row['clicked'] for row in rows)
        money=sum(row['kind'] in ('amount','duration') for row in rows)
        summary.append([role,len(result['screens']),len(rows),clicked,c['pass'],c['gap'],c['unverified'],money])
        totals.update(c)
        totals['clicked']+=clicked
        totals['screens']+=len(result['screens'])
        totals['application screens returning HTTP 200']+=sum(s['http']==200 for s in result['screens'])
        totals['collector artifacts']+=sum(s['route']=='/[object%20Object]' for s in result['screens'])
        totals['rows']+=len(rows)
        totals['monetary or duration']+=money
        for row in rows:
            values=[safe(row.get(k)) for k in columns]
            writer.writerow(values)
            sheet.append(values)
        for screen in result['screens']:
            rs=[r for r in rows if r['route']==screen['route']]
            a=Counter(r['status'] for r in rs)
            routes.append([role,screen['route'],screen['http'],screen['landed'],len(rs),sum(r['clicked'] for r in rs),a['pass'],a['gap'],a['unverified'],'Collector converted SVGAnimatedString into text. This 404 is an instrumentation artifact.' if screen['route']=='/[object%20Object]' else ''])
        decorate(sheet,[21,10,32,28,65,32,18,14,14,48,54,10,76,15,32,45,12,12,22,18,28,44,80,20,48,66])
summary.append(['Total',totals['screens'],totals['rows'],totals['clicked'],totals['pass'],totals['gap'],totals['unverified'],totals['monetary or duration']])
decorate(summary,[15,20,24,17,14,14,14,30])
decorate(triage,[12,40,44,12,22,44,48,70])
decorate(categories,[12,54,18])
decorate(routes,[12,42,16,42,22,18,14,14,15,85])
w.save(dest/'role-elements.xlsx')
(dest/'totals.json').write_text(json.dumps({'roles':{x['role']:{'screens':len(x['screens']),'elements':len(x['rows']),'clicked':sum(r['clicked'] for r in x['rows']),'status':dict(Counter(r['status'] for r in x['rows']))} for x in data},'total':dict(totals)},indent=2)+'\n',encoding='utf-8')

interaction_totals={}
for result in data:
    rows=result['rows']
    clicked=[r for r in rows if r['clicked']]
    dom=sum(r['observed'].startswith('DOM click') for r in clicked)
    interaction_totals[result['role']]=dict(actions=sum(r['kind']=='action' for r in rows),actualClicked=len(clicked),unclickedActions=sum(r['kind']=='action' and not r['clicked'] for r in rows),actionDisposition=dict(Counter(r['actionDisposition'] for r in rows if r['kind']=='action')),pointerClick=len(clicked)-dom,domDisclosureOnly=dom,linkClickConfirmed=sum(bool(r['href']) and r['status']=='pass' for r in clicked),fieldFocusVerified=sum(r['observed'].startswith('Field received') for r in clicked),explicitEquivalent=sum(r['observed'].startswith('Equivalent advertised') and not r['clicked'] for r in rows),routeTemplateSampled=sum(r['observed'].startswith('Another control advertised') and not r['clicked'] for r in rows),http=dict(Counter(r['http'] for r in result['screens'])))
(dest/'interactions.json').write_text(json.dumps(interaction_totals,indent=2)+'\n',encoding='utf-8')
