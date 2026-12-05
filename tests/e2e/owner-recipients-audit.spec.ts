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

test('Owner freezes To and CC in quick billing and preserves explicitly empty recipients at issue',async({page},info)=>{test.setTimeout(80000); const w=1440,l='en',index=0;
 const {db,repo,v3,owner,finance,workers,project}=freshProject(info,'BCC',index);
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
 const clientId=e2eLifecycleFixturesFor(info.project.name).client.id;
 expect(db.sqlite.prepare('select billing_email from client where id=?').get(clientId).billing_email).toBeTruthy();
 const to='primary.recipient@example.test',cc='copies@example.test';
 for(const [name,email] of [['Recipient Alpha',to],['Recipient Beta',cc]])repo.createClientContact(owner,{clientId,name,email,isBillingContact:true});
 await setViewport(page,w);await signIn(page,'owner');
 await page.goto(portal('/billing?newInvoice=1&project='+project.id+'&periodStart='+day+'&periodEnd='+travelDay+'&billingRuleId='+rule.id+'&lang='+l));
 const trigger=page.locator('[data-quick-invoice-bill-to-change]');
 await trigger.click();
 const toBox=page.locator('[data-quick-invoice-recipient="'+to+'"]');
 const ccBox=page.locator('[data-quick-invoice-cc="'+cc+'"]');
 const none=page.locator('[data-quick-invoice-recipients-none]');
 await none.check();
 await toBox.check(); await ccBox.check();
 await page.locator('[data-quick-invoice-create]').click();
 await expect(page).toHaveURL(/billing\/invoices\/[^/?]+/);
 const invoiceId=new URL(page.url()).pathname.split('/').at(-1)!;
 const readSaved=()=>JSON.parse(String(db.sqlite.prepare('select snapshot_json from invoice where id=?').get(invoiceId).snapshot_json)).recipients;
 expect(readSaved()).toEqual({to:[to],cc:[cc]});
 await page.reload();await trigger.click();await expect(toBox).toBeChecked();await expect(ccBox).toBeChecked();
 await none.check(); await page.locator('[data-invoice-bill-to-save]').click();
 await expect.poll(readSaved).toEqual({to:[],cc:[]});
 await page.reload();await trigger.click(); await expect(none).toBeChecked(); await expect(toBox).not.toBeChecked();await expect(ccBox).not.toBeChecked();
 await page.locator('[data-invoice-issue-open]').click();await page.locator('[data-invoice-issue-confirm]').click();
 await expect(page.locator('[data-invoice-status]')).toHaveAttribute('data-invoice-status','issued');
 const load=page.waitForResponse(r=>r.url().includes('/api/invoices/'+invoiceId+'/send')&&r.request().method()==='GET');
 await page.locator('[data-invoice-send-panel] summary').click(); const response=await load;expect(response.ok()).toBe(true);
 const send=page.locator('[data-invoice-send-review]'); await expect(send).toBeVisible(); await expect(send.locator('[data-invoice-send-chip]')).toHaveCount(0);
 expect(db.sqlite.prepare("select count(*) n from outbox_event where topic='invoice.email.requested' and aggregate_id=?").get(invoiceId).n).toBe(0);
 console.log('Confirmed empty frozen recipient list after issue',invoiceId);
 await page.locator('[data-invoice-cancel-replace]').click();await page.locator('[data-invoice-cancel-reason]').fill('Synthetic replacement rehearsal');
 await page.locator('[data-invoice-cancel-confirm]').click();
 await expect.poll(()=>new URL(page.url()).searchParams.get('replaces')).toBe(invoiceId);
 await trigger.click();await expect(none).toBeChecked();
 await page.goto(portal('/billing/invoices/'+invoiceId+'?lang=en'));await page.locator('[data-invoice-create-replacement]').click();
 await expect.poll(()=>new URL(page.url()).searchParams.get('replaces')).toBe(invoiceId);
 await trigger.click();await expect(none).toBeChecked();
 }finally{db.sqlite.close();}
});
