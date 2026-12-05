<script lang="ts">
  import type { PortalLocale } from '$lib/portal-i18n';
  import { historicalOvertimeText, type HistoricalOvertimeKey } from '../historical-overtime-copy';
  import { projectOvertimeText, overtimeWeekday, type ProjectOvertimeCopyKey } from '../project-overtime-copy';
  import { journeyMoney } from '../project-invoice-journey';
  type Source={ id:string;name:string };
  type Preview={token:string;from:string;to:string;segments:{start:string;end:string}[];source:{
    overtime_enabled:number;overtime_threshold_minutes:number|null;weekly_overtime_threshold_minutes:number|null;
    week_start_day:number;double_time_weekdays:number;double_time_multiplier_bps:number|null;client_overtime_method:string;
    client_overtime_multiplier_bps:number|null;client_overtime_rate_minor:number|null;worker_overtime_pay:string;worker_overtime_multiplier_bps:number|null;
  }};
  let {api,locale,sources,currency,onSaved}:{api:string;locale:PortalLocale;sources:Source[];currency:string;onSaved:()=>Promise<void>}=$props();
  const t=(key:HistoricalOvertimeKey)=>historicalOvertimeText(locale,key);
  const o=(key:ProjectOvertimeCopyKey,params:Record<string,string|number>={})=>projectOvertimeText(locale,key,params);
  let open=$state(false), busy=$state(false), sourceId=$state(''), from=$state(''), to=$state(''), reason=$state('');
  let preview=$state<Preview|null>(null), error=$state(''), done=$state(false);
  const bps=(v:number|null)=>new Intl.NumberFormat(locale,{maximumFractionDigits:4}).format((v ?? 10000)/10000);
  const hours=(value:number|null)=>value===null?o('noLimit'):o('hoursValue',{hours:Math.floor(value/60)+':'+String(value%60).padStart(2,'0')});
  async function submit(event:SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    busy=true; error=''; done=false;
    const confirming=preview!==null;
    try {
      const response=await fetch(api,{method:'POST',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({
        action:confirming?'applyHistorical':'previewHistorical',copyFromProjectId:sourceId,from,to,
        ...(preview?{token:preview.token,reason}:{}),
      })});
      const result=await response.json();
      if (!response.ok || !result.success) {
        preview=null;
        const key:HistoricalOvertimeKey=Object.hasOwn(historicalErrors,result.message) ? result.message : 'historicalFailure';
        error=t(key); return;
      }
      if (!confirming) { preview=result.preview;return; }
      open=false; preview=null; reason=''; done=true; await onSaved();
    } catch {preview=null;error=t('historicalFailure');} finally {busy=false;}
  }
  const historicalErrors=Object.fromEntries(['historicalDates','historicalProject','historicalSource','historicalCurrency','historicalFirst','historicalOverlap','historicalLocked','historicalChanged','historicalReason'].map(key=>[key,true]));
</script>
{#if done}<p role="status">{t('saved')}</p>{/if}
{#if !open}
  <button type="button" class="secondary-button" onclick={()=>{open=true;done=false;error='';preview=null;sourceId=sources[0]?.id ?? '';}}>{t('title')}</button>
{:else}
  <form onsubmit={submit} class="historical-ot">
    <strong>{t('title')}</strong><small>{t('help')}</small>
    <fieldset disabled={busy || !!preview}>
      <label>{o('copyFrom')}<select required bind:value={sourceId}>{#each sources as source (source.id)}<option value={source.id}>{source.name}</option>{/each}</select></label>
      <label>{o('effectiveFrom')}<input type="date" required bind:value={from}/></label>
      <label>{t('until')}<input type="date" required min={from || undefined} bind:value={to}/></label>
    </fieldset>
    {#if preview}
      {@const rules=preview.source}
      <p>{t('review')} {preview.from} – {preview.to}</p>
      <dl>
        <dt>{o('dailyLimit')}</dt><dd>{hours(rules.overtime_threshold_minutes)}</dd>
        <dt>{o('weeklyLimit')}</dt><dd>{hours(rules.weekly_overtime_threshold_minutes)}</dd>
        <dt>{o('weekStarts')}</dt><dd>{overtimeWeekday(locale,rules.week_start_day)}</dd>
        <dt>{o('doubleTimeDays')}</dt><dd>{[0,1,2,3,4,5,6].filter(d=>(rules.double_time_weekdays & (1<<d))!==0).map(d=>overtimeWeekday(locale,d)).join(', ') || o('noDays')} {rules.double_time_multiplier_bps ? '× '+bps(rules.double_time_multiplier_bps):''}</dd>
        <dt>{o('clientPrice')}</dt><dd>{rules.client_overtime_method==='multiplier'?o('priceMultiplierValue',{value:bps(rules.client_overtime_multiplier_bps)}):rules.client_overtime_method==='fixed_rate'?journeyMoney(String(rules.client_overtime_rate_minor),currency,locale):o('priceRateCard')}</dd>
        <dt>{o('workerPay')}</dt><dd>{rules.worker_overtime_pay==='flat'?o('optSame'):o('workerMultiplierValue',{value:bps(rules.worker_overtime_multiplier_bps)})}</dd>
      </dl>
      <label>{t('reason')}<input required maxlength="500" bind:value={reason}/></label>
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
    <div><button type="button" class="secondary-button" disabled={busy} onclick={()=>{if(preview){preview=null;reason='';}else open=false;}}>{o('cancel')}</button>
    <button class="primary-button" disabled={busy}>{preview?t('confirm'):t('preview')}</button></div>
  </form>
{/if}
<style>
  .historical-ot,.historical-ot label {display:grid;gap:.45rem}
  fieldset {border:0;display:grid;gap:.6rem;grid-template-columns:repeat(auto-fit,minmax(min(12rem,100%),1fr));margin:0;padding:0}
  dl {display:grid;grid-template-columns:auto 1fr;gap:.3rem .6rem} dd {margin:0}
</style>
