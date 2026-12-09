import type { PortalLocale } from '$lib/portal-i18n';

/**
 * Copy of "Invoice in another currency" on New invoice (per-invoice FX, owner request
 * 2026-12-08). Plain words for the owner, en/es/pt. `{name}` placeholders are filled by
 * `invoiceFxFormat`.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  title: ['Invoice in another currency', 'Facturar en otra moneda', 'Faturar noutra moeda'],
  intro: [
    'The project stays in {currency}. Only this invoice is converted, at the rate below.',
    'El proyecto sigue en {currency}. Solo esta factura se convierte, al tipo de abajo.',
    'O projeto continua em {currency}. Só esta fatura é convertida, à taxa abaixo.',
  ],
  currency: ['Invoice currency', 'Moneda de la factura', 'Moeda da fatura'],
  noConversion: ['{currency} (project currency, no conversion)', '{currency} (moneda del proyecto, sin conversión)', '{currency} (moeda do projeto, sem conversão)'],
  loading: ['Looking up the rate…', 'Buscando el tipo de cambio…', 'A procurar a taxa…'],
  loadFailed: ['The rate could not be loaded. Type it yourself or try again.', 'No se pudo cargar el tipo. Escríbelo tú o inténtalo de nuevo.', 'Não foi possível carregar a taxa. Escreva-a ou tente de novo.'],
  sourceEcb: ['ECB, {date}', 'BCE, {date}', 'BCE, {date}'],
  sourcePeg: [
    'derived from USD peg {peg}: ECB 1 {from} = {usd} USD, {date}',
    'derivado de la paridad USD {peg}: BCE 1 {from} = {usd} USD, {date}',
    'derivada da paridade USD {peg}: BCE 1 {from} = {usd} USD, {date}',
  ],
  sourcePegUsd: ['fixed USD peg', 'paridad fija con el USD', 'paridade fixa com o USD'],
  sourceManual: ['manual', 'manual', 'manual'],
  proposed: ['Proposed: {rate}', 'Propuesto: {rate}', 'Proposta: {rate}'],
  rateLabel: ['Rate: 1 {from} = ? {to}', 'Tipo: 1 {from} = ? {to}', 'Taxa: 1 {from} = ? {to}'],
  rateHelp: [
    'You can type your own rate (for example the one agreed with the client).',
    'Puedes escribir tu propio tipo (por ejemplo, el acordado con el cliente).',
    'Pode escrever a sua taxa (por exemplo, a acordada com o cliente).',
  ],
  rateInvalid: ['Enter a rate like 3.9902 (more than 0).', 'Escribe un tipo como 3,9902 (más de 0).', 'Escreva uma taxa como 3,9902 (mais de 0).'],
  manualBadge: ['Manual rate', 'Tipo manual', 'Taxa manual'],
  useProposed: ['Use proposed rate', 'Usar el tipo propuesto', 'Usar a taxa proposta'],
  manualRequired: [
    'There is no published rate for {to}. Type the rate you want to use.',
    'No hay un tipo publicado para {to}. Escribe el tipo que quieres usar.',
    'Não há uma taxa publicada para {to}. Escreva a taxa que quer usar.',
  ],
  stale: [
    'This rate is {days} business days old.',
    'Este tipo tiene {days} días hábiles.',
    'Esta taxa tem {days} dias úteis.',
  ],
  staleConfirm: ['Use this rate anyway', 'Usar este tipo de todos modos', 'Usar esta taxa mesmo assim'],
  note: ['Note (optional)', 'Nota (opcional)', 'Nota (opcional)'],
  noteHelp: ['Why this rate? Saved in the history, not printed.', '¿Por qué este tipo? Se guarda en el historial, no se imprime.', 'Porquê esta taxa? Fica no histórico, não é impressa.'],
  previewTitle: ['What changes', 'Qué cambia', 'O que muda'],
  previewHelp: [
    'Preview before you apply. The amounts are checked again when you apply.',
    'Vista previa antes de aplicar. Los importes se vuelven a comprobar al aplicar.',
    'Pré-visualização antes de aplicar. Os valores são verificados de novo ao aplicar.',
  ],
  line: ['Line', 'Línea', 'Linha'],
  rateColumn: ['Rate', 'Tarifa', 'Tarifa'],
  amountColumn: ['Amount', 'Importe', 'Valor'],
  subtotal: ['Subtotal', 'Subtotal', 'Subtotal'],
  apply: ['Convert this invoice to {to}', 'Convertir esta factura a {to}', 'Converter esta fatura para {to}'],
  applying: ['Converting…', 'Convirtiendo…', 'A converter…'],
  applied: ['This invoice is in {to}', 'Esta factura está en {to}', 'Esta fatura está em {to}'],
  change: ['Change rate', 'Cambiar tipo', 'Alterar taxa'],
  updateRate: ['Use this rate', 'Usar este tipo', 'Usar esta taxa'],
  cancel: ['Cancel', 'Cancelar', 'Cancelar'],
  reset: ['Back to {currency}', 'Volver a {currency}', 'Voltar a {currency}'],
  projectRatesKept: [
    'Project rates are not changed.',
    'Las tarifas del proyecto no cambian.',
    'As tarifas do projeto não mudam.',
  ],
  bankMissing: [
    'Your company has no {to} bank details yet: add them before you issue this invoice.',
    'Tu empresa aún no tiene datos bancarios en {to}: añádelos antes de emitir esta factura.',
    'A sua empresa ainda não tem dados bancários em {to}: adicione-os antes de emitir esta fatura.',
  ],
  ratesConverted: [
    'The rates you typed were converted to {to}. Your descriptions and hours stay as you edited them.',
    'Las tarifas que escribiste se convirtieron a {to}. Tus descripciones y horas se mantienen como las editaste.',
    'As tarifas que escreveu foram convertidas para {to}. As suas descrições e horas ficam como as editou.',
  ],
  ratesCleared: [
    'Some rates you typed could not be converted and were removed. Your descriptions and hours stay as you edited them.',
    'Algunas tarifas que escribiste no se pudieron convertir y se quitaron. Tus descripciones y horas se mantienen como las editaste.',
    'Algumas tarifas que escreveu não puderam ser convertidas e foram removidas. As suas descrições e horas ficam como as editou.',
  ],
  bankAdd: ['Add {to} bank details', 'Añadir datos bancarios en {to}', 'Adicionar dados bancários em {to}'],
  // Billing > Setup > issuer settings: bank accounts for invoices printed in another currency.
  otherBankTitle: [
    'Bank details for other invoice currencies',
    'Datos bancarios para facturas en otras monedas',
    'Dados bancários para faturas em outras moedas',
  ],
  otherBankHelp: [
    'Printed on an invoice of this company that you convert to another currency (for example AED). Payments of that invoice are recorded in that currency.',
    'Se imprimen en una factura de esta empresa que conviertes a otra moneda (por ejemplo AED). Los pagos de esa factura se registran en esa moneda.',
    'São impressos numa fatura desta empresa que converte para outra moeda (por exemplo AED). Os pagamentos dessa fatura são registados nessa moeda.',
  ],
  otherBankOwnerOnly: [
    'Only the owner can add or change these bank details.',
    'Solo el propietario puede añadir o cambiar estos datos bancarios.',
    'Só o proprietário pode adicionar ou alterar estes dados bancários.',
  ],
  otherBankNone: ['No bank details in other currencies yet.', 'Aún no hay datos bancarios en otras monedas.', 'Ainda não há dados bancários em outras moedas.'],
  otherBankAdd: ['Add bank details for another currency', 'Añadir datos bancarios en otra moneda', 'Adicionar dados bancários noutra moeda'],
  otherBankCurrency: ['Currency of the invoices', 'Moneda de las facturas', 'Moeda das faturas'],
  otherBankPick: ['Choose a currency', 'Elige una moneda', 'Escolha uma moeda'],
  otherBankSave: ['Save {currency} bank details', 'Guardar datos bancarios en {currency}', 'Guardar dados bancários em {currency}'],
  otherBankRemove: ['Remove {currency} bank details', 'Quitar datos bancarios en {currency}', 'Remover dados bancários em {currency}'],
  otherBankEdit: ['Change', 'Cambiar', 'Alterar'],
  otherBankSwift: ['Bank SWIFT code', 'Código SWIFT del banco', 'Código SWIFT do banco'],
  otherBankAccount: ['Account number or IBAN', 'Número de cuenta o IBAN', 'Número da conta ou IBAN'],
  otherBankName: ['Bank name', 'Nombre del banco', 'Nome do banco'],
  otherBankBeneficiary: ['Beneficiary', 'Beneficiario', 'Beneficiário'],
  otherBankAccountRequired: ['Enter the account number.', 'Escribe el número de cuenta.', 'Escreva o número da conta.'],
  failed: ['The conversion could not be applied: {reason}', 'No se pudo aplicar la conversión: {reason}', 'Não foi possível aplicar a conversão: {reason}'],
} as const satisfies Record<string, Triple>;

export type InvoiceFxCopyKey = keyof typeof copy;

export function invoiceFxText(locale: PortalLocale, key: InvoiceFxCopyKey): string {
  return copy[key][locale === 'es' ? 1 : locale === 'pt' ? 2 : 0];
}

export function invoiceFxFormat(
  locale: PortalLocale,
  key: InvoiceFxCopyKey,
  params: Record<string, string | number> = {},
): string {
  return invoiceFxText(locale, key).replace(/\{(\w+)\}/gu, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}
