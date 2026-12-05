import { runArtifactJobs } from '@ja/reporting';
import { ExpenseInvoiceSettingsRepository } from '@ja/database';
import { quickInvoiceSetExpenseTreatment } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { expect,test } from '@playwright/test';
import { createDatabase,PortalRepository,V3Repository } from '@ja/database';
import { e2eCredentials,e2eLifecycleFixturesFor,portal,signIn } from './auth.js';
import { readE2EFixturePointer } from './environment.js';
import { liveSessionPrincipal } from './support/live-session.js';
const cases=[{"w":360,"l":"en"},{"w":390,"l":"en"},{"w":768,"l":"en"},{"w":1440,"l":"en"},{"w":360,"l":"es"},{"w":360,"l":"pt"}];
const setViewport=async(page,w)=>page.setViewportSize({width:w,height:w<700?844:900});
const noOverflow=async(page)=>expect(await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)).toBeLessThanOrEqual(1);
async function visibleControl(locator){await expect(locator).toBeVisible();await locator.scrollIntoViewIfNeeded();}
function freshProject(info,tag,index){
 const db=createDatabase(readE2EFixturePointer().databasePath); const repo=new PortalRepository(db.sqlite),v3=new V3Repository(db.sqlite);
 const principal=(key)=>liveSessionPrincipal(db.sqlite,repo,db.sqlite.prepare('select id from user where email=?').get(e2eCredentials[key].email).id);
 const owner=principal('owner'),finance=principal('finance'), workers=[principal('worker'),principal('worker2')];
 const clientId=e2eLifecycleFixturesFor(info.project.name).client.id;
 const project=repo.createProject(owner,{clientId,name:'Acpt '+tag+' '+randomUUID(),costCenterCode:tag+'-'+(8000+index),currency:'EUR',timezone:'UTC',billingModel:'tm',startDate:'2026-01-01'});
 if(db.sqlite.prepare('select status from project where id=?').get(project.id).status!=='active')repo.transitionProject(owner,{projectId:project.id,status:'active',reason:'Activate synthetic acceptance fixture'});
 for(const w of workers)repo.assignWorker(owner,{projectId:project.id,workerId:w.userId,startsOn:'2026-01-01'});
 repo.createProjectCommercialPolicy(owner,{projectId:project.id,effectiveFrom:'2026-01-01',overtimeEnabled:false,overtimeThresholdMinutes:null,travelClientBillable:true,customerSignoffRequired:false,weekStartDay:6,weeklyThresholdMinutes:2400,doubleTimeWeekdays:[5],doubleTimeMultiplierBps:20000,clientOvertimeMethod:'multiplier',clientOvertimeMultiplierBps:15000});
 return {db,repo,v3,owner,finance,workers,project};
}
const dateAt=(d)=>new Date(Date.UTC(2026,6,4+d)).toISOString().slice(0,10);

test('Owner reviews and sends both linked invoice emails with different recipients',async({page},info)=>{test.setTimeout(80000); const w=1440,l='en',index=0;
 const {db,repo,v3,owner,finance,workers,project}=freshProject(info,'PAIR',index);
 try{
 db.sqlite.prepare("UPDATE client SET billing_address='123 Test Avenue',tax_id='SYNTH123' WHERE id=(SELECT client_id FROM project WHERE id=?)").run(project.id);
 const day=dateAt(7*index), travelDay=dateAt(7*index+1), issuerCode='AT'+String(7000+index);
 const entity=repo.createLegalEntity(owner,{code:issuerCode,legalName:'Synthetic issuer '+index,currency:'EUR',billingAddress:'Test Address',companyIdentifiers:issuerCode});
 const revision=v3.createCanonicalLegalEntityRevision(finance,{legacyLegalEntityId:entity.id,effectiveFrom:'2026-01-01',legalName:'Synthetic issuer '+index,taxIdentifier:issuerCode,addressLine1:'Test Avenue 1',locality:'Lisbon',postalCode:'1000',countryCode:'PT',baseCurrency:'EUR',timezone:'UTC',reason:'Synthetic layout acceptance',idempotencyKey:'issuer-'+issuerCode});
 v3.assignCanonicalLegalEntityToProject(finance,{projectId:project.id,legalEntityRevisionId:revision.revisionId,effectiveFrom:'2026-01-01',reason:'Synthetic layout acceptance',idempotencyKey:'assign-'+issuerCode});
 repo.createInvoiceNumberPolicy(owner,{legalEntityId:entity.id,prefix:issuerCode,digits:6,effectiveFrom:'2026-01-01',accountantApprovedAt:'2026-01-01T00:00:00Z'});
 const rule=repo.createBillingRule(finance,{projectId:project.id,legalEntityId:entity.id,streamType:'labor',cadenceType:'custom',currency:'EUR',effectiveFrom:'2026-01-01'});
 for(const person of workers){
  v3.createClientLaborRate(finance,{projectId:project.id,workerId:person.userId,currency:'EUR',hourlyRateMinor:5000n,rateBasis:'hourly',overtimeMethod:'BASE_RATE_MULTIPLIER',overtimeMultiplierBps:15000,effectiveFrom:'2026-01-01'});
  v3.createInternalCostRule(finance,{projectId:project.id,workerId:person.userId,currency:'EUR',hourlyRateMinor:1500n,overtimeMethod:'NONE',effectiveFrom:'2026-01-01'});
  v3.createCompensationRule(finance,{projectId:project.id,workerId:person.userId,currency:'EUR',ruleType:'Hourly',rateMinor:2000n,overtimeMethod:'NONE',travelMethod:'BASE',effectiveFrom:'2026-01-01'});
  const row=repo.createTimeEntry(person,{projectId:project.id,workDate:day,category:'regular',minutes:60,summary:'Acceptance comparable hourly rate'});
  repo.submitTime(person,row.id,row.version);repo.operationalApproveTime(owner,row.id,'approved');if(!db.sqlite.prepare('select finance_approved_at from time_entry where id=?').get(row.id).finance_approved_at) repo.financeApproveTime(finance,row.id,true);
 }
 const travel=repo.createTimeEntry(workers[0],{projectId:project.id,workDate:travelDay,category:'travel',minutes:60,summary:'Acceptance travel'});
 repo.submitTime(workers[0],travel.id,travel.version);repo.operationalApproveTime(owner,travel.id,'approved');if(!db.sqlite.prepare('select finance_approved_at from time_entry where id=?').get(travel.id).finance_approved_at) repo.financeApproveTime(finance,travel.id,true);

 const arrangement=new ExpenseInvoiceSettingsRepository(db.sqlite,repo).setProjectMode(owner,{projectId:project.id,mode:'separate'});
 const setAddress=db.sqlite.prepare('update billing_rule set recipient_email=?,billing_contact_id=null where id=?');
 const laborAddress='hours@example.test',expenseAddress='expenses@example.test';
 setAddress.run(laborAddress,arrangement.laborRuleId);setAddress.run(expenseAddress,arrangement.expenseRuleId);
 const expense=repo.createExpense(workers[0],{projectId:project.id,spentOn:day,vendor:'Pair vendor',category:'hotel',description:'Linked email example',currency:'EUR',amountMinor:4000n,whoPaid:'worker',receiptRequired:false});
 const version=()=>db.sqlite.prepare('select version from expense where id=?').get(expense.id).version;
 repo.submitExpense(workers[0],expense.id,version());quickInvoiceSetExpenseTreatment({sqlite:db.sqlite,repository:repo,v3,principal:owner},{projectId:project.id,source:{type:'expense',id:expense.id,version:version()},treatment:'reimbursable',markupBps:0,requestKey:'qa-pair-'+expense.id});
 repo.operationalApproveExpense(owner,expense.id,'approved');if(!db.sqlite.prepare('select finance_approved_at from expense where id=?').get(expense.id).finance_approved_at) repo.financeApproveExpense(finance,expense.id);
 await signIn(page,'owner');await page.goto(portal('/billing?newInvoice=1&project='+project.id+'&periodStart='+day+'&periodEnd='+travelDay+'&billingRuleId='+arrangement.laborRuleId+'&lang=en'));
 await expect(page.locator('[data-quick-invoice-expenses-separate]')).toBeChecked();
 await page.locator('[data-quick-invoice-issue]').click();await page.locator('[data-quick-invoice-issue-confirm]').click();
 const pane=page.locator('[data-quick-invoice-email-pair]');await expect(pane).toBeVisible({timeout:20000});
 await expect.poll(()=>db.sqlite.prepare('select count(*) n from invoice where project_id=? and state=\'issued\'').get(project.id).n).toBe(2);
 runArtifactJobs({documentRoot:readE2EFixturePointer().documentRoot, repository:{createInvoiceDraftFromJob:()=>undefined},v3});
 const panesOrError=pane.locator('details,[role=alert]').first();await expect(panesOrError).toBeVisible();
 if(await pane.getByRole('button',{name:'Try again'}).isVisible()){const retry=page.waitForResponse(r=>r.url().includes('/invoices/email-pair')&&r.request().method()==='GET');await pane.getByRole('button',{name:'Try again'}).click();const res=await retry;expect(res.ok(),await res.text()).toBe(true);}
 const panels=pane.locator('details');
 await expect(panels).toHaveCount(2);for(const address of [laborAddress,expenseAddress]){
 const item=panels.filter({hasText:address});await expect(item).toHaveCount(1);const num=await item.locator('summary').innerText();await expect(item).toContainText(num+'.pdf');}
 const events=db.sqlite.prepare("select json_extract(payload_json,'$.recipient') as address from outbox_event where topic='invoice.email.requested' and aggregate_id in (select id from invoice where project_id=?) order by address");
 expect(events.all(project.id)).toHaveLength(0);
 await pane.getByRole('button',{name:'Send both',exact:true}).click();
 await expect(pane.getByRole('status')).toBeVisible();expect(events.all(project.id).map(e=>e.address)).toEqual([expenseAddress,laborAddress]);
 }finally{db.sqlite.close()}
});
