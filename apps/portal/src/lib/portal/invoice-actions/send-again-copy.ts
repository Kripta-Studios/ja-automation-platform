import type { PortalLocale } from '$lib/portal-i18n';

/**
 * Copy for an invoice e-mail that was already requested before (same invoice, address, PDF
 * and text): nothing new is sent unless the person presses "Send again" and confirms the
 * e-mail once more. Plain words, en / es (tú) / pt-BR.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  alreadySent: [
    'Already sent to {list} earlier — not sent again.',
    'Ya se envió a {list} antes; no se ha vuelto a enviar.',
    'Já enviado para {list} antes — não foi enviado de novo.',
  ],
  unclear: [
    'Unclear — check before sending again. The mail server did not confirm the earlier email; it may have arrived.',
    'Dudoso: compruébalo antes de volver a enviarlo. El servidor de correo no confirmó el envío anterior; puede que haya llegado.',
    'Incerto — verifique antes de enviar de novo. O servidor de e-mail não confirmou o envio anterior; ele pode ter chegado.',
  ],
  // Same words as the server refusal (UNCLEAR_RESEND_OWNER_ONLY, invoice-email-form.ts) and its
  // translations (email-confirm-literals.ts), so a finance user reads one message everywhere.
  unclearOwner: [
    'Only the owner can send again after an unclear delivery.',
    'Solo el propietario puede volver a enviarlo después de un envío dudoso.',
    'Só o proprietário pode enviar de novo depois de um envio incerto.',
  ],
  sendAgain: ['Send again', 'Enviar de nuevo', 'Enviar novamente'],
  sendAgainHelp: [
    'You will see the email once more before it is sent.',
    'Verás el correo una vez más antes de que se envíe.',
    'Você verá o e-mail mais uma vez antes do envio.',
  ],
} as const satisfies Record<string, Triple>;

export type SendAgainCopyKey = keyof typeof copy;
export const SEND_AGAIN_COPY_KEYS = Object.keys(copy) as SendAgainCopyKey[];

export function sendAgainText(
  locale: PortalLocale | string,
  key: SendAgainCopyKey,
  params: Record<string, string | number> = {},
): string {
  const index = locale === 'es' ? 1 : locale === 'pt' ? 2 : 0;
  const text: string = copy[key][index];
  return Object.entries(params).reduce<string>(
    (out, [name, value]) => out.replaceAll(`{${name}}`, String(value)),
    text,
  );
}

/** Addresses the server reported as already sent (`reusedTo` of the send answer). */
export function reusedAddresses(answer: Record<string, unknown> | undefined): string[] {
  const value = answer?.reusedTo;
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.length > 0) : [];
}

/** The answer codes of an unclear earlier delivery (invoice page and Billing list). */
export function isUnclearDeliveryAnswer(answer: Record<string, unknown> | undefined): boolean {
  return answer?.code === 'BILLING_EMAIL_DELIVERY_UNCERTAIN' || answer?.code === 'INVOICE_EMAIL_DELIVERY_UNCERTAIN';
}
