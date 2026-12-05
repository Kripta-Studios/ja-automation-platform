import type { PortalLocale } from '$lib/portal-i18n';

/**
 * Open point 26: "Amount invoiced outside" on hours and expenses marked "invoiced outside the
 * system" (single entry, bulk, and the later edit). Short words, en/es/pt, same terms as plan
 * 12 ("Invoiced outside", "Facturado fuera", "Faturado fora"; "Income", "Ingresos", "Receita").
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  title: [
    'Amount invoiced outside (optional)',
    'Importe facturado fuera (opcional)',
    'Valor faturado fora (opcional)',
  ],
  help: [
    'Type it to count it as income. Leave it empty and these hours stay out of profit.',
    'Escríbelo para que cuente como ingreso. Si lo dejas vacío, estas horas quedan fuera de la ganancia.',
    'Digite para contar como receita. Se deixar vazio, estas horas ficam fora do lucro.',
  ],
  helpExpense: [
    'Type it to count it as income. Leave it empty and this expense is only a cost.',
    'Escríbelo para que cuente como ingreso. Si lo dejas vacío, este gasto solo es coste.',
    'Digite para contar como receita. Se deixar vazio, esta despesa é só custo.',
  ],
  helpBulk: [
    'One total for all the selected hours, split by hours. One project at a time.',
    'Un total para todas las horas elegidas, repartido por horas. Un proyecto cada vez.',
    'Um total para todas as horas escolhidas, dividido por horas. Um projeto de cada vez.',
  ],
  amount: ['Amount', 'Importe', 'Valor'],
  currency: ['Currency', 'Moneda', 'Moeda'],
  date: ['Invoice date', 'Fecha de la factura', 'Data da fatura'],
  shown: [
    'Invoiced outside: {amount}, invoice of {date}. Counts as income.',
    'Facturado fuera: {amount}, factura del {date}. Cuenta como ingreso.',
    'Faturado fora: {amount}, fatura de {date}. Conta como receita.',
  ],
  part: [
    'Part of {total}, split by hours.',
    'Parte de {total}, repartido por horas.',
    'Parte de {total}, dividido por horas.',
  ],
  none: [
    'No amount typed: not in profit.',
    'Sin importe: no entra en la ganancia.',
    'Sem valor: não entra no lucro.',
  ],
  add: ['Add the amount', 'Añadir el importe', 'Adicionar o valor'],
  change: ['Change the amount', 'Cambiar el importe', 'Alterar o valor'],
  remove: ['Remove the amount', 'Quitar el importe', 'Remover o valor'],
  save: ['Save the amount', 'Guardar el importe', 'Salvar o valor'],
  reason: ['Reason (optional)', 'Motivo (opcional)', 'Motivo (opcional)'],
  invalid: [
    'Enter the amount, more than 0, and the invoice date.',
    'Escribe el importe, mayor que 0, y la fecha de la factura.',
    'Digite o valor, maior que 0, e a data da fatura.',
  ],
  reasonRequired: [
    'Write a reason of at least 3 characters.',
    'Escribe un motivo de al menos 3 caracteres.',
    'Escreva um motivo de pelo menos 3 caracteres.',
  ],
  saving: ['Saving…', 'Guardando…', 'Salvando…'],
  saved: ['Saved.', 'Guardado.', 'Salvo.'],
  failed: ['Not saved: {reason}', 'No guardado: {reason}', 'Não salvo: {reason}'],
  failedUnknown: [
    'Reload the page and try again.',
    'Recarga la página e inténtalo de nuevo.',
    'Recarregue a página e tente novamente.',
  ],
} satisfies Record<string, Triple>;

export type ExternalIncomeCopyKey = keyof typeof copy;

/** Server messages of the amount (English source) in the viewer's language. */
const serverCopy: Record<string, Triple> = {
  'Choose the currency of the outside invoice': [
    'Choose the currency of the outside invoice',
    'Elige la moneda de la factura externa',
    'Escolha a moeda da fatura externa',
  ],
  'Enter the amount invoiced outside, more than 0': [
    'Enter the amount invoiced outside, more than 0',
    'Escribe el importe facturado fuera, mayor que 0',
    'Digite o valor faturado fora, maior que 0',
  ],
  'Enter the date of the outside invoice': [
    'Enter the date of the outside invoice',
    'Escribe la fecha de la factura externa',
    'Digite a data da fatura externa',
  ],
  'The date of the outside invoice cannot be in the future': [
    'The date of the outside invoice cannot be in the future',
    'La fecha de la factura externa no puede ser futura',
    'A data da fatura externa não pode ser futura',
  ],
  'Type the amount invoiced outside for one project at a time': [
    'Type the amount invoiced outside for one project at a time',
    'Escribe el importe facturado fuera de un proyecto cada vez',
    'Digite o valor faturado fora de um projeto de cada vez',
  ],
  'The amount is too small to split over these hours': [
    'The amount is too small to split over these hours',
    'El importe es demasiado pequeño para repartirlo entre estas horas',
    'O valor é pequeno demais para dividir entre estas horas',
  ],
  'This amount changed. Reload before continuing.': [
    'This amount changed. Reload before continuing.',
    'Este importe ha cambiado. Recarga antes de seguir.',
    'Este valor mudou. Recarregue antes de continuar.',
  ],
  'Saving an amount invoiced outside needs the database update.': [
    'Saving an amount invoiced outside needs the database update.',
    'Guardar un importe facturado fuera necesita la actualización de la base de datos.',
    'Salvar um valor faturado fora precisa da atualização do banco de dados.',
  ],
  'An amount invoiced outside is only used for invoiced outside': [
    'An amount invoiced outside is only used for invoiced outside',
    'El importe facturado fuera solo se usa al marcar como facturado fuera',
    'O valor faturado fora só é usado ao marcar como faturado fora',
  ],
};

function index(locale: PortalLocale | string): 0 | 1 | 2 {
  return locale === 'es' ? 1 : locale === 'pt' ? 2 : 0;
}

export function externalIncomeText(
  locale: PortalLocale | string,
  key: ExternalIncomeCopyKey,
  params: Record<string, string | number> = {},
): string {
  return Object.entries(params).reduce<string>(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    copy[key][index(locale)],
  );
}

/** A server message about the amount in the viewer's language, or null when not one of them. */
export function externalIncomeServerText(locale: PortalLocale | string, message: string): string | null {
  return serverCopy[message]?.[index(locale)] ?? null;
}
