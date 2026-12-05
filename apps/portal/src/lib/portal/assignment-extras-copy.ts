/**
 * Copy for the optional per-person "Extras" (per diem, safety allowance, overtime, expenses)
 * on Add people / assignment edit, and the invoice component switches (owner request
 * 2026-11-25). [en-US, es-ES, pt-BR].
 */
import { supplierCarrierLabel, supplierExpenseText } from './supplier-expense-copy';
import {
  extraItemDisplayName,
  minorWithCurrency,
  workerExtraLine,
  type ExtraCounted,
  type ExtraItemKind,
} from './client-worker-terms-copy';

type CopyValue = readonly [string, string, string];

const copy = {
  extras: ['Extras (optional)', 'Extras (opcional)', 'Extras (opcional)'],
  extrasHelp: [
    'Only if this person has them. Leave a box empty when it does not apply. The client amount goes on invoices; the worker amount goes into their pay.',
    'Solo si esta persona los tiene. Deja vacío lo que no aplique. El importe del cliente va en las facturas; el del trabajador, en su pago.',
    'Só se esta pessoa tiver. Deixe vazio o que não se aplica. O valor do cliente vai nas faturas; o do trabalhador, no pagamento dele.',
  ],
  extrasNone: ['No extras', 'Sin extras', 'Sem extras'],
  extrasButton: ['Extras', 'Extras', 'Extras'],
  edit: ['Change', 'Cambiar', 'Alterar'],
  extrasFor: ['Extras for {name}', 'Extras de {name}', 'Extras de {name}'],
  clientSide: [
    'Client pays ({currency})',
    'Paga el cliente ({currency})',
    'Cliente paga ({currency})',
  ],
  workerSide: [
    'Worker gets ({currency})',
    'Recibe el trabajador ({currency})',
    'Trabalhador recebe ({currency})',
  ],
  expenses: ['Expenses', 'Gastos', 'Despesas'],
  expensesProject: [
    'Project rules (no change)',
    'Reglas del proyecto (sin cambios)',
    'Regras do projeto (sem mudança)',
  ],
  expensesNone: ['Not covered', 'No cubiertos', 'Não cobertas'],
  expensesWorker: [
    'Reimbursed to the worker',
    'Se reembolsan al trabajador',
    'Reembolsadas ao trabalhador',
  ],
  expensesClient: ['Recharged to the client', 'Se repercuten al cliente', 'Repassadas ao cliente'],
  expensesBoth: [
    'Reimbursed to the worker and recharged to the client',
    'Se reembolsan al trabajador y se repercuten al cliente',
    'Reembolsadas ao trabalhador e repassadas ao cliente',
  ],
  expensesHelp: [
    'For expenses this person pays.',
    'Para los gastos que paga esta persona.',
    'Para as despesas que esta pessoa paga.',
  ],
  perDiem: [
    'Per diem (per day worked)',
    'Viáticos (por día trabajado)',
    'Diária (por dia trabalhado)',
  ],
  perDiemHelp: [
    'Counted once for each day with approved hours on this project.',
    'Se cuenta una vez por cada día con horas aprobadas en este proyecto.',
    'Conta uma vez por cada dia com horas aprovadas neste projeto.',
  ],
  overtime: ['Overtime', 'Horas extra', 'Horas extras'],
  overtimeHow: ['How', 'Cómo', 'Como'],
  overtimeProject: ['Project rules', 'Reglas del proyecto', 'Regras do projeto'],
  overtimeMultiplier: ['Multiplier (×)', 'Multiplicador (×)', 'Multiplicador (×)'],
  overtimeRate: ['Fixed rate per hour', 'Tarifa fija por hora', 'Valor fixo por hora'],
  overtimeHelp: [
    'For hours marked as overtime (or above the daily limit). A multiplier such as 1.5 applies to the regular rate.',
    'Para horas marcadas como extra (o por encima del límite diario). Un multiplicador como 1.5 se aplica a la tarifa normal.',
    'Para horas marcadas como extras (ou acima do limite diário). Um multiplicador como 1.5 se aplica ao valor normal.',
  ],
  clientMultiplier: ['Client (×)', 'Cliente (×)', 'Cliente (×)'],
  workerMultiplier: ['Worker (×)', 'Trabajador (×)', 'Trabalhador (×)'],
  allowance: [
    'Safety / hazard allowance',
    'Complemento de seguridad / peligrosidad',
    'Adicional de segurança / periculosidade',
  ],
  allowanceHelp: [
    'For example a job in Iraq. Per day: each day with approved hours. Per month: once for each month worked.',
    'Por ejemplo un trabajo en Irak. Por día: cada día con horas aprobadas. Por mes: una vez por cada mes trabajado.',
    'Por exemplo um trabalho no Iraque. Por dia: cada dia com horas aprovadas. Por mês: uma vez por cada mês trabalhado.',
  ],
  perDay: ['Per day', 'Por día', 'Por dia'],
  perMonth: ['Per month', 'Por mes', 'Por mês'],
  changesNote: [
    'Changes apply to days not invoiced or paid yet.',
    'Los cambios se aplican a los días aún no facturados ni pagados.',
    'As mudanças valem para os dias ainda não faturados nem pagos.',
  ],
  effectiveFrom: ['Applies from', 'Se aplica desde', 'Vale a partir de'],
  effectiveFromHelp: [
    'Days before this date keep the previous values for invoices and pay.',
    'Los días anteriores a esta fecha mantienen los valores anteriores en facturas y pagos.',
    'Os dias antes desta data mantêm os valores anteriores em faturas e pagamentos.',
  ],
  appliesFrom: ['Applies from {date}', 'Se aplica desde el {date}', 'Vale a partir de {date}'],
  appliesFromStart: [
    'Applies from the first day of the assignment',
    'Se aplica desde el primer día de la asignación',
    'Vale desde o primeiro dia da alocação',
  ],
  before: ['Before: {summary}', 'Antes: {summary}', 'Antes: {summary}'],
  checkTitle: ['Check per diem by day', 'Comprobar viáticos por día', 'Conferir diárias por dia'],
  checkBeforeStart: [
    '{count} days with hours are before these extras apply (from {date}), so they get no per diem. To include them, choose Edit and set "Applies from" to {start}.',
    '{count} días con horas son anteriores a estos extras (desde el {date}), así que no tienen viáticos. Para incluirlos, elige Editar y pon "Se aplica desde" el {start}.',
    '{count} dias com horas são anteriores a estes extras (a partir de {date}), então não têm diária. Para incluí-los, escolha Editar e defina "Vale a partir de" {start}.',
  ],
  checkDate: ['Day', 'Día', 'Dia'],
  checkHours: ['Hours', 'Horas', 'Horas'],
  checkStatus: ['Hours status', 'Estado de las horas', 'Status das horas'],
  checkClientPerDiem: ['Client per diem', 'Viáticos al cliente', 'Diária ao cliente'],
  checkClientAllowance: ['Client allowance', 'Complemento al cliente', 'Adicional ao cliente'],
  checkWorkerPerDiem: ['Worker per diem', 'Viáticos al trabajador', 'Diária ao trabalhador'],
  checkWorkerAllowance: ['Worker allowance', 'Complemento al trabajador', 'Adicional ao trabalhador'],
  checkInvoice: ['On invoice', 'En factura', 'Na fatura'],
  checkApproved: ['Approved', 'Aprobadas', 'Aprovadas'],
  checkWaiting: ['Waiting for approval', 'Pendientes de aprobar', 'Aguardando aprovação'],
  checkSentBack: ['Sent back', 'Devueltas', 'Devolvidas'],
  checkDraft: ['Draft', 'Borrador', 'Rascunho'],
  checkTotals: [
    'Approved days: {days} · Client {client} {currency} (on invoices {invoiced}, not yet {open}) · Worker {worker} {currency}',
    'Días aprobados: {days} · Cliente {client} {currency} (en facturas {invoiced}, pendiente {open}) · Trabajador {worker} {currency}',
    'Dias aprovados: {days} · Cliente {client} {currency} (em faturas {invoiced}, pendente {open}) · Trabalhador {worker} {currency}',
  ],
  checkNights: ['{date} · {item} · {n} nights', '{date} · {item} · {n} noches', '{date} · {item} · {n} noites'],
  checkNightOne: ['{date} · {item} · 1 night', '{date} · {item} · 1 noche', '{date} · {item} · 1 noite'],
  checkUnits: ['{date} · {item} · {n} x', '{date} · {item} · {n} x', '{date} · {item} · {n} x'],
  checkWaitingTotals: [
    'Waiting for approval: {days} days · client {client} · worker {worker} {currency}',
    'Pendientes de aprobar: {days} días · cliente {client} · trabajador {worker} {currency}',
    'Aguardando aprovação: {days} dias · cliente {client} · trabalhador {worker} {currency}',
  ],
  checkNoDays: [
    'No hours logged yet.',
    'Aún no hay horas registradas.',
    'Ainda não há horas registradas.',
  ],
  checkPrivacy: [
    'Workers only see their own worker amounts, never the client side.',
    'Los trabajadores solo ven sus importes, nunca los del cliente.',
    'Os trabalhadores só veem os próprios valores, nunca os do cliente.',
  ],
  save: ['Save extras', 'Guardar extras', 'Salvar extras'],
  saved: ['{name}: extras saved', '{name}: extras guardados', '{name}: extras salvos'],
  cancel: ['Cancel', 'Cancelar', 'Cancelar'],
  saving: ['Saving…', 'Guardando…', 'Salvando…'],
  addedNoExtras: [
    '{name} was added, but the extras were not saved: {message}',
    '{name} se añadió, pero los extras no se guardaron: {message}',
    '{name} foi adicionado, mas os extras não foram salvos: {message}',
  ],
  summaryPerDiem: ['Per diem {client}/day', 'Viáticos {client}/día', 'Diária {client}/dia'],
  summaryOvertime: ['Overtime {value}', 'Horas extra {value}', 'Horas extras {value}'],
  summaryAllowance: [
    'Allowance {client}/{basis}',
    'Complemento {client}/{basis}',
    'Adicional {client}/{basis}',
  ],
  summaryExpenses: ['Expenses: {value}', 'Gastos: {value}', 'Despesas: {value}'],
  shortNone: ['not covered', 'no cubiertos', 'não cobertas'],
  shortWorker: ['to worker', 'al trabajador', 'ao trabalhador'],
  shortClient: ['to client', 'al cliente', 'ao cliente'],
  shortBoth: ['worker + client', 'trabajador + cliente', 'trabalhador + cliente'],
  day: ['day', 'día', 'dia'],
  month: ['month', 'mes', 'mês'],
  unitNight: ['night', 'noche', 'noite'],
  nights: ['nights', 'noches', 'noites'],
  // Invoice component switches
  includeTitle: [
    'What to bill for each person',
    'Qué facturar de cada persona',
    'O que faturar de cada pessoa',
  ],
  includeHelp: [
    'Untick what you want to leave out of this invoice. Hours, expenses, per diem and allowance left out stay open for a later invoice; overtime left out is not charged.',
    'Desmarca lo que quieras dejar fuera de esta factura. Las horas, gastos, viáticos y complementos que dejes fuera quedan pendientes para otra factura; las horas extra que dejes fuera no se cobran.',
    'Desmarque o que quiser deixar fora desta fatura. Horas, despesas, diárias e adicionais deixados fora ficam pendentes para outra fatura; horas extras deixadas fora não são cobradas.',
  ],
  componentHours: ['Hours', 'Horas', 'Horas'],
  componentOvertime: ['Overtime', 'Horas extra', 'Horas extras'],
  componentPerDiem: ['Per diem', 'Viáticos', 'Diárias'],
  componentAllowance: ['Safety allowance', 'Complemento de seguridad', 'Adicional de segurança'],
  componentExpenses: ['Expenses', 'Gastos', 'Despesas'],
  leftOut: ['left out', 'fuera', 'fora'],
  previewTotal: ['Total of this invoice', 'Total de esta factura', 'Total desta fatura'],
  updating: ['Updating…', 'Actualizando…', 'Atualizando…'],
  // My Pay
  payExtras: ['Extras in this estimate', 'Extras en esta estimación', 'Extras nesta estimativa'],
  // Review 2026-11-29 item 24: no "estimate" wording where pay amounts are hidden.
  payExtrasHidden: ['Extras in this period', 'Extras de este período', 'Extras deste período'],
  payPerDiem: [
    'Per diem · {count} {unit}',
    'Viáticos · {count} {unit}',
    'Diárias · {count} {unit}',
  ],
  payAllowance: [
    'Safety allowance · {count} {unit}',
    'Complemento de seguridad · {count} {unit}',
    'Adicional de segurança · {count} {unit}',
  ],
  // Plan 12 §4.22 (answer 6 of 2026-12-04): his own extras with quantity x unit = total.
  extrasTitle: ['Your extras', 'Tus extras', 'Seus extras'],
  extrasHelpOwn: [
    'Counted on days with approved hours. Ask your manager if a day is missing.',
    'Se cuentan los días con horas aprobadas. Pregunta a tu responsable si falta algún día.',
    'Contam os dias com horas aprovadas. Fale com seu responsável se faltar algum dia.',
  ],
  days: ['days', 'días', 'dias'],
  months: ['months', 'meses', 'meses'],
  waiting: ['waiting for approval', 'pendiente de aprobación', 'aguardando aprovação'],
} satisfies Record<string, CopyValue>;

export type AssignmentExtrasCopyKey = keyof typeof copy;

export function extrasText(
  locale: string | undefined,
  key: AssignmentExtrasCopyKey,
  params: Record<string, string | number> = {},
): string {
  const index = locale?.startsWith('es') ? 1 : locale?.startsWith('pt') ? 2 : 0;
  let value: string = copy[key]?.[index] ?? copy[key]?.[0] ?? key;
  for (const [name, replacement] of Object.entries(params))
    value = value.replaceAll(`{${name}}`, String(replacement));
  return value;
}

/** One named item as typed (mirrors the server's ExtraItemFormValues). */
export type ExtraItemValues = {
  kind: ExtraItemKind;
  name: string;
  counted: ExtraCounted;
  client: string;
  worker: string;
  invoiceText: string;
  replaces: string[];
};

/** Form values of the Extras block (mirrors the server's ExtrasFormValues). */
export type ExtrasValues = {
  version: number;
  /** Named items (R1). When present they are what is saved. */
  items?: ExtraItemValues[];
  /** Currency of the worker amounts (pay currency). */
  workerCurrency?: string;
  perDiemClient: string;
  perDiemWorker: string;
  allowanceBasis: '' | 'day' | 'month';
  allowanceClient: string;
  allowanceWorker: string;
  overtimeClientMethod: '' | 'multiplier' | 'rate';
  overtimeClient: string;
  overtimeWorkerMethod: '' | 'multiplier' | 'rate';
  overtimeWorker: string;
  expenses: '' | 'none' | 'worker' | 'client' | 'both';
  /** D4: who pays an external technician's expenses ('' = not a supplier's technician). */
  supplierExpenses?: '' | 'project' | 'ja' | 'supplier';
  /** Typed: first day the new values apply ('' = today). */
  effectiveFrom: string;
  /** Saved: first day the shown values apply ('' = from the start of the assignment). */
  appliesFrom: string;
  /** Saved: the values in force before `appliesFrom`. */
  previous: ExtrasValues | null;
};

export function emptyExtras(): ExtrasValues {
  return {
    version: 0,
    items: [],
    perDiemClient: '',
    perDiemWorker: '',
    allowanceBasis: '',
    allowanceClient: '',
    allowanceWorker: '',
    overtimeClientMethod: '',
    overtimeClient: '',
    overtimeWorkerMethod: '',
    overtimeWorker: '',
    expenses: '',
    supplierExpenses: '',
    effectiveFrom: '',
    appliesFrom: '',
    previous: null,
  };
}

/** Anything typed or chosen (a blank block is "no extras"). */
export function extrasChosen(values: ExtrasValues): boolean {
  return Boolean(
    (values.items ?? []).some((item) => item.client.trim() || item.worker.trim()) ||
    values.perDiemClient.trim() ||
    values.perDiemWorker.trim() ||
    values.allowanceClient.trim() ||
    values.allowanceWorker.trim() ||
    values.overtimeClient.trim() ||
    values.overtimeWorker.trim() ||
    values.expenses ||
    values.supplierExpenses === 'ja' ||
    values.supplierExpenses === 'supplier',
  );
}

/** Short summary for a team row: "Per diem 50.00/day · Overtime ×1.5". */
export function extrasSummary(locale: string, values: ExtrasValues | undefined): string {
  if (!values) return '';
  const t = (key: AssignmentExtrasCopyKey, params: Record<string, string | number> = {}) =>
    extrasText(locale, key, params);
  const parts: string[] = [];
  if (values.items)
    for (const item of values.items) {
      if (!item.client.trim() && !item.worker.trim()) continue;
      const amount = item.client.trim() || item.worker.trim();
      const per =
        item.counted === 'quantity'
          ? item.kind === 'hotel'
            ? `/${t('unitNight')}`
            : ''
          : `/${t(item.counted === 'month' ? 'month' : 'day')}`;
      parts.push(`${extraItemDisplayName(locale, item.kind, item.name)} ${amount}${per}`);
    }
  else if (values.perDiemClient || values.perDiemWorker)
    parts.push(t('summaryPerDiem', { client: values.perDiemClient || values.perDiemWorker }));
  if (values.overtimeClient || values.overtimeWorker) {
    const value = values.overtimeClient || values.overtimeWorker;
    const method = values.overtimeClient
      ? values.overtimeClientMethod
      : values.overtimeWorkerMethod;
    parts.push(
      t('summaryOvertime', { value: method === 'multiplier' ? `×${value}` : `${value}/h` }),
    );
  }
  if (!values.items && (values.allowanceClient || values.allowanceWorker))
    parts.push(
      t('summaryAllowance', {
        client: values.allowanceClient || values.allowanceWorker,
        basis: t(values.allowanceBasis === 'month' ? 'month' : 'day'),
      }),
    );
  if (values.expenses)
    parts.push(
      t('summaryExpenses', {
        value: t(
          values.expenses === 'none'
            ? 'shortNone'
            : values.expenses === 'worker'
              ? 'shortWorker'
              : values.expenses === 'client'
                ? 'shortClient'
                : 'shortBoth',
        ),
      }),
    );
  if (values.supplierExpenses === 'ja' || values.supplierExpenses === 'supplier')
    parts.push(
      supplierExpenseText(locale, 'summary', {
        value: supplierCarrierLabel(locale, values.supplierExpenses),
      }),
    );
  return parts.join(' · ');
}

/** Form fields posted to ?/setAssignmentExtras. */
export function extrasFields(values: ExtrasValues): Record<string, string> {
  const method = values.overtimeClientMethod || values.overtimeWorkerMethod;
  return {
    version: String(values.version),
    perDiemClient: values.perDiemClient,
    perDiemWorker: values.perDiemWorker,
    allowanceBasis:
      values.allowanceClient || values.allowanceWorker ? values.allowanceBasis || 'day' : '',
    allowanceClient: values.allowanceClient,
    allowanceWorker: values.allowanceWorker,
    overtimeClientMethod: values.overtimeClient ? method : '',
    overtimeClient: values.overtimeClient,
    overtimeWorkerMethod: values.overtimeWorker ? method : '',
    overtimeWorker: values.overtimeWorker,
    expenses: values.expenses,
    supplierExpenses: values.supplierExpenses ?? '',
    effectiveFrom: values.effectiveFrom,
    // R1: the named items are what is saved (the slots above are ignored when present).
    ...(values.items ? { items: JSON.stringify(values.items) } : {}),
  };
}

/**
 * One worker extras row of My Pay / statements: "Per diem · 3 days", "Hotel allowance · 2
 * days". Only the worker half reaches these rows (a client-only item has no row).
 */
/**
 * One of the worker's own extras as he reads it on My Pay and on his statement (plan 02
 * §12.1, answer 6 of 2026-12-04): "Per diem · 3 days x 40.00 USD = 120.00 USD", in his pay
 * currency, built by the same `workerExtraLine` as the owner's "The worker sees:" preview.
 * A row without its worker unit (an old payload) keeps the count only.
 */
export function ownExtraLine(
  locale: string,
  row: Readonly<{
    kind: string;
    itemKind?: string | null;
    itemName?: string | null;
    basis: string;
    units: number;
    unitMinor?: string | null;
    amountMinor?: string | null;
    payCurrency?: string | null;
  }>,
): string {
  if (!row.unitMinor || !row.amountMinor || !row.payCurrency) return payExtraText(locale, row);
  return workerExtraLine(locale, {
    kind: row.itemKind || (row.kind === 'per_diem' ? 'per_diem' : 'safety'),
    name: row.itemName ?? null,
    counted: row.basis === 'month' ? 'month' : 'day',
    units: row.units,
    unit: minorWithCurrency(BigInt(row.unitMinor), row.payCurrency, locale),
    total: minorWithCurrency(BigInt(row.amountMinor), row.payCurrency, locale),
  });
}

export function payExtraText(
  locale: string,
  row: Readonly<{ kind: string; itemKind?: string | null; itemName?: string | null; basis: string; units: number }>,
): string {
  // A hotel counted by quantity is counted in nights ("Hotel · 5 nights"), never a client price.
  const unit = extrasText(
    locale,
    row.basis === 'quantity' && row.itemKind === 'hotel'
      ? row.units === 1
        ? 'unitNight'
        : 'nights'
      : row.basis === 'month'
        ? row.units === 1
          ? 'month'
          : 'months'
        : row.units === 1
          ? 'day'
          : 'days',
  );
  if (row.itemKind && row.itemKind !== 'per_diem' && row.itemKind !== 'safety')
    return `${extraItemDisplayName(locale, row.itemKind, row.itemName)} · ${row.units} ${unit}`;
  return extrasText(locale, row.kind === 'per_diem' ? 'payPerDiem' : 'payAllowance', {
    count: row.units,
    unit,
  });
}
