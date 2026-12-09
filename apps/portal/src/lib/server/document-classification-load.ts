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

/**
 * The "Change type" form for `?reclassify=<id>`; `null` when it is not available to the viewer.
 * "Link to time entries" links the UPLOADER's hours of those days (DocumentClassificationService
 * .reclassify uses the document owner), so the form also gets whose hours they are.
 */
export function documentClassificationFor(
  context: Context,
  documentId: string | null,
): (DocumentClassificationView & { uploaderName: string; uploaderIsYou: boolean }) | null {
  if (!documentId || documentId.length > 64) return null;
  try {
    const view = context.repository.documentClassification(context.principal, documentId);
    const uploader = context.sqlite
      .prepare('SELECT d.owner_id,u.name FROM document d LEFT JOIN user u ON u.id=d.owner_id WHERE d.id=?')
      .get(view.id) as { owner_id?: string; name?: string | null } | undefined;
    return {
      ...view,
      uploaderName: String(uploader?.name ?? '').trim(),
      uploaderIsYou: uploader?.owner_id === context.principal.userId,
    };
  } catch {
    return null;
  }
}
