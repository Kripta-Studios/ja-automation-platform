<script lang="ts">
  /**
   * Worker hint (owner decision 2026-12-08): service reports were uploaded as expense receipts
   * because nothing offered another place. Point to the typed, dated Documents upload.
   */
  import { base } from '$app/paths';
  import { page } from '$app/stores';
  import type { PortalLocale } from '../../portal-i18n';
  import { documentKindCopy } from './document-kind-copy';

  let { locale, projectId = '' }: { locale: PortalLocale; projectId?: string } = $props();
  const href = $derived(
    `${base}/app/documents?kind=service_report${projectId ? `&project=${encodeURIComponent(projectId)}` : ''}#document-upload`,
  );
  // Operational (supplier) accounts cannot open Documents (403 in section-load): no dead link.
  const restricted = $derived(
    Boolean(
      ($page.data as { chromeUser?: { workforceProfile?: string | null } | null }).chromeUser
        ?.workforceProfile ||
        ($page.data as { user?: { workforceProfile?: string | null } | null }).user?.workforceProfile,
    ),
  );
</script>

{#if !restricted}
<p class="service-report-hint" data-service-report-hint>
  {documentKindCopy(locale, 'serviceReportHint')}
  <a href={href}>{documentKindCopy(locale, 'uploadServiceReport')}</a>
</p>
{/if}

<style>
  .service-report-hint {
    margin: 0.5rem 0 0;
    font-size: 0.875rem;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  .service-report-hint a {
    display: inline-block;
    min-height: 44px;
    line-height: 44px;
    font-weight: 600;
  }
</style>
