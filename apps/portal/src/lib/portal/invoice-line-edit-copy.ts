import type { PortalLocale } from '$lib/portal-i18n';

/**
 * Copy of the per-line editor on New invoice (owner request 2026-12-08): edit description,
 * hours, rate and amount of any row, or remove it from this invoice. Plain words, en/es/pt.
 * `{name}` style placeholders are filled by `invoiceLineEditFormat`.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  edit: ['Edit', 'Editar', 'Editar'],
  editLine: ['Edit line: {name}', 'Editar línea: {name}', 'Editar linha: {name}'],
  remove: ['Remove', 'Quitar', 'Remover'],
  removeLine: ['Remove from this invoice: {name}', 'Quitar de esta factura: {name}', 'Remover desta fatura: {name}'],
  description: ['Description', 'Descripción', 'Descrição'],
  descriptionHelp: [
    'Printed on the invoice and the PDF.',
    'Se imprime en la factura y en el PDF.',
    'Impressa na fatura e no PDF.',
  ],
  hours: ['Hours', 'Horas', 'Horas'],
  hoursHelp: ['For example 12, 12.5 or 12:30.', 'Por ejemplo 12, 12,5 o 12:30.', 'Por exemplo 12, 12,5 ou 12:30.'],
  quantity: ['Quantity', 'Cantidad', 'Quantidade'],
  rate: ['Rate ({unit})', 'Tarifa ({unit})', 'Tarifa ({unit})'],
  amount: ['Amount ({currency})', 'Importe ({currency})', 'Valor ({currency})'],
  amountHelp: [
    'Type the amount and the rate is worked out for you.',
    'Escribe el importe y la tarifa se calcula sola.',
    'Digite o valor e a tarifa é calculada.',
  ],
  rateBecomes: ['Rate becomes {rate}.', 'La tarifa queda en {rate}.', 'A tarifa fica em {rate}.'],
  realAmount: [
    'No cent rate gives exactly that amount: the invoice shows {amount}.',
    'Ninguna tarifa en céntimos da ese importe exacto: la factura muestra {amount}.',
    'Nenhuma tarifa em centavos dá esse valor exato: a fatura mostra {amount}.',
  ],
  spread: [
    'Spread over {count} workers in proportion to their hours.',
    'Se reparte entre {count} trabajadores en proporción a sus horas.',
    'Distribuído entre {count} trabalhadores na proporção das horas.',
  ],
  was: ['Before: {value}', 'Antes: {value}', 'Antes: {value}'],
  descriptionInvalid: [
    'Write a description (up to 500 characters).',
    'Escribe una descripción (hasta 500 caracteres).',
    'Escreva uma descrição (até 500 caracteres).',
  ],
  hoursInvalid: [
    'Enter hours like 12, 12.5 or 12:30 (more than 0).',
    'Escribe horas como 12, 12,5 o 12:30 (más de 0).',
    'Digite horas como 12, 12,5 ou 12:30 (mais de 0).',
  ],
  rateInvalid: [
    'Enter a rate like 45 or 45.50.',
    'Escribe una tarifa como 45 o 45,50.',
    'Digite uma tarifa como 45 ou 45,50.',
  ],
  amountInvalid: [
    'Enter an amount like 1080 or 1080.50.',
    'Escribe un importe como 1080 o 1080,50.',
    'Digite um valor como 1080 ou 1080,50.',
  ],
  errorSummary: [
    'Check the highlighted fields.',
    'Revisa los campos marcados.',
    'Verifique os campos marcados.',
  ],
  apply: ['Apply', 'Aplicar', 'Aplicar'],
  applying: ['Applying…', 'Aplicando…', 'Aplicando…'],
  cancel: ['Cancel', 'Cancelar', 'Cancelar'],
  noChange: ['Nothing changed.', 'No has cambiado nada.', 'Nada mudou.'],
  editedBadge: ['Edited for this invoice', 'Editada para esta factura', 'Editada para esta fatura'],
  reset: ['Reset', 'Restablecer', 'Restaurar'],
  resetLine: ['Reset line: {name}', 'Restablecer línea: {name}', 'Restaurar linha: {name}'],
  removed: ['Removed: {name}', 'Quitada: {name}', 'Removida: {name}'],
  removedHelp: [
    'Its records stay open for a later invoice.',
    'Sus registros quedan abiertos para una factura posterior.',
    'Os registros ficam em aberto para uma fatura posterior.',
  ],
  undo: ['Undo', 'Deshacer', 'Desfazer'],
  undoRemove: ['Put back: {name}', 'Volver a poner: {name}', 'Recolocar: {name}'],
  lastLine: [
    'This is the only line left on the invoice, so it cannot be removed. Change it instead, or choose other dates.',
    'Es la única línea que queda en la factura y no se puede quitar. Cámbiala o elige otras fechas.',
    'É a única linha da fatura e não pode ser removida. Altere-a ou escolha outras datas.',
  ],
  removedShared: [
    'Some of these records were also counted in: {names}. Those lines changed too. Use Undo to put them back.',
    'Algunos de estos registros también contaban en: {names}. Esas líneas también cambiaron. Usa Deshacer para volver a ponerlos.',
    'Alguns destes registros também contavam em: {names}. Essas linhas também mudaram. Use Desfazer para recolocá-los.',
  ],
  scopeInvoice: ['Change this invoice only', 'Cambiar solo esta factura', 'Alterar só esta fatura'],
  scopeInvoiceHelp: [
    'The worker’s records stay as they are.',
    'Los registros del trabajador no cambian.',
    'Os registros do trabalhador não mudam.',
  ],
  layoutKept: [
    '{count} line edit(s) made with “{layout}” apply only to that layout. Switch back to use them.',
    '{count} cambio(s) de línea hechos con «{layout}» solo valen para esa vista. Vuelve a ella para usarlos.',
    '{count} alteração(ões) de linha feitas com «{layout}» só valem para esse modo. Volte a ele para usá-las.',
  ],
  editFailed: [
    'This change could not be applied: {reason}',
    'No se pudo aplicar el cambio: {reason}',
    'Não foi possível aplicar a alteração: {reason}',
  ],
  currencyCleared: [
    'Line changes were cleared because the currency changed.',
    'Se borraron los cambios de línea porque cambió la moneda.',
    'As alterações de linha foram apagadas porque a moeda mudou.',
  ],
  perHour: ['{currency}/h', '{currency}/h', '{currency}/h'],
  perUnit: ['{currency}/{unit}', '{currency}/{unit}', '{currency}/{unit}'],
} as const satisfies Record<string, Triple>;

export type InvoiceLineEditCopyKey = keyof typeof copy;

export function invoiceLineEditText(locale: PortalLocale, key: InvoiceLineEditCopyKey): string {
  return copy[key][locale === 'es' ? 1 : locale === 'pt' ? 2 : 0];
}

export function invoiceLineEditFormat(
  locale: PortalLocale,
  key: InvoiceLineEditCopyKey,
  params: Record<string, string | number> = {},
): string {
  return invoiceLineEditText(locale, key).replace(/\{(\w+)\}/gu, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}
