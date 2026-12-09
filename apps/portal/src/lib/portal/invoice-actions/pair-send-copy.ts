import type { PortalLocale } from '$lib/portal-i18n';

/**
 * Copy for sending the hours invoice and the expenses invoice together (the "pair" review):
 * the file list of each invoice and the "Update the emails" step after a change. Plain words,
 * en / es (tú) / pt-BR.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  filesFor: [
    'Files sent with {number}',
    'Archivos que van con {number}',
    'Arquivos enviados com {number}',
  ],
  changedHelp: [
    'You changed the files. Press "Update the emails" to see the new emails before sending.',
    'Cambiaste los archivos. Pulsa "Actualizar los correos" para ver los correos nuevos antes de enviarlos.',
    'Você mudou os arquivos. Pressione "Atualizar os e-mails" para ver os novos e-mails antes de enviar.',
  ],
  update: ['Update the emails', 'Actualizar los correos', 'Atualizar os e-mails'],
  sameFileTwice: [
    '"{file}" is ticked on both invoices. A file can go with only one of them.',
    '"{file}" está marcado en las dos facturas. Un archivo solo puede ir con una de ellas.',
    '"{file}" está marcado nas duas faturas. Um arquivo só pode ir com uma delas.',
  ],
} as const satisfies Record<string, Triple>;

export type PairSendCopyKey = keyof typeof copy;
export const PAIR_SEND_COPY_KEYS = Object.keys(copy) as PairSendCopyKey[];

export function pairSendText(
  locale: PortalLocale | string,
  key: PairSendCopyKey,
  params: Record<string, string | number> = {},
): string {
  const index = locale === 'es' ? 1 : locale === 'pt' ? 2 : 0;
  const text: string = copy[key][index];
  return Object.entries(params).reduce<string>(
    (out, [name, value]) => out.replaceAll(`{${name}}`, String(value)),
    text,
  );
}
