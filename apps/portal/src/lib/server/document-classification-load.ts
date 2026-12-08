/**
 * Documents list additions (owner decision 2026-12-08): the work period of each row, whether
 * the viewer may "Change type", and the facts of the "Change type" form.
 */
import { documentClassificationFacts, type DocumentClassificationView } from '@ja/database';
import type { openPortalRepository } from '$lib/server/portal-repository';

type Context = Pick<ReturnType<typeof openPortalRepository>, 'sqlite' | 'principal' | 'repository'>;

export function withDocumentClassificationFacts<
  T extends { documents: Array<Record<string, unknown>> },
>(context: Context, paged: T): T {
  const facts = documentClassificationFacts(
    context.sqlite,
    context.principal,
    paged.documents.map((document) => String(document.id ?? '')),
  );
  return {
    ...paged,
    documents: paged.documents.map((document) => {
      const fact = facts.get(String(document.id ?? ''));
      return {
        ...document,
        work_date_from: fact?.workDateFrom ?? null,
        work_date_to: fact?.workDateTo ?? null,
        can_reclassify: fact?.canReclassify ?? false,
      };
    }),
  };
}

/** The "Change type" form for `?reclassify=<id>`; `null` when it is not available to the viewer. */
export function documentClassificationFor(
  context: Context,
  documentId: string | null,
): DocumentClassificationView | null {
  if (!documentId || documentId.length > 64) return null;
  try {
    return context.repository.documentClassification(context.principal, documentId);
  } catch {
    return null;
  }
}
