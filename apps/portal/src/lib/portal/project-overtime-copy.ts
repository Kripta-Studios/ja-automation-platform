import type { PortalLocale } from '$lib/portal-i18n';

/**
 * Project "Overtime" card and "Split into overtime" (owner request 2026-12-03, KHS / Middle
 * East): plain words, en/es/pt.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  title: ['Overtime and double time', 'Horas extra y horas dobles', 'Horas extras e horas em dobro'],
  intro: [
    'Says when hours become overtime and what each side pays. Client and worker can differ.',
    'Indica cuándo las horas pasan a ser extra y qué paga cada lado. Cliente y trabajador pueden ser distintos.',
    'Define quando as horas viram extras e o que cada lado paga. Cliente e trabalhador podem ser diferentes.',
  ],
  statusOn: ['Overtime rules: on', 'Reglas de horas extra: activas', 'Regras de horas extras: ativas'],
  noRule: ['No overtime rule. All hours are regular.', 'Sin regla de horas extra. Todas las horas son normales.', 'Sem regra de horas extras. Todas as horas são normais.'],
  columnClient: ['Client pays', 'El cliente paga', 'O cliente paga'],
  columnWorker: ['Worker gets', 'El trabajador recibe', 'O trabalhador recebe'],
  rowOvertime: ['Overtime', 'Horas extra', 'Horas extras'],
  rowDouble: ['Double time', 'Horas dobles', 'Horas em dobro'],
  optSame: ['Same as regular hours', 'Igual que las horas normales', 'Igual às horas normais'],
  optMultiplier: ['Regular rate x', 'Tarifa normal x', 'Tarifa normal x'],
  workerMultiplierValue: ['Regular rate x {value}', 'Tarifa normal x {value}', 'Tarifa normal x {value}'],
  workerHelp: [
    'Same as regular hours unless you choose a multiplier here. A person’s own overtime pay in Team › Extras wins over this.',
    'Igual que las horas normales salvo que elijas aquí un multiplicador. El pago de horas extra de una persona en Equipo › Extras prevalece sobre esto.',
    'Igual às horas normais, a menos que você escolha um multiplicador aqui. O pagamento de horas extras de uma pessoa em Equipe › Extras prevalece sobre isto.',
  ],
  workerPlain: ['The worker sees plain hours, with no overtime split.', 'El trabajador ve horas sin separar las extra.', 'O trabalhador vê horas simples, sem separar as extras.'],
  workerSplit: ['The worker sees his own overtime hours, not the amounts.', 'El trabajador ve sus horas extra, no los importes.', 'O trabalhador vê as horas extras dele, não os valores.'],
  copyRules: ['Copy rules from another project of this client', 'Copiar reglas de otro proyecto de este cliente', 'Copiar regras de outro projeto deste cliente'],
  copyFrom: ['Project to copy from', 'Proyecto del que copiar', 'Projeto de onde copiar'],
  copyHelp: [
    'Copies the limits, the week start, double time and both prices as a new version from the date below. Later changes there do not follow.',
    'Copia los límites, el inicio de semana, las horas dobles y los dos precios como una versión nueva desde la fecha de abajo. Los cambios posteriores allí no se copian.',
    'Copia os limites, o início da semana, as horas em dobro e os dois preços como uma nova versão a partir da data abaixo. Mudanças futuras lá não são copiadas.',
  ],
  copySubmit: ['Copy rules', 'Copiar reglas', 'Copiar regras'],
  copyRulesDone: ['Rules copied from {project}. They apply from {date}.', 'Reglas copiadas de {project}. Se aplican desde el {date}.', 'Regras copiadas de {project}. Valem a partir de {date}.'],
  loading: ['Loading…', 'Cargando…', 'Carregando…'],
  loadFailed: ['The overtime rules could not be loaded.', 'No se pudieron cargar las reglas de horas extra.', 'Não foi possível carregar as regras de horas extras.'],
  none: [
    'No overtime rules yet: every hour is billed at the regular rate, and only time logged as overtime uses the overtime rate.',
    'Aún no hay reglas de horas extra: cada hora se factura a la tarifa normal y solo las horas registradas como extra usan la tarifa de horas extra.',
    'Ainda não há regras de horas extras: cada hora é faturada pela tarifa normal e só as horas registradas como extra usam a tarifa de hora extra.',
  ],
  current: ['In force', 'Vigente', 'Em vigor'],
  since: ['from {date}', 'desde el {date}', 'desde {date}'],
  dailyLimit: ['Daily limit', 'Límite diario', 'Limite diário'],
  weeklyLimit: ['Weekly limit', 'Límite semanal', 'Limite semanal'],
  weekStarts: ['Week starts on', 'La semana empieza el', 'A semana começa'],
  doubleTimeDays: ['Double-time days', 'Días de horas dobles', 'Dias de horas em dobro'],
  doubleTimeMultiplier: ['Double-time multiplier', 'Multiplicador de horas dobles', 'Multiplicador de horas em dobro'],
  clientPrice: ['Client overtime price', 'Precio de horas extra al cliente', 'Preço de hora extra para o cliente'],
  workerPay: ['Worker pay', 'Pago al trabajador', 'Pagamento ao trabalhador'],
  effectiveFrom: ['Effective from', 'Vigente desde', 'Vigente desde'],
  noLimit: ['No limit', 'Sin límite', 'Sem limite'],
  noDays: ['None', 'Ninguno', 'Nenhum'],
  hoursValue: ['{hours} h', '{hours} h', '{hours} h'],
  perWeekValue: ['{hours} h per worker and week', '{hours} h por trabajador y semana', '{hours} h por trabalhador e semana'],
  perDayValue: ['{hours} h per worker and day', '{hours} h por trabajador y día', '{hours} h por trabalhador e dia'],
  timesValue: ['× {value}', '× {value}', '× {value}'],
  priceRateCard: ['Rate card (each person’s overtime rate)', 'Tarifario (la tarifa de horas extra de cada persona)', 'Tabela de tarifas (a tarifa de hora extra de cada pessoa)'],
  priceMultiplier: ['Regular rate × multiplier', 'Tarifa normal × multiplicador', 'Tarifa normal × multiplicador'],
  priceFixed: ['One fixed hourly rate', 'Una tarifa fija por hora', 'Uma tarifa fixa por hora'],
  priceMultiplierValue: ['Regular rate × {value}', 'Tarifa normal × {value}', 'Tarifa normal × {value}'],
  priceFixedValue: ['{amount} per hour', '{amount} por hora', '{amount} por hora'],
  howTitle: ['How the rules combine', 'Cómo se combinan las reglas', 'Como as regras se combinam'],
  how1: [
    'Every hour on a double-time day is billed as double time, and it does not count toward the weekly limit.',
    'Cada hora de un día de horas dobles se factura como horas dobles y no cuenta para el límite semanal.',
    'Cada hora de um dia de horas em dobro é faturada como horas em dobro e não conta para o limite semanal.',
  ],
  how2: [
    'On other days the daily limit applies first; then the work hours of the week above the weekly limit are overtime. Hours already overtime are not counted twice.',
    'Los demás días se aplica primero el límite diario; después, las horas de trabajo de la semana por encima del límite semanal son horas extra. Las horas que ya son extra no se cuentan dos veces.',
    'Nos outros dias aplica-se primeiro o limite diário; depois, as horas de trabalho da semana acima do limite semanal são horas extras. Horas que já são extras não contam duas vezes.',
  ],
  how3: [
    'Limits count each worker separately. Travel and standby keep their own treatment. A person’s overtime price in Team › Extras wins over this card.',
    'Los límites cuentan a cada trabajador por separado. Viajes y esperas mantienen su propio tratamiento. El precio de horas extra de una persona en Equipo › Extras prevalece sobre esta tarjeta.',
    'Os limites contam cada trabalhador separadamente. Viagens e esperas mantêm seu próprio tratamento. O preço de hora extra de uma pessoa em Equipe › Extras prevalece sobre este cartão.',
  ],
  how4: [
    'New rules apply to new invoice drafts from their effective date. Issued invoices never change.',
    'Las reglas nuevas se aplican a los borradores de factura nuevos desde su fecha de vigencia. Las facturas emitidas no cambian.',
    'As regras novas valem para os novos rascunhos de fatura a partir da data de vigência. Faturas emitidas não mudam.',
  ],
  edit: ['Change overtime rules', 'Cambiar reglas de horas extra', 'Alterar regras de horas extras'],
  dailyLimitField: ['Daily limit (hours, empty = none)', 'Límite diario (horas, vacío = sin límite)', 'Limite diário (horas, vazio = sem limite)'],
  weeklyLimitField: ['Weekly limit (hours, empty = none)', 'Límite semanal (horas, vacío = sin límite)', 'Limite semanal (horas, vazio = sem limite)'],
  weekStartHelp: [
    'With Friday as double time, a Saturday start gives Saturday–Friday weeks.',
    'Con el viernes como horas dobles, empezar el sábado da semanas de sábado a viernes.',
    'Com a sexta-feira em dobro, começar no sábado dá semanas de sábado a sexta.',
  ],
  doubleTimeDaysField: ['Double-time days (every hour billed as double time)', 'Días de horas dobles (cada hora se factura como horas dobles)', 'Dias de horas em dobro (cada hora faturada em dobro)'],
  multiplierField: ['Multiplier (e.g. 1.5 or 2)', 'Multiplicador (p. ej. 1,5 o 2)', 'Multiplicador (ex.: 1,5 ou 2)'],
  fixedRateField: ['Fixed rate per hour ({currency})', 'Tarifa fija por hora ({currency})', 'Tarifa fixa por hora ({currency})'],
  effectiveHelp: [
    'Must be after {date}, the start of the version in force.',
    'Debe ser posterior al {date}, inicio de la versión vigente.',
    'Deve ser depois de {date}, início da versão em vigor.',
  ],
  save: ['Save overtime rules', 'Guardar reglas de horas extra', 'Salvar regras de horas extras'],
  saving: ['Saving…', 'Guardando…', 'Salvando…'],
  saved: ['Saved. New invoice drafts use these rules.', 'Guardado. Los borradores de factura nuevos usan estas reglas.', 'Salvo. Os novos rascunhos de fatura usam estas regras.'],
  saveFailed: ['Not saved: {reason}', 'No se guardó: {reason}', 'Não salvo: {reason}'],
  cancel: ['Cancel', 'Cancelar', 'Cancelar'],
  history: ['Earlier versions', 'Versiones anteriores', 'Versões anteriores'],
  readOnly: ['Read only', 'Solo lectura', 'Somente leitura'],
  // Split into overtime (time entry page).
  splitTitle: ['Split into overtime', 'Pasar parte a horas extra', 'Passar parte para horas extras'],
  splitIntro: [
    'Move part of these hours to overtime in one step. The change is recorded with your reason.',
    'Pasa parte de estas horas a horas extra en un solo paso. El cambio queda registrado con tu motivo.',
    'Passe parte destas horas para horas extras em um só passo. A alteração fica registrada com o seu motivo.',
  ],
  splitApprovedOwner: [
    'The entry is replaced by a correction with the regular hours plus a new overtime entry, both approved.',
    'El registro se sustituye por una corrección con las horas normales más un registro nuevo de horas extra, ambos aprobados.',
    'O registro é substituído por uma correção com as horas normais mais um novo registro de horas extras, ambos aprovados.',
  ],
  splitApprovedFinance: [
    'The entry is replaced by a correction with the regular hours plus a new overtime entry. Both wait for the Owner’s or project manager’s approval.',
    'El registro se sustituye por una corrección con las horas normales más un registro nuevo de horas extra. Ambos esperan la aprobación del Owner o del jefe de proyecto.',
    'O registro é substituído por uma correção com as horas normais mais um novo registro de horas extras. Ambos aguardam a aprovação do Owner ou do gerente de projeto.',
  ],
  splitDraft: [
    'The draft keeps the regular hours and a second draft gets the overtime.',
    'El borrador conserva las horas normales y un segundo borrador recibe las horas extra.',
    'O rascunho mantém as horas normais e um segundo rascunho recebe as horas extras.',
  ],
  splitHours: ['Overtime hours (e.g. 2.5)', 'Horas extra (p. ej. 2,5)', 'Horas extras (ex.: 2,5)'],
  splitPreview: ['{total} → {regular} work + {overtime} overtime', '{total} → {regular} trabajo + {overtime} horas extra', '{total} → {regular} trabalho + {overtime} horas extras'],
  splitReason: ['Reason (kept in the history)', 'Motivo (queda en el historial)', 'Motivo (fica no histórico)'],
  splitReasonDefault: ['Hours above the overtime limit', 'Horas por encima del límite de horas extra', 'Horas acima do limite de horas extras'],
  splitSubmit: ['Split into overtime', 'Pasar a horas extra', 'Passar para horas extras'],
  splitDone: ['Done: {regular} work + {overtime} overtime.', 'Hecho: {regular} trabajo + {overtime} horas extra.', 'Feito: {regular} trabalho + {overtime} horas extras.'],
  splitInvalid: [
    'Enter overtime hours more than 0 and less than the hours of the entry.',
    'Indica unas horas extra mayores que 0 y menores que las horas del registro.',
    'Informe horas extras maiores que 0 e menores que as horas do registro.',
  ],
  splitOpen: ['Open the new entries', 'Abrir los registros nuevos', 'Abrir os novos registros'],
} as const satisfies Record<string, Triple>;

const WEEKDAYS: readonly Triple[] = [
  ['Sunday', 'Domingo', 'Domingo'],
  ['Monday', 'Lunes', 'Segunda-feira'],
  ['Tuesday', 'Martes', 'Terça-feira'],
  ['Wednesday', 'Miércoles', 'Quarta-feira'],
  ['Thursday', 'Jueves', 'Quinta-feira'],
  ['Friday', 'Viernes', 'Sexta-feira'],
  ['Saturday', 'Sábado', 'Sábado'],
];

const index = (locale: PortalLocale) => (locale === 'es' ? 1 : locale === 'pt' ? 2 : 0);

/** Weekday name, 0 = Sunday .. 6 = Saturday. */
export function overtimeWeekday(locale: PortalLocale, day: number): string {
  return WEEKDAYS[day]?.[index(locale)] ?? String(day);
}

export type ProjectOvertimeCopyKey = keyof typeof copy;

export function projectOvertimeText(
  locale: PortalLocale,
  key: ProjectOvertimeCopyKey,
  params: Record<string, string | number> = {},
): string {
  return Object.entries(params).reduce<string>(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    copy[key][index(locale)],
  );
}
