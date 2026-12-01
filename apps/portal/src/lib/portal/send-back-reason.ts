import type { PortalLocale } from '../portal-i18n';

/**
 * One rule for every "send back" / "return" note (time, expenses, reports, period
 * reports, supplier hours, crew corrections): required, 3 to 2,000 characters.
 * Keep in sync with approvalDecisionSchema / reportDecisionSchema in @ja/schemas.
 */
export const SEND_BACK_REASON_MIN = 3;
export const SEND_BACK_REASON_MAX = 2000;

type SendBackCopy = { label: string; hint: string; tooShort: string };

const copy: Record<PortalLocale, SendBackCopy> = {
  en: {
    label: 'What needs fixing?',
    hint: 'The person who entered it sees your note and can fix and resubmit. 3 to 2,000 characters.',
    tooShort: 'Write at least 3 characters so they know what to fix.',
  },
  es: {
    label: '¿Qué hay que corregir?',
    hint: 'Quien lo registró verá tu nota y podrá corregir y reenviar. De 3 a 2000 caracteres.',
    tooShort: 'Escribe al menos 3 caracteres para que sepa qué corregir.',
  },
  pt: {
    label: 'O que precisa ser corrigido?',
    hint: 'Quem registrou verá sua nota e poderá corrigir e reenviar. De 3 a 2.000 caracteres.',
    tooShort: 'Escreva pelo menos 3 caracteres para que saiba o que corrigir.',
  },
};

export function sendBackReasonCopy(locale: PortalLocale): SendBackCopy {
  return copy[locale] ?? copy.en;
}

/** True when the note satisfies the shared rule (after trimming). */
export function isValidSendBackReason(value: unknown): boolean {
  const text = typeof value === 'string' ? value.trim() : '';
  return text.length >= SEND_BACK_REASON_MIN && text.length <= SEND_BACK_REASON_MAX;
}
