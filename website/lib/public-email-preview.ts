/**
 * Owner rule 2026-12-04: no email is sent until the visitor has seen its exact
 * recipients, subject and text and pressed "Send email". The portal returns the
 * preview (step 1) and only queues the email when the same fingerprint comes
 * back with emailConfirmed: true (step 2).
 */
export type PublicEmailPreview = Readonly<{
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  attachments?: { filename: string }[];
  fingerprint: string;
}>;

export async function requestPublicEmailPreview(
  endpoint: string,
  body: Record<string, unknown>,
): Promise<PublicEmailPreview> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, emailPreview: true }),
  });
  const data = (await response.json().catch(() => null)) as {
    preview?: PublicEmailPreview;
    error?: string;
  } | null;
  if (!response.ok || !data?.preview?.fingerprint)
    throw new Error(data?.error ?? 'The email preview is unavailable.');
  return data.preview;
}

export const confirmedEmailBody = (
  body: Record<string, unknown>,
  preview: PublicEmailPreview,
): Record<string, unknown> => ({
  ...body,
  emailConfirmed: true,
  emailFingerprint: preview.fingerprint,
});
