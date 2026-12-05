/**
 * Copy of the "Client pays / Worker gets" sheet (Team > person; Project Settings > Defaults
 * for new people) and of the named Extras items (plan 12 sections 4.3 and 4.4; plan 02
 * section 2.3). [en-US, es-ES, pt-BR].
 */
import { paymentAmount } from './payment-money';

type CopyValue = readonly [string, string, string];

const copy = {
  title: [
    'Client pays / Worker gets',
    'El cliente paga / El trabajador recibe',
    'O cliente paga / O trabalhador recebe',
  ],
  titleFor: ['{name} on {project}', '{name} en {project}', '{name} em {project}'],
  help: [
    'Left: what goes on the invoice. Right: what this person is paid. They can differ.',
    'Izquierda: lo que va en la factura. Derecha: lo que recibe esta persona. Pueden ser distintos.',
    'Esquerda: o que vai na fatura. Direita: o que esta pessoa recebe. Podem ser diferentes.',
  ],
  colClient: ['Client pays ({currency})', 'El cliente paga ({currency})', 'O cliente paga ({currency})'],
  colWorker: [
    'Worker gets ({currency})',
    'El trabajador recibe ({currency})',
    'O trabalhador recebe ({currency})',
  ],
  cardHours: ['Hours', 'Horas', 'Horas'],
  cardExtras: ['Extras', 'Extras', 'Extras'],
  cardExpenses: ['Expenses', 'Gastos', 'Despesas'],
  rate: ['Rate per hour', 'Tarifa por hora', 'Tarifa por hora'],
  pay: ['Pay per hour', 'Pago por hora', 'Pagamento por hora'],
  overtime: ['Overtime', 'Horas extra', 'Horas extras'],
  overtimeProject: [
    'Follows the project',
    'Sigue al proyecto',
    'Segue o projeto',
  ],
  overtimeMultiplier: ['Regular rate x', 'Tarifa normal x', 'Tarifa normal x'],
  overtimeFixed: ['Fixed rate per hour', 'Tarifa fija por hora', 'Tarifa fixa por hora'],
  hoursEdit: [
    'Change the rate and the pay in the Rate row of this person.',
    'Cambia la tarifa y el pago en la fila Tarifa de esta persona.',
    'Altere a tarifa e o pagamento na linha Tarifa desta pessoa.',
  ],
  notSet: ['Not set', 'Sin definir', 'Não definido'],
  emptyClient: [
    'Empty = not charged to the client.',
    'Vacío = no se cobra al cliente.',
    'Vazio = não é cobrado do cliente.',
  ],
  emptyWorker: [
    'Empty = the worker gets nothing and does not see it.',
    'Vacío = el trabajador no recibe nada y no lo ve.',
    'Vazio = o trabalhador não recebe nada e não vê.',
  ],
  emptyNotUsed: ['Empty = not used.', 'Vacío = no se usa.', 'Vazio = não é usado.'],
  workerSees: ['The worker sees: {text}', 'El trabajador ve: {text}', 'O trabalhador vê: {text}'],
  workerSeesNothing: [
    'The worker sees nothing about this.',
    'El trabajador no ve nada de esto.',
    'O trabalhador não vê nada disto.',
  ],
  workerSeesHours: [
    'The worker sees his hours, not the pay per hour.',
    'El trabajador ve sus horas, no el pago por hora.',
    'O trabalhador vê as horas dele, não o pagamento por hora.',
  ],
  clientOnly: [
    'The worker does not see this item.',
    'El trabajador no ve este concepto.',
    'O trabalhador não vê este item.',
  ],
  workerOnly: [
    'Worker only. Nothing goes on the invoice.',
    'Solo trabajador. No va nada en la factura.',
    'Só trabalhador. Nada vai na fatura.',
  ],
  bothEmpty: [
    'Type at least one amount, or remove this extra.',
    'Escribe al menos un importe o quita este extra.',
    'Digite pelo menos um valor ou remova este extra.',
  ],
  duplicate: ['{item} is already on this list.', '{item} ya está en esta lista.', '{item} já está nesta lista.'],
  appliesFrom: ['Applies from', 'Se aplica desde', 'Vale a partir de'],
  appliesFromHelp: [
    'Earlier days keep the old values.',
    'Los días anteriores mantienen los valores anteriores.',
    'Os dias anteriores mantêm os valores anteriores.',
  ],
  appliesFromStart: [
    'Applies from the first day on the project.',
    'Se aplica desde el primer día en el proyecto.',
    'Vale desde o primeiro dia no projeto.',
  ],
  historyNote: [
    'Issued invoices and paid periods do not change.',
    'Las facturas emitidas y los periodos pagados no cambian.',
    'As faturas emitidas e os períodos pagos não mudam.',
  ],
  save: ['Save', 'Guardar', 'Salvar'],
  saved: ['Saved for {name}.', 'Guardado para {name}.', 'Salvo para {name}.'],
  savedProject: ['Defaults saved.', 'Valores guardados.', 'Valores salvos.'],
  saveFailed: ['Not saved. Reload the page and try again.', 'No se guardó. Recarga la página e inténtalo de nuevo.', 'Não foi salvo. Recarregue a página e tente de novo.'],
  projectTitle: ['Defaults for new people', 'Valores para personas nuevas', 'Valores para novas pessoas'],
  projectHelp: [
    'People added later start with these values. People already on the project do not change.',
    'Las personas que se añadan después empiezan con estos valores. Las que ya están no cambian.',
    'As pessoas adicionadas depois começam com estes valores. As que já estão não mudam.',
  ],
  projectWorkerCurrency: [
    'Worker amounts here are in {currency}. They apply only to people paid in {currency}.',
    'Los importes del trabajador aquí van en {currency}. Solo se aplican a quien cobra en {currency}.',
    'Os valores do trabalhador aqui são em {currency}. Só valem para quem recebe em {currency}.',
  ],
  empty: [
    'Nothing set yet. Type what the client pays and what this person gets.',
    'Aún no hay nada. Escribe lo que paga el cliente y lo que recibe esta persona.',
    'Ainda não há nada. Digite o que o cliente paga e o que esta pessoa recebe.',
  ],
  // Extras items (4.4)
  addItem: ['Add an extra', 'Añadir un extra', 'Adicionar um extra'],
  kind: ['Extra', 'Extra', 'Extra'],
  kindPerDiem: ['Per diem', 'Viáticos', 'Diária'],
  kindMeals: ['Meals', 'Comidas', 'Refeições'],
  kindSafety: ['Safety allowance', 'Complemento de seguridad', 'Adicional de segurança'],
  kindHotel: ['Hotel allowance', 'Complemento de hotel', 'Adicional de hotel'],
  kindTravel: ['Travel allowance', 'Complemento de viaje', 'Adicional de viagem'],
  kindOther: ['Other', 'Otro', 'Outro'],
  itemName: ['Name', 'Nombre', 'Nome'],
  itemNameHelp: [
    'Your own name for this extra. It is used on screens and, if you leave the invoice text empty, on the invoice.',
    'Tu nombre para este extra. Se usa en pantalla y, si dejas vacío el texto de la factura, en la factura.',
    'Seu nome para este extra. Aparece nas telas e, se o texto da fatura ficar vazio, na fatura.',
  ],
  clientUnit: ['Client pays, each ({currency})', 'El cliente paga, cada uno ({currency})', 'O cliente paga, cada ({currency})'],
  workerUnit: [
    'Worker gets, each ({currency})',
    'El trabajador recibe, cada uno ({currency})',
    'O trabalhador recebe, cada ({currency})',
  ],
  counted: ['Counted', 'Se cuenta', 'Contagem'],
  countedDay: ['Each day with approved hours', 'Cada día con horas aprobadas', 'Cada dia com horas aprovadas'],
  countedMonth: ['Once a month', 'Una vez al mes', 'Uma vez por mês'],
  countedQty: ['Quantity the worker enters', 'Cantidad que indica el trabajador', 'Quantidade informada pelo trabalhador'],
  countedQtyHelp: [
    'The worker types how many on an expense. The client is charged the same quantity at the client amount.',
    'El trabajador indica cuántos en un gasto. Al cliente se le cobra la misma cantidad al importe del cliente.',
    'O trabalhador informa quantos em uma despesa. O cliente paga a mesma quantidade pelo valor do cliente.',
  ],
  countedNights: ['Nights the worker enters', 'Noches que indica el trabajador', 'Noites informadas pelo trabalhador'],
  countedNightsHelp: [
    'Billed per night from the worker\'s hotel claim: the client is charged the same nights at the client amount.',
    'Se factura por noche desde el gasto de hotel del trabajador: al cliente se le cobran las mismas noches al importe del cliente.',
    'Faturado por noite a partir da despesa de hotel do trabalhador: o cliente paga as mesmas noites pelo valor do cliente.',
  ],
  invoiceText: ['Text on the invoice', 'Texto en la factura', 'Texto na fatura'],
  invoiceTextHelp: [
    'What the client reads on the line. Leave empty to print "{default}".',
    'Lo que lee el cliente en la línea. Déjalo vacío para imprimir «{default}».',
    'O que o cliente lê na linha. Deixe vazio para imprimir "{default}".',
  ],
  replaces: ['Replaces worker claims for', 'Sustituye gastos del trabajador de', 'Substitui despesas do trabalhador de'],
  replacesHelp: [
    'Expenses in these categories are not charged to the client on top of this extra.',
    'Los gastos de estas categorías no se cobran al cliente además de este extra.',
    'As despesas destas categorias não são cobradas do cliente além deste extra.',
  ],
  remove: ['Remove this extra', 'Quitar este extra', 'Remover este extra'],
  // Worker preview lines (4.4 / 4.22)
  previewDay: ['{item} · {unit} per day', '{item} · {unit} por día', '{item} · {unit} por dia'],
  previewMonth: ['{item} · {unit} per month', '{item} · {unit} al mes', '{item} · {unit} por mês'],
  previewQty: ['{item} · {unit} each', '{item} · {unit} por unidad', '{item} · {unit} por unidade'],
  previewNight: ['{item} · {unit} per night', '{item} · {unit} por noche', '{item} · {unit} por noite'],
  lineNights: [
    '{item} · {n} nights x {unit} = {total}',
    '{item} · {n} noches x {unit} = {total}',
    '{item} · {n} noites x {unit} = {total}',
  ],
  lineNightOne: [
    '{item} · 1 night x {unit} = {total}',
    '{item} · 1 noche x {unit} = {total}',
    '{item} · 1 noite x {unit} = {total}',
  ],
  lineDay: [
    '{item} · {n} days x {unit} = {total}',
    '{item} · {n} días x {unit} = {total}',
    '{item} · {n} dias x {unit} = {total}',
  ],
  lineDayOne: [
    '{item} · 1 day x {unit} = {total}',
    '{item} · 1 día x {unit} = {total}',
    '{item} · 1 dia x {unit} = {total}',
  ],
  lineMonth: [
    '{item} · {n} months x {unit} = {total}',
    '{item} · {n} meses x {unit} = {total}',
    '{item} · {n} meses x {unit} = {total}',
  ],
  lineMonthOne: [
    '{item} · 1 month x {unit} = {total}',
    '{item} · 1 mes x {unit} = {total}',
    '{item} · 1 mês x {unit} = {total}',
  ],
  // Expenses card
  expensesClient: ['Charge to client', 'Cobrar al cliente', 'Cobrar do cliente'],
  expensesWorker: ['Refund to worker', 'Reembolsar al trabajador', 'Reembolsar ao trabalhador'],
  expensesFollow: ['Follows the project', 'Sigue al proyecto', 'Segue o projeto'],
  yes: ['Yes', 'Sí', 'Sim'],
  no: ['No', 'No', 'Não'],
  atCost: ['At cost', 'Al coste', 'Ao custo'],
  sourceProject: ['project', 'proyecto', 'projeto'],
  sourcePerson: ['this person', 'esta persona', 'esta pessoa'],
} satisfies Record<string, CopyValue>;

export type ClientWorkerTermsCopyKey = keyof typeof copy;

export function termsText(
  locale: string | undefined,
  key: ClientWorkerTermsCopyKey,
  params: Record<string, string | number> = {},
): string {
  const index = locale?.startsWith('es') ? 1 : locale?.startsWith('pt') ? 2 : 0;
  let value: string = copy[key]?.[index] ?? copy[key]?.[0] ?? key;
  for (const [name, replacement] of Object.entries(params))
    value = value.replaceAll(`{${name}}`, String(replacement));
  return value;
}

export const EXTRA_ITEM_KINDS = ['per_diem', 'meals', 'safety', 'hotel', 'travel', 'other'] as const;
export type ExtraItemKind = (typeof EXTRA_ITEM_KINDS)[number];
export type ExtraCounted = 'day' | 'month' | 'quantity';

const KIND_KEYS: Record<ExtraItemKind, ClientWorkerTermsCopyKey> = {
  per_diem: 'kindPerDiem',
  meals: 'kindMeals',
  safety: 'kindSafety',
  hotel: 'kindHotel',
  travel: 'kindTravel',
  other: 'kindOther',
};

/** The name of an item on screens: the own name for 'other', else the kind in the language. */
export function extraItemDisplayName(
  locale: string | undefined,
  kind: string,
  name?: string | null,
): string {
  if (kind === 'other') return (name ?? '').trim() || termsText(locale, 'kindOther');
  return termsText(locale, KIND_KEYS[kind as ExtraItemKind] ?? 'kindOther');
}

/** Standard English invoice name of a kind (what an empty invoice text prints). */
export function extraItemInvoiceDefault(kind: string, name?: string | null): string {
  if (kind === 'other') return (name ?? '').trim() || 'Extra';
  return copy[KIND_KEYS[kind as ExtraItemKind] ?? 'kindOther'][0];
}

/** An Extras item whose quantity is nights: kind 'hotel' counted by quantity. */
export function isNightsItem(item: Readonly<{ kind: string; counted: string }>): boolean {
  return item.kind === 'hotel' && item.counted === 'quantity';
}

/**
 * The line a worker reads for one of his own extras: "Per diem · 3 days x 40.00 USD =
 * 120.00 USD". With no counted unit yet: "Per diem · 40.00 USD per day". `unit` and `total`
 * come already formatted in the worker's pay currency.
 */
export function workerExtraLine(
  locale: string | undefined,
  line: Readonly<{
    kind: string;
    name?: string | null;
    counted: ExtraCounted;
    units: number;
    unit: string;
    total: string;
  }>,
): string {
  const item = extraItemDisplayName(locale, line.kind, line.name);
  // A hotel counted by quantity is counted in nights (owner decision 2026-12-05).
  if (isNightsItem(line))
    return line.units > 0
      ? termsText(locale, line.units === 1 ? 'lineNightOne' : 'lineNights', {
          item,
          n: line.units,
          unit: line.unit,
          total: line.total,
        })
      : termsText(locale, 'previewNight', { item, unit: line.unit });
  if (line.counted === 'quantity' || line.units <= 0)
    return termsText(
      locale,
      line.counted === 'month' ? 'previewMonth' : line.counted === 'quantity' ? 'previewQty' : 'previewDay',
      { item, unit: line.unit },
    );
  const key: ClientWorkerTermsCopyKey =
    line.counted === 'month'
      ? line.units === 1
        ? 'lineMonthOne'
        : 'lineMonth'
      : line.units === 1
        ? 'lineDayOne'
        : 'lineDay';
  return termsText(locale, key, { item, n: line.units, unit: line.unit, total: line.total });
}

/** Minor digits of the supported currencies (mirrors @ja/money; JPY has none). */
const minorDigits = (currency: string) => (currency === 'JPY' ? 0 : 2);

/** Typed amount ("40", "40.5", "40,50") → exact minor units; null when empty, 0 or invalid. */
export function typedMinor(text: string, currency: string): bigint | null {
  const digits = minorDigits(currency);
  const match = (
    digits === 0 ? /^(\d{1,9})$/u : /^(\d{1,9})(?:[.,](\d{1,2}))?$/u
  ).exec(String(text ?? '').trim());
  if (!match) return null;
  const value =
    BigInt(match[1]!) * 10n ** BigInt(digits) +
    (digits === 0 ? 0n : BigInt((match[2] ?? '').padEnd(digits, '0') || '0'));
  return value > 0n ? value : null;
}

/** BCP 47 tag of the portal money formatting for a page language. */
export const termsLocaleTag = (locale: string | undefined): string =>
  locale?.startsWith('es') ? 'es-ES' : locale?.startsWith('pt') ? 'pt-BR' : 'en-US';

/**
 * Exact minor units → "120.00 USD" (en), "120,00 USD" (es, pt), with the separators of the
 * portal money formatter for the language.
 */
export function minorWithCurrency(
  minor: bigint | string,
  currency: string,
  locale: string | undefined,
): string {
  return `${paymentAmount(minor.toString(), currency, termsLocaleTag(locale))} ${currency}`;
}
