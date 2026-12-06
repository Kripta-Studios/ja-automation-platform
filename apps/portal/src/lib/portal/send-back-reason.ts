import type { PortalLocale } from '../portal-i18n';

/**
 * One rule for every "send back" / "return" note (time, expenses, reports, period
 * reports, supplier hours, crew corrections): optional, up to 2,000 characters.
 * Keep in sync with approvalDecisionSchema / reportDecisionSchema in @ja/schemas.
 */
export const SEND_BACK_REASON_MIN = 0;
export const SEND_BACK_REASON_MAX = 2000;

type SendBackCopy = { label: string; hint: string };

const copy: Record<PortalLocale, SendBackCopy> = {
  en: {
    label: 'What needs fixing? (optional)',
    hint: 'The person who entered it sees your note and can fix and resubmit.',
  },
  es: {
    label: '¿Qué hay que corregir? (opcional)',
    hint: 'Quien lo registró verá tu nota y podrá corregir y reenviar.',
  },
  pt: {
    label: 'O que precisa ser corrigido? (opcional)',
    hint: 'Quem registrou verá sua nota e poderá corrigir e reenviar.',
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
