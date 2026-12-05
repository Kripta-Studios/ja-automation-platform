import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createDatabase, PortalRepository } from '@ja/database';
import { e2eCredentials, e2eLifecycleFixturesFor, portal, signIn } from './auth.js';
import { readE2EFixturePointer } from './environment.js';
import { liveSessionPrincipal } from './support/live-session.js';
import { e2eCostCenter } from './project-cost-center.js';

test('Owner previews and confirms historical overtime for an open period', async ({page},info)=>{
  test.setTimeout(150000);
  const db=createDatabase(readE2EFixturePointer().databasePath);
  let target='',source='';
  try {
    const repo=new PortalRepository(db.sqlite);
    const user=db.sqlite.prepare('select id from user where email=?').get(e2eCredentials.owner.email) as {id:string};
    const owner=liveSessionPrincipal(db.sqlite,repo,user.id);
    for(const instance of [0,1]){
      const project=repo.createProject(owner,{
        clientId:e2eLifecycleFixturesFor(info.project.name).client.id,
        costCenterCode:e2eCostCenter('QA-HIST-OT',87,info.project.name,instance),
        name:'Historical overtime '+randomUUID(),timezone:'UTC',currency:'USD',billingModel:'tm',startDate:'2026-01-01'
      });
      if(db.sqlite.prepare('select status from project where id=?').get(project.id)?.status!=='active')
        repo.transitionProject(owner,{projectId:project.id,status:'active',reason:'Start fixture'});
      repo.createProjectCommercialPolicy(owner,{
        projectId:project.id, effectiveFrom:instance?'2026-07-01':'2026-08-03',
        overtimeEnabled:false,overtimeThresholdMinutes:null,customerSignoffRequired:false,travelClientBillable:true,
        ...(instance?{weekStartDay:6,weeklyThresholdMinutes:2400,clientOvertimeMethod:'multiplier' as const,clientOvertimeMultiplierBps:15000}:{})
      });
      if(instance) source=project.id;else target=project.id;
    }
  } finally {db.sqlite.close();}
  await signIn(page,'owner');
  await page.goto(portal('/projects/'+target+'?tab=settings&group=overtime&lang=en'));
  await page.getByRole('button',{name:'Correct overtime for an open period'}).click();
  const form=page.locator('form.historical-ot');
  await form.getByLabel('Project to copy from').selectOption(source);
  await form.getByLabel('Effective from').fill('2026-08-01');
  await form.getByLabel('Through').fill('2026-08-07');
  await form.getByRole('button',{name:'Preview changes'}).click();
  await expect(form.getByText('Regular rate × 1.5',{exact:true})).toBeVisible();
  await form.getByLabel('Reason for correction').fill('Correct the open week');
  await form.getByRole('button',{name:'Confirm correction'}).click();
  await expect(page.getByRole('status').filter({hasText:'Overtime rules corrected for the selected period.'})).toBeVisible();
  const result=createDatabase(readE2EFixturePointer().databasePath);
  try{
    expect(result.sqlite.prepare('select effective_from,historical_until from project_commercial_policy where project_id=? and historical_until is not null order by effective_from').all(target)).toEqual([
      {effective_from:'2026-08-01',historical_until:'2026-08-02'},{effective_from:'2026-08-03',historical_until:'2026-08-07'}
    ]);
  } finally {result.sqlite.close();}
});
