import type { PortalLocale } from '$lib/portal-i18n';

type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  explainTotal: ['How is this total calculated?', '¿Cómo se calcula el total?', 'Como o total é calculado?'],
  totalCalculation: [
    '{subtotal} in invoice lines + {tax} in tax = {total}.',
    '{subtotal} en líneas de factura + {tax} de impuestos = {total}.',
    '{subtotal} em itens da fatura + {tax} de impostos = {total}.',
  ],
  pairedCalculation: [
    '{main} in the main invoice or invoices + {expenses} in the separate expense invoice = {total}, including tax.',
    '{main} en las facturas principales + {expenses} en la factura separada de gastos = {total}, impuestos incluidos.',
    '{main} nas faturas principais + {expenses} na fatura separada de despesas = {total}, com impostos.',
  ],
  blockedScope: [
    'The preview found an unresolved billing requirement. Review the items that need attention and recalculate after resolving them.',
    'La vista previa encontró un requisito de facturación pendiente. Revisa los puntos que requieren atención y vuelve a calcular después de resolverlos.',
    'A prévia encontrou um requisito de faturamento pendente. Revise os itens que precisam de atenção e recalcule após resolvê-los.',
  ],
  splitCalculation: [
    'Totals including tax for each purchase order: {parts} = {total}.',
    'Totales con impuestos de cada orden de compra: {parts} = {total}.',
    'Totais com impostos de cada pedido de compra: {parts} = {total}.',
  ],
  explainStreamCounts: ['What do the tab counts include?', '¿Qué cuentan las pestañas?', 'O que os números nas abas incluem?'],
  streamCountScope: [
    'From {from} to {to}, Hours counts submitted or approved time entries still available for billing. Expenses counts submitted or approved expenses marked for client billing or awaiting classification. Select a tab to review that invoice.',
    'Del {from} al {to}, Horas cuenta los registros enviados o aprobados disponibles para facturar. Gastos cuenta los gastos enviados o aprobados facturables al cliente o pendientes de clasificar. Selecciona una pestaña para revisar esa factura.',
    'De {from} a {to}, Horas conta os registros enviados ou aprovados disponíveis para faturamento. Despesas conta as despesas enviadas ou aprovadas que serão cobradas do cliente ou aguardam classificação. Selecione uma aba para revisar essa fatura.',
  ],
  explainLate: ['Why are these hours shown?', '¿Por qué aparecen estas horas?', 'Por que estas horas aparecem?'],
  lateScope: [
    'These entries fall before the selected start date, within a previously invoiced period, and are still open. Review these dates changes the preview to the range shown. Entries awaiting approval need approval before billing.',
    'Estos registros siguen abiertos y son anteriores a la fecha inicial, dentro de un período ya facturado. Revisar estas fechas cambia la vista previa al intervalo indicado. Para facturar registros pendientes, primero hay que aprobarlos.',
    'Esses registros estão em aberto e são anteriores à data inicial, dentro de um período já faturado. Revisar estas datas muda a prévia para o intervalo indicado. Registros pendentes precisam de aprovação antes do faturamento.',
  ],
  explainStatus: ['What does this status mean?', '¿Qué significa este estado?', 'O que significa este status?'],
  existingScope: [
    'An invoice already exists for this billing stream and period. Open it to see its current status and the records it contains.',
    'Ya existe una factura para este tipo de facturación y período. Ábrela para ver su estado y los registros que contiene.',
    'Já existe uma fatura para este tipo de faturamento e período. Abra a fatura para ver seu status e os registros incluídos.',
  ],
  openDraftScope: [
    'Shows up to five draft or approved invoices for this project, ordered by period start. Open an invoice to review its reserved records before issuing.',
    'Muestra hasta cinco facturas del proyecto en borrador o aprobadas, ordenadas por fecha inicial. Abre una factura para revisar sus registros reservados antes de emitirla.',
    'Mostra até cinco faturas do projeto em rascunho ou aprovadas, ordenadas pela data inicial. Abra uma fatura para revisar os registros reservados antes da emissão.',
  ],
  emptyScope: [
    'The current stream, dates and selections produced no invoice lines. Review the project records to choose individual hours or expenses, or change the dates.',
    'El tipo de facturación, las fechas y la selección actuales no generan líneas de factura. Revisa los registros del proyecto para elegir horas o gastos, o cambia las fechas.',
    'O tipo de faturamento, as datas e a seleção atuais não geraram itens na fatura. Revise os registros do projeto para escolher horas ou despesas, ou altere as datas.',
  ],
  newInvoice: ['New invoice', 'Nueva factura', 'Nova fatura'],
  intro: [
    'Pick a project and dates. You see the exact amount before anything is created.',
    'Elige un proyecto y las fechas. Verás el importe exacto antes de crear nada.',
    'Escolha um projeto e as datas. Você vê o valor exato antes de criar qualquer coisa.',
  ],
  stepProject: ['1. Project', '1. Proyecto', '1. Projeto'],
  stepPeriod: ['2. Dates', '2. Fechas', '2. Datas'],
  stepAmount: ['3. Amount', '3. Importe', '3. Valor'],
  searchProject: ['Project or client', 'Proyecto o cliente', 'Projeto ou cliente'],
  searchPlaceholder: [
    'Type a project number, name or client',
    'Escribe número, nombre o cliente',
    'Digite número, nome ou cliente',
  ],
  noProjects: ['No project matches.', 'Ningún proyecto coincide.', 'Nenhum projeto corresponde.'],
  change: ['Change', 'Cambiar', 'Alterar'],
  noBillingSetup: ['No billing set up', 'Sin facturación configurada', 'Sem faturamento configurado'],
  lastPeriod: ['Last billing period', 'Último periodo', 'Último período'],
  currentPeriod: ['Current period', 'Periodo actual', 'Período atual'],
  thisMonth: ['This month', 'Este mes', 'Este mês'],
  sinceLast: ['Since last invoice', 'Desde la última factura', 'Desde a última fatura'],
  allOpenWork: ['All open work', 'Todo el trabajo pendiente', 'Todo o trabalho em aberto'],
  unbilled: ['approved, not invoiced', 'aprobadas sin facturar', 'aprovadas não faturadas'],
  lastMonth: ['Last month', 'Mes pasado', 'Mês passado'],
  thisWeek: ['This week', 'Esta semana', 'Esta semana'],
  lastWeek: ['Last week', 'Semana pasada', 'Semana passada'],
  custom: ['Custom dates', 'Otras fechas', 'Outras datas'],
  from: ['From', 'Desde', 'De'],
  to: ['To (included)', 'Hasta (incluido)', 'Até (incluído)'],
  datesUsed: ['Dates used', 'Fechas usadas', 'Datas usadas'],
  cadence_weekly: ['Billed weekly', 'Se factura semanalmente', 'Faturado semanalmente'],
  cadence_every_14_days: ['Billed every 14 days', 'Se factura cada 14 días', 'Faturado a cada 14 dias'],
  cadence_semi_monthly: ['Billed twice a month', 'Se factura dos veces al mes', 'Faturado duas vezes ao mês'],
  cadence_monthly: ['Billed monthly', 'Se factura mensualmente', 'Faturado mensalmente'],
  cadence_manual: ['Billed on demand', 'Se factura a demanda', 'Faturado sob demanda'],
  cadence_custom: ['Billed on demand', 'Se factura a demanda', 'Faturado sob demanda'],
  cadence_milestone: ['Billed by milestone', 'Se factura por hito', 'Faturado por marco'],
  calculating: ['Calculating the amount…', 'Calculando el importe…', 'Calculando o valor…'],
  previewFailed: [
    'The amount could not be calculated. Try again.',
    'No se pudo calcular el importe. Inténtalo de nuevo.',
    'Não foi possível calcular o valor. Tente novamente.',
  ],
  retry: ['Try again', 'Reintentar', 'Tentar novamente'],
  hours: ['Hours', 'Horas', 'Horas'],
  expenses: ['Expenses to re-bill', 'Gastos a refacturar', 'Despesas a refaturar'],
  fees: ['Fees and adjustments', 'Tarifas y ajustes', 'Taxas e ajustes'],
  extrasNotBilledYet: [
    'Extras not billed yet (added after those days were invoiced)',
    'Extras sin facturar (añadidos después de facturar esos días)',
    'Extras ainda não faturados (adicionados depois de faturar esses dias)',
  ],
  subtotal: ['Subtotal', 'Subtotal', 'Subtotal'],
  tax: ['Tax', 'Impuestos', 'Impostos'],
  noTax: ['No tax profile', 'Sin perfil de impuestos', 'Sem perfil de impostos'],
  total: ['Total', 'Total', 'Total'],
  due: ['Due', 'Vence', 'Vencimento'],
  days: ['days', 'días', 'dias'],
  po: ['PO', 'Pedido (PO)', 'Pedido (PO)'],
  numberOnIssue: ['Number on issue', 'Número al emitir', 'Número ao emitir'],
  // Two unissued drafts share the next number until one is issued (owner/finance review
  // 2026-11-29): the number is the one it gets if it is issued next.
  willBeNumber: [
    'If issued next: {number}',
    'Si es la próxima en emitirse: {number}',
    'Se for a próxima a ser emitida: {number}',
  ],
  amountHeading: ['Amount of this invoice', 'Importe de esta factura', 'Valor desta fatura'],
  selectionNote: [
    'Only approved records are included. The items listed below are left out and stay available for a later invoice.',
    'Solo se incluyen registros aprobados. Lo indicado abajo queda fuera y se podrá facturar más adelante.',
    'Só registros aprovados entram. Os itens abaixo ficam de fora e podem ser faturados depois.',
  ],
  nothing: [
    'Nothing to bill for these dates.',
    'No hay nada que facturar en estas fechas.',
    'Não há nada a faturar nestas datas.',
  ],
  suggested: [
    'There is approved, unbilled work',
    'Hay trabajo aprobado sin facturar',
    'Há trabalho aprovado não faturado',
  ],
  useDates: ['Use these dates', 'Usar estas fechas', 'Usar estas datas'],
  autoDates: [
    'Dates set to cover the approved work that is not invoiced yet.',
    'Fechas ajustadas para cubrir el trabajo aprobado que aún no está facturado.',
    'Datas ajustadas para cobrir o trabalho aprovado que ainda não foi faturado.',
  ],
  existing: [
    'These dates are already on an invoice.',
    'Estas fechas ya están en una factura.',
    'Estas datas já estão em uma fatura.',
  ],
  openInvoice: ['Open invoice', 'Abrir factura', 'Abrir fatura'],
  blocked: [
    'This invoice can’t be created yet:',
    'Todavía no se puede crear esta factura:',
    'Esta fatura ainda não pode ser criada:',
  ],
  leftOut: ['Left out of this invoice', 'Fuera de esta factura', 'Fora desta fatura'],
  beforeIssue: ['Fix before issuing', 'Corregir antes de emitir', 'Corrigir antes de emitir'],
  notes: ['Good to know', 'Para tener en cuenta', 'Bom saber'],
  create: ['Create invoice', 'Crear factura', 'Criar fatura'],
  creating: ['Creating…', 'Creando…', 'Criando…'],
  createHelp: [
    'Creates a draft with exactly this amount and opens it. Nothing is sent to the client.',
    'Crea un borrador con este importe exacto y lo abre. No se envía nada al cliente.',
    'Cria um rascunho com exatamente este valor e o abre. Nada é enviado ao cliente.',
  ],
  amountChanged: [
    'The amount changed while you were looking (records were updated). Check the new total and press Issue invoice again.',
    'El importe cambió mientras mirabas (se actualizaron registros). Revisa el nuevo total y pulsa Emitir factura otra vez.',
    'O valor mudou enquanto você olhava (registros foram atualizados). Confira o novo total e clique em Emitir fatura novamente.',
  ],
  createFailed: [
    'The invoice could not be created. Nothing was saved.',
    'No se pudo crear la factura. No se guardó nada.',
    'Não foi possível criar a fatura. Nada foi salvo.',
  ],
  openDrafts: [
    'Unissued drafts of this project',
    'Borradores sin emitir de este proyecto',
    'Rascunhos não emitidos deste projeto',
  ],
  advanced: ['Advanced options', 'Opciones avanzadas', 'Opções avançadas'],
  advancedHelp: [
    'The defaults are right for a normal invoice. Use these only for special cases.',
    'Los valores por defecto sirven para una factura normal. Usa esto solo en casos especiales.',
    'Os padrões servem para uma fatura normal. Use isto só em casos especiais.',
  ],
  stream: ['What to invoice', 'Qué facturar', 'O que faturar'],
  streamAuto: ['Automatic (recommended)', 'Automático (recomendado)', 'Automático (recomendado)'],
  stream_labor: ['Hours', 'Horas', 'Horas'],
  stream_expense: ['Expenses', 'Gastos', 'Despesas'],
  stream_milestone: ['Milestones', 'Hitos', 'Marcos'],
  pickRecords: [
    'Pick individual hours and expenses',
    'Elegir horas y gastos uno a uno',
    'Escolher horas e despesas individualmente',
  ],
  streamSettings: ['Project billing settings', 'Ajustes de facturación del proyecto', 'Configurações de faturamento do projeto'],
  draft: ['Draft', 'Borrador', 'Rascunho'],
  approved: ['Approved', 'Aprobada', 'Aprovada'],
  // Fix links
  fix_time: ['Open hours', 'Abrir horas', 'Abrir horas'],
  fix_approvals: ['Approve hours', 'Aprobar horas', 'Aprovar horas'],
  fix_finance_approvals: ['Finance review', 'Revisión financiera', 'Revisão financeira'],
  fix_expenses: ['Approve expenses', 'Aprobar gastos', 'Aprovar despesas'],
  fix_expense_classification: ['Review expenses', 'Revisar gastos', 'Revisar despesas'],
  fix_rates: ['Set rates', 'Definir tarifas', 'Definir tarifas'],
  fix_finance: ['Open Finance', 'Abrir Finanzas', 'Abrir Finanças'],
  fix_issuer_authority: ['Set issuing company', 'Definir empresa emisora', 'Definir empresa emissora'],
  fix_numbering: ['Set up numbering', 'Configurar numeración', 'Configurar numeração'],
  fix_bank_details: ['Add the bank details', 'Añadir los datos bancarios', 'Adicionar os dados bancários'],
  fix_issuer_settings: ['Add bank details', 'Añadir datos bancarios', 'Adicionar dados bancários'],
  fix_project_po: ['Add PO to project', 'Añadir PO al proyecto', 'Adicionar PO ao projeto'],
  fix_billing_setup: ['Set up billing', 'Configurar facturación', 'Configurar faturamento'],
  fix_invoice: ['Open draft', 'Abrir borrador', 'Abrir rascunho'],
  fix_signoff: ['Get client sign-off', 'Obtener firma del cliente', 'Obter assinatura do cliente'],
  // Invoice page
  readyToIssue: ['Ready to issue', 'Lista para emitir', 'Pronta para emitir'],
  issueHelp: [
    'Check the invoice below. Issuing assigns the number and locks this version; a later correction keeps the number and adds a new version.',
    'Revisa la factura abajo. Al emitirla se asigna el número y esta versión queda bloqueada; una corrección posterior mantiene el número y añade una nueva versión.',
    'Confira a fatura abaixo. Ao emitir, o número é atribuído e esta versão fica bloqueada; uma correção posterior mantém o número e adiciona uma nova versão.',
  ],
  issueButton: ['Issue invoice', 'Emitir factura', 'Emitir fatura'],
  // D15 (round 2): a credit note is never called an invoice in the page chrome.
  issueCreditNoteButton: ['Issue credit note', 'Emitir nota de crédito', 'Emitir nota de crédito'],
  creditNoteIssuedTitle: ['Credit note issued', 'Nota de crédito emitida', 'Nota de crédito emitida'],
  draftCreditNote: ['Draft credit note', 'Borrador de nota de crédito', 'Rascunho de nota de crédito'],
  creditNoteOf: ['Credits invoice {number}', 'Abona la factura {number}', 'Credita a fatura {number}'],
  creditNoteConfirmTitle: ['Issue this credit note?', '¿Emitir esta nota de crédito?', 'Emitir esta nota de crédito?'],
  printDocument: ['Print', 'Imprimir', 'Imprimir'],
  confirmTitle: ['Issue this invoice?', '¿Emitir esta factura?', 'Emitir esta fatura?'],
  confirmBody: [
    'After issuing, the invoice gets its final number. The owner can still correct it: the invoice keeps the same number and gets a new version, and earlier versions stay in the history.',
    'Tras emitirla, la factura recibe su número definitivo. El propietario aún puede corregirla: conserva el mismo número y recibe una nueva versión; las versiones anteriores quedan en el historial.',
    'Após emitir, a fatura recebe o número definitivo. O proprietário ainda pode corrigi-la: ela mantém o mesmo número e ganha uma nova versão; as versões anteriores ficam no histórico.',
  ],
  confirmIssue: ['Yes, issue invoice', 'Sí, emitir factura', 'Sim, emitir fatura'],
  issuing: ['Issuing…', 'Emitiendo…', 'Emitindo…'],
  cancel: ['Cancel', 'Cancelar', 'Cancelar'],
  client: ['Client', 'Cliente', 'Cliente'],
  period: ['Period', 'Periodo', 'Período'],
  cannotIssue: ['Can’t issue yet', 'Aún no se puede emitir', 'Ainda não é possível emitir'],
  refreshDraft: ['Refresh draft', 'Actualizar borrador', 'Atualizar rascunho'],
  refreshDraftAfter: [
    'After the refresh this will still be needed:',
    'Después de actualizarlo seguirá haciendo falta:',
    'Depois de atualizar, ainda será necessário:',
  ],
  draftRefreshed: [
    'Draft refreshed from the current hours, rates and settings.',
    'Borrador actualizado con las horas, tarifas y configuración actuales.',
    'Rascunho atualizado com as horas, tarifas e configurações atuais.',
  ],
  fix_overtime_rate: [
    'Set the overtime price (Settings › Overtime, or per person in Team › Extras)',
    'Fijar el precio de horas extra (Ajustes › Horas extra, o por persona en Equipo › Extras)',
    'Definir o preço de hora extra (Configurações › Horas extras, ou por pessoa em Equipe › Extras)',
  ],
  createdNotice: [
    'Invoice draft created. Check it below, then issue it.',
    'Borrador creado. Revísalo abajo y luego emítelo.',
    'Rascunho criado. Confira abaixo e depois emita.',
  ],
  issuedTitle: ['Invoice issued', 'Factura emitida', 'Fatura emitida'],
  sentTitle: ['Invoice sent', 'Factura enviada', 'Fatura enviada'],
  partlyPaidTitle: ['Partly paid', 'Pagada en parte', 'Paga em parte'],
  overdueTitle: ['Invoice overdue', 'Factura vencida', 'Fatura vencida'],
  paidTitle: ['Invoice paid', 'Factura pagada', 'Fatura paga'],
  historyTitle: ['Payment history', 'Historial de cobros', 'Histórico de recebimentos'],
  historyPayment: ['Payment received', 'Cobro recibido', 'Recebimento'],
  historyReversal: ['Payment reversed', 'Cobro revertido', 'Recebimento revertido'],
  creditNotesApplied: ['Credit notes', 'Notas de crédito', 'Notas de crédito'],
  sentOn: ['Sent to the client · {date}', 'Enviada al cliente · {date}', 'Enviada ao cliente · {date}'],
  notSentYet: ['Not marked as sent yet', 'Aún sin marcar como enviada', 'Ainda não marcada como enviada'],
  pdfOtherLanguages: ['PDF in another language', 'PDF en otro idioma', 'PDF em outro idioma'],
  voidTitle: ['Invoice voided', 'Factura anulada', 'Fatura cancelada'],
  voidHelp: [
    'This invoice stays on record as void. Its hours and expenses were released for a replacement invoice.',
    'Esta factura queda registrada como anulada. Sus horas y gastos quedaron libres para una factura de reemplazo.',
    'Esta fatura fica registrada como cancelada. Suas horas e despesas foram liberadas para uma fatura substituta.',
  ],
  createReplacement: [
    'Create replacement invoice',
    'Crear factura de reemplazo',
    'Criar fatura substituta',
  ],
  replacementPrefilled: [
    'Replacing a void invoice: same project and dates.',
    'Reemplazo de una factura anulada: mismo proyecto y fechas.',
    'Substituindo uma fatura cancelada: mesmo projeto e datas.',
  ],
  issuedHelp: [
    'Download the PDF and send it to the client, then mark it as sent.',
    'Descarga el PDF y envíalo al cliente; después márcala como enviada.',
    'Baixe o PDF e envie ao cliente; depois marque como enviada.',
  ],
  markSent: ['Mark as sent', 'Marcar como enviada', 'Marcar como enviada'],
  markSentWaiting: [
    'You can mark it as sent once the PDF is ready.',
    'Podrás marcarla como enviada cuando el PDF esté listo.',
    'Você poderá marcar como enviada quando o PDF estiver pronto.',
  ],
  payments: ['Payments and corrections', 'Pagos y correcciones', 'Pagamentos e correções'],
  moreActions: ['More actions', 'Más acciones', 'Mais ações'],
  discard: ['Discard this draft', 'Descartar este borrador', 'Descartar este rascunho'],
  discardHelp: [
    'The hours and expenses become available for another invoice. Nothing was sent to the client.',
    'Las horas y gastos quedan disponibles para otra factura. No se envió nada al cliente.',
    'As horas e despesas ficam disponíveis para outra fatura. Nada foi enviado ao cliente.',
  ],
  discardReason: ['Reason', 'Motivo', 'Motivo'],
  issueFailed: [
    'The invoice was not issued. Nothing changed.',
    'La factura no se emitió. No cambió nada.',
    'A fatura não foi emitida. Nada mudou.',
  ],
  landingIntro: [
    'Create an invoice from approved hours and expenses, issue it, then record the payment.',
    'Crea una factura con las horas y gastos aprobados, emítela y registra el cobro.',
    'Crie uma fatura com as horas e despesas aprovadas, emita e registre o pagamento.',
  ],
  landingIntroReadOnly: [
    'Every invoice with its amount, status and payments.',
    'Todas las facturas con su importe, estado y cobros.',
    'Todas as faturas com valor, situação e pagamentos.',
  ],
  tabInvoices: ['Invoices', 'Facturas', 'Faturas'],
  tabStreams: ['Per-project settings', 'Ajustes por proyecto', 'Ajustes por projeto'],
  tabSetup: ['Company and numbering', 'Empresa y numeración', 'Empresa e numeração'],
  // One-screen invoice: "Needs attention" checklist and inline fixes
  attentionTitle: ['Needs attention ({count})', 'Necesita atención ({count})', 'Precisa de atenção ({count})'],
  attentionNone: ['Everything is ready', 'Todo está listo', 'Tudo pronto'],
  attentionToFix: ['{count} to fix', '{count} por resolver', '{count} para resolver'],
  attentionOptional: ['{count} optional', 'opcionales: {count}', 'opcionais: {count}'],
  unsentTitle: [
    'Not sent by the worker yet · {hours} h · not on this invoice',
    'Aún sin enviar por el trabajador · {hours} h · no van en esta factura',
    'Ainda não enviadas pelo trabalhador · {hours} h · fora desta fatura',
  ],
  unsentTitleExpenses: [
    'Not sent by the worker yet · not on this invoice',
    'Aún sin enviar por el trabajador · no van en esta factura',
    'Ainda não enviadas pelo trabalhador · fora desta fatura',
  ],
  unsentHelp: [
    'Drafts and entries returned for changes stay with the worker. Once they send them, you can approve and include them here.',
    'Los borradores y lo devuelto para cambios siguen con el trabajador. Cuando los envíe, podrás aprobarlos e incluirlos aquí.',
    'Rascunhos e lançamentos devolvidos para ajuste continuam com o trabalhador. Quando ele enviar, você poderá aprovar e incluir aqui.',
  ],
  unsentOpen: ['See entries', 'Ver registros', 'Ver lançamentos'],
  reviewWaitingTitle: [
    'Waiting for owner/PM approval · {hours} h · not on this invoice',
    'Pendiente de aprobación del propietario o del jefe de proyecto · {hours} h · no van en esta factura',
    'Aguardando aprovação do proprietário ou do gerente do projeto · {hours} h · fora desta fatura',
  ],
  reviewWaitingTitleExpenses: [
    'Waiting for owner/PM approval · not on this invoice',
    'Pendiente de aprobación del propietario o del jefe de proyecto · no van en esta factura',
    'Aguardando aprovação do proprietário ou do gerente do projeto · fora desta fatura',
  ],
  reviewWaitingHelp: [
    'The owner or the project manager approves hours and expenses. Once they approve them, you can include them here.',
    'El propietario o el jefe de proyecto aprueban las horas y los gastos. Cuando los aprueben, podrás incluirlos aquí.',
    'O proprietário ou o gerente do projeto aprova horas e despesas. Depois da aprovação, você poderá incluí-las aqui.',
  ],
  approveGroupOne: ['1 entry not approved yet', '1 entrada sin aprobar', '1 lançamento não aprovado'],
  approveGroup: [
    '{count} entries not approved yet',
    '{count} entradas sin aprobar',
    '{count} lançamentos não aprovados',
  ],
  approveGroupMany: [
    'Approve & include all ({people} people, {hours} h)',
    'Aprobar e incluir todo ({people} personas, {hours} h)',
    'Aprovar e incluir tudo ({people} pessoas, {hours} h)',
  ],
  approveStates: [
    '{draft} drafts · {submitted} submitted · {returned} returned',
    '{draft} borradores · {submitted} enviadas · {returned} devueltas',
    '{draft} rascunhos · {submitted} enviados · {returned} devolvidos',
  ],
  stateDraft: ['draft', 'borrador', 'rascunho'],
  stateSubmitted: ['submitted', 'enviada', 'enviado'],
  stateReturned: ['returned', 'devuelta', 'devolvido'],
  stateDraftMany: ['drafts', 'borradores', 'rascunhos'],
  stateSubmittedMany: ['submitted', 'enviadas', 'enviados'],
  stateReturnedMany: ['returned', 'devueltas', 'devolvidos'],
  stateFinance: ['finance review', 'revisión financiera', 'revisão financeira'],
  attentionHelp: ['Fix the items above to see the amount.', 'Resuelve lo de arriba para ver el importe.', 'Resolva os itens acima para ver o valor.'],
  approveInclude: ['Approve & include', 'Aprobar e incluir', 'Aprovar e incluir'],
  approveConfirmTitle: [
    'Approve {count} entries of {name} ({hours} h)?',
    '¿Aprobar {count} entradas de {name} ({hours} h)?',
    'Aprovar {count} lançamentos de {name} ({hours} h)?',
  ],
  approveConfirmAll: [
    'Approve {count} entries of {people} people ({hours} h)?',
    '¿Aprobar {count} entradas de {people} personas ({hours} h)?',
    'Aprovar {count} lançamentos de {people} pessoas ({hours} h)?',
  ],
  approveConfirmBody: [
    'This records that you ({role}) approved them on the worker’s behalf. They will see it in their history.',
    'Quedará registrado que tú ({role}) las aprobaste en nombre del trabajador. Lo verá en su historial.',
    'Ficará registrado que você ({role}) aprovou em nome do trabalhador. Ele verá no histórico.',
  ],
  approveReturnedNote: [
    'Returned for changes: “{reason}”',
    'Devueltas para cambios: «{reason}»',
    'Devolvidos para ajustes: “{reason}”',
  ],
  approveFutureNote: [
    '{count} entries are dated in the future.',
    '{count} entradas tienen fecha futura.',
    '{count} lançamentos têm data futura.',
  ],
  approveConfirm: ['Confirm and approve', 'Confirmar y aprobar', 'Confirmar e aprovar'],
  approveSkipped: [
    '{count} records were left out ({reasons}).',
    'Se dejaron fuera {count} registros ({reasons}).',
    '{count} registros ficaram de fora ({reasons}).',
  ],
  approveSkippedOne: [
    '1 record was left out ({reasons}).',
    'Se dejó fuera 1 registro ({reasons}).',
    '1 registro ficou de fora ({reasons}).',
  ],
  skipNotSubmitted: ['not sent by the worker yet', 'aún sin enviar por el trabajador', 'ainda não enviado pelo trabalhador'],
  skipNotApprovable: ['cannot be approved in its state', 'no se puede aprobar en su estado', 'não pode ser aprovado no estado atual'],
  skipAlreadyApproved: ['already approved', 'ya aprobado', 'já aprovado'],
  skipOwnRecord: ['your own record: the owner approves it', 'registro propio: lo aprueba el propietario', 'registro próprio: o proprietário aprova'],
  skipSupplierOwnerOnly: [
    'supplier hours: the owner approves them',
    'horas de proveedor: las aprueba el propietario',
    'horas de fornecedor: o proprietário aprova',
  ],
  skipOwnerPm: [
    'waiting for owner/PM approval',
    'pendiente de aprobación del propietario o del jefe de proyecto',
    'aguardando aprovação do proprietário ou do gerente do projeto',
  ],
  skipReceipt: ['receipt missing', 'falta el recibo', 'falta o recibo'],
  skipMealReceipt: ['meal receipt missing', 'falta el recibo de la comida', 'falta o recibo da refeição'],
  skipClassification: [
    'expense not classified yet',
    'gasto aún sin clasificar',
    'despesa ainda não classificada',
  ],
  skipOpenCorrection: [
    'the worker is correcting it',
    'el trabajador lo está corrigiendo',
    'o trabalhador está corrigindo',
  ],
  roleOwner: ['owner', 'dueño', 'proprietário'],
  roleFinance: ['finance', 'finanzas', 'financeiro'],
  fixRecord: ['Change hours', 'Cambiar horas', 'Alterar horas'],
  fixRecordHelp: [
    'Approve first, then use “Change” on the person’s line below: bill other hours on this invoice only, or fix the worker’s record.',
    'Aprueba primero y luego usa «Cambiar» en la línea de la persona: factura otras horas solo en esta factura o corrige el registro del trabajador.',
    'Aprove primeiro e depois use “Alterar” na linha da pessoa: fature outras horas só nesta fatura ou corrija o registro do trabalhador.',
  ],
  fixRecordOpen: ['Fix the worker’s record', 'Corregir el registro', 'Corrigir o registro'],
  rateGroup: [
    '{count} people without a client rate',
    '{count} personas sin tarifa para el cliente',
    '{count} pessoas sem tarifa para o cliente',
  ],
  rateGroupOne: ['Client rate missing', 'Falta la tarifa para el cliente', 'Falta a tarifa para o cliente'],
  rateLabel: ['Client rate for {name}', 'Tarifa para el cliente de {name}', 'Tarifa para o cliente de {name}'],
  perHour: ['/h', '/h', '/h'],
  rateSaveDefault: [
    'Save as this project’s rate',
    'Guardar como tarifa de este proyecto',
    'Salvar como tarifa deste projeto',
  ],
  rateAppliesToAll: [
    'Applies to all {count} people without their own rate: {names}.',
    'Se aplica a las {count} personas sin tarifa propia: {names}.',
    'Aplica-se às {count} pessoas sem tarifa própria: {names}.',
  ],
  rateOnlyLater: [
    'Only on this invoice: the project’s rates stay as they are.',
    'Solo en esta factura: las tarifas del proyecto no cambian.',
    'Só nesta fatura: as tarifas do projeto não mudam.',
  ],
  lineChange: ['Change', 'Cambiar', 'Alterar'],
  lineChangeTitle: ['Change {name} · {detail}', 'Cambiar {name} · {detail}', 'Alterar {name} · {detail}'],
  lineRate: ['Rate', 'Tarifa', 'Tarifa'],
  lineHours: ['Hours to bill', 'Horas a facturar', 'Horas a faturar'],
  lineWorked: ['{hours} h worked', '{hours} h trabajadas', '{hours} h trabalhadas'],
  scopeInvoice: ['Change for this invoice only', 'Cambiar solo en esta factura', 'Alterar só nesta fatura'],
  scopeInvoiceHelp: [
    'The worker’s hours, pay and the project rates stay unchanged.',
    'Las horas y la paga del trabajador y las tarifas del proyecto no cambian.',
    'As horas e o pagamento do trabalhador e as tarifas do projeto não mudam.',
  ],
  scopeRecord: ['Fix the worker’s record', 'Corregir el registro del trabajador', 'Corrigir o registro do trabalhador'],
  scopeRecordHelp: [
    'Corrects the entries (also changes pay) and saves the rate as this person’s project rate. Recorded with your name and the reason.',
    'Corrige las entradas (cambia también su paga) y guarda la tarifa como tarifa de esta persona en el proyecto. Queda registrado con tu nombre y el motivo.',
    'Corrige os lançamentos (muda também o pagamento) e salva a tarifa como tarifa desta pessoa no projeto. Fica registrado com seu nome e o motivo.',
  ],
  entriesLoading: ['Loading entries…', 'Cargando entradas…', 'Carregando lançamentos…'],
  entryHours: ['Hours on {date}', 'Horas del {date}', 'Horas em {date}'],
  correctionReason: ['Note (optional)', 'Nota (opcional)', 'Nota (opcional)'],
  apply: ['Apply', 'Aplicar', 'Aplicar'],
  undoInvoiceChange: ['Undo change on this invoice', 'Deshacer cambio en esta factura', 'Desfazer alteração nesta fatura'],
  invoiceOnlyBadge: ['this invoice only', 'solo esta factura', 'só nesta fatura'],
  overridesSummary: [
    'Changes for this invoice only: {count}',
    'Cambios solo para esta factura: {count}',
    'Alterações só nesta fatura: {count}',
  ],
  undoAll: ['Undo all', 'Deshacer todo', 'Desfazer tudo'],
  hoursInvalid: [
    'Enter hours like 7.5 (at most 1.5 × the hours worked).',
    'Escribe horas como 7,5 (como mucho 1,5 × las trabajadas).',
    'Digite horas como 7,5 (no máximo 1,5 × as trabalhadas).',
  ],
  taxChange: ['Change tax', 'Cambiar impuesto', 'Alterar imposto'],
  taxScopeInvoice: ['Only this invoice', 'Solo esta factura', 'Só nesta fatura'],
  taxScopeFuture: ['From this period on', 'Desde este periodo en adelante', 'Deste período em diante'],
  taxScopeFutureHelp: [
    'Changes the project’s billing terms from {date}. Invoices already issued keep their tax.',
    'Cambia las condiciones de facturación del proyecto desde el {date}. Las facturas ya emitidas conservan su impuesto.',
    'Altera as condições de faturamento do projeto a partir de {date}. Faturas já emitidas mantêm o imposto.',
  ],
  taxSplitDone: [
    'Saved: the new tax applies from {date}; earlier invoices keep theirs.',
    'Guardado: el nuevo impuesto se aplica desde el {date}; las facturas anteriores conservan el suyo.',
    'Salvo: o novo imposto vale a partir de {date}; as faturas anteriores mantêm o seu.',
  ],
  taxId: ['Client tax ID', 'NIF/CIF del cliente', 'CNPJ/NIF do cliente'],
  taxNewInvalid: [
    'Enter a name and a percentage like 21 or 10,5.',
    'Escribe un nombre y un porcentaje como 21 o 10,5.',
    'Digite um nome e um percentual como 21 ou 10,5.',
  ],
  taxIdHelp: ['Printed on new invoices.', 'Se imprime en las facturas nuevas.', 'Impresso nas novas faturas.'],
  rateFrom: ['Applies from {date}', 'Se aplica desde {date}', 'Vale a partir de {date}'],
  rateAfterIssued: [
    'Applied from {date}; earlier work is already invoiced.',
    'Aplicada desde {date}; lo anterior ya está facturado.',
    'Aplicada a partir de {date}; o anterior já foi faturado.',
  ],
  rateSuggested: ['Suggested: {amount}', 'Sugerida: {amount}', 'Sugerida: {amount}'],
  rateZero: ['Enter an amount above 0.', 'Escribe un importe mayor que 0.', 'Digite um valor acima de 0.'],
  save: ['Save', 'Guardar', 'Salvar'],
  saving: ['Saving…', 'Guardando…', 'Salvando…'],
  saved: ['Saved ✓', 'Guardado ✓', 'Salvo ✓'],
  costGroup: [
    '{count} people without an internal cost',
    '{count} personas sin coste interno',
    '{count} pessoas sem custo interno',
  ],
  payLabel: [
    'Worker pay per hour (also used as cost; not shown to client)',
    'Paga del trabajador por hora (también como coste; no se muestra al cliente)',
    'Pagamento do trabalhador por hora (também como custo; não aparece para o cliente)',
  ],
  costGroupOne: ['Internal cost missing', 'Falta el coste interno', 'Falta o custo interno'],
  costLabel: ['Cost (not shown to client)', 'Coste (no se muestra al cliente)', 'Custo (não aparece para o cliente)'],
  expenseGroupOne: [
    '1 expense: decide how the client pays it',
    '1 gasto: decide cómo lo paga el cliente',
    '1 despesa: defina como o cliente a paga',
  ],
  expenseGroup: [
    '{count} expenses: decide how the client pays them',
    '{count} gastos: decide cómo los paga el cliente',
    '{count} despesas: defina como o cliente as paga',
  ],
  applyConditions: ['Apply project conditions', 'Aplicar condiciones del proyecto', 'Aplicar condições do projeto'],
  treatment_reimbursable: ['Reimbursable', 'Reembolsable', 'Reembolsável'],
  treatment_all_in: ['All-in (in the rate)', 'Todo incluido (en la tarifa)', 'Tudo incluído (na tarifa)'],
  treatment_non_billable: ['Not charged', 'No se cobra', 'Não cobrado'],
  treatmentLabel: ['How the client pays', 'Cómo lo paga el cliente', 'Como o cliente paga'],
  markup: ['Markup %', 'Recargo %', 'Acréscimo %'],
  expenseLocked: ['On another draft', 'En otro borrador', 'Em outro rascunho'],
  rechargedToSupplier: [
    'Recharged to supplier ({number})',
    'Cargado al proveedor ({number})',
    'Cobrado do fornecedor ({number})',
  ],
  rechargedToSupplierDraft: [
    'Recharged to supplier (draft invoice)',
    'Cargado al proveedor (factura en borrador)',
    'Cobrado do fornecedor (fatura em rascunho)',
  ],
  rechargedToSupplierDeducted: [
    'Recharged to supplier (deducted from the settlement)',
    'Cargado al proveedor (descontado de la liquidación)',
    'Cobrado do fornecedor (descontado do acerto)',
  ],
  returnToExpenseInvoice: [
    'After saving the expense in the new tab, return here to review it.',
    'Después de guardar el gasto en la nueva pestaña, vuelve aquí para revisarlo.',
    'Depois de salvar a despesa na nova aba, volte aqui para revisá-la.',
  ],
  hourRecords: ['Recorded hours','Horas registradas','Horas registradas'],
  editHourRecord: ['Edit hours and description','Editar horas y descripción','Editar horas e descrição'],
  openHourRecord: ['Open time entry','Abrir registro horario','Abrir registro de horas'],
  hourRecordRate: ['Edit rate for this work','Editar tarifa de este trabajo','Editar tarifa deste trabalho'],
  hourFinancePending: ['Awaiting finance approval','Pendiente de aprobación financiera','Aguardando aprovação financeira'],
  hourRecordNotInvoiced: ['Not invoiced','Sin facturar','Não faturado'],
  hourRecordHeld: ['Billing locked','Facturación bloqueada','Faturamento bloqueado'],
  outsideHourRecord: ['Invoiced outside the app','Facturado fuera de la aplicación','Faturado fora do aplicativo'],
  insideHourInvoice: ['Open invoice','Abrir factura','Abrir fatura'],
  repeatReceipt: ['Charge again on this invoice', 'Volver a cobrar en esta factura', 'Cobrar novamente nesta fatura'],
  repeatReceiptWarning: [
    'This item was already charged on {number} ({status}). Confirming adds a separate charge of {amount} to the current invoice.',
    'Este concepto ya se cobró en {number} ({status}). Al confirmar se añade un cargo adicional de {amount} a la factura actual.',
    'Este item já foi cobrado na fatura {number} ({status}). A confirmação adiciona uma cobrança de {amount} à fatura atual.',
  ],
  confirmRepeat: ['Confirm additional charge', 'Confirmar cargo adicional', 'Confirmar cobrança adicional'],
  additionalCharges: ['Additional charges on this invoice', 'Cargos adicionales en esta factura', 'Cobranças adicionais nesta fatura'],
  removeRepeat: ['Remove charge', 'Quitar cargo', 'Remover cobrança'],
  repeatReason: ['Note (optional)', 'Nota (opcional)', 'Nota (opcional)'],
  repeatAuditReason: ['Confirmed additional charge from invoice {number}', 'Cargo adicional confirmado de la factura {number}', 'Cobrança adicional confirmada da fatura {number}'],
  repeatFailed: ['The repeat charge could not be applied. Review the current invoice amount and try again.', 'No se pudo aplicar el cargo adicional. Revisa el importe actual y vuelve a intentarlo.', 'A cobrança adicional não pôde ser aplicada. Confira o valor atual e tente novamente.'],
  correctHeldLine: ['Edit invoice line', 'Editar línea de factura', 'Editar item da fatura'],
  addReceipt: ['Add a project expense', 'Añadir un gasto al proyecto', 'Adicionar uma despesa ao projeto'],
  openReceipt: ['Open expense', 'Abrir gasto', 'Abrir despesa'],
  editReceipt: ['Edit expense', 'Editar gasto', 'Editar despesa'],
  receiptProjectScope: [
    'Check receipts to include them. All project dates are shown. Expenses reserved on a draft or already invoiced are marked below.',
    'Marca los gastos que quieras incluir. Se muestran todas las fechas del proyecto. Los gastos reservados en un borrador o ya facturados se indican abajo.',
    'Marque as despesas que deseja incluir. Todas as datas do projeto são exibidas. As despesas reservadas em um rascunho ou já faturadas estão identificadas abaixo.',
  ],
  noProjectReceipts: ['No project expenses recorded.', 'No hay gastos registrados en el proyecto.', 'Nenhuma despesa registrada no projeto.'],
  expenseList: ['Project expenses', 'Gastos del proyecto', 'Despesas do projeto'],
  selectExpense: ['Include on this invoice', 'Incluir en esta factura', 'Incluir nesta fatura'],
  expenseClassifyAndInclude: ['Charge to client and include', 'Cobrar al cliente e incluir', 'Cobrar do cliente e incluir'],
  expenseOutside: ['Outside the invoice dates', 'Fuera de las fechas de la factura', 'Fora das datas da fatura'],
  expensePending: ['Awaiting approval', 'Pendiente de aprobación', 'Aguardando aprovação'],
  expenseUndecided: ['Awaiting financial classification', 'Pendiente de clasificación financiera', 'Aguardando classificação financeira'],
  expenseNotCharged: ['Not charged to the client', 'No se cobra al cliente', 'Não cobrada do cliente'],
  clientDetails: ['Missing client details for {client}', 'Faltan datos del cliente {client}', 'Faltam dados do cliente {client}'],
  clientEdit: ['Client details', 'Datos del cliente', 'Dados do cliente'],
  billingAddress: ['Billing address', 'Dirección de facturación', 'Endereço de faturamento'],
  billingEmail: ['Billing email', 'Email de facturación', 'E-mail de faturamento'],
  legalName: ['Legal name', 'Razón social', 'Razão social'],
  clientSavedFuture: [
    'Saved to {client}; used on future invoices too.',
    'Se guarda en {client}; se usará también en próximas facturas.',
    'Salvo em {client}; usado também nas próximas faturas.',
  ],
  expenseSetupOne: [
    '1 expense ({amounts}) is not set up for invoicing on this project',
    '1 gasto ({amounts}) no está configurado para facturarse en este proyecto',
    '1 despesa ({amounts}) não está configurada para faturamento neste projeto',
  ],
  expenseSetupMany: [
    '{count} expenses ({amounts}) are not set up for invoicing on this project',
    '{count} gastos ({amounts}) no están configurados para facturarse en este proyecto',
    '{count} despesas ({amounts}) não estão configuradas para faturamento neste projeto',
  ],
  expenseSetupHelp: [
    'They get their own invoice, separate from the hours, with the same company, tax and payment terms, from {date}. The hours stay as they are.',
    'Se facturan aparte de las horas, con la misma empresa, impuesto y condiciones de pago, desde el {date}. Las horas no cambian.',
    'São faturadas à parte das horas, com a mesma empresa, imposto e condições de pagamento, a partir de {date}. As horas não mudam.',
  ],
  expenseSetupAction: ['Set up expense invoicing', 'Configurar facturación de gastos', 'Configurar faturamento de despesas'],
  poPerWorker: ['PO per worker', 'PO por persona', 'PO por pessoa'],
  setupBilling: ['How to invoice this project', 'Cómo facturar este proyecto', 'Como faturar este projeto'],
  issuer: ['Issuing company', 'Empresa emisora', 'Empresa emissora'],
  taxPick: ['Tax', 'Impuesto', 'Imposto'],
  taxNone: ['No tax (exempt)', 'Sin impuesto (exento)', 'Sem imposto (isento)'],
  taxNew: ['New tax…', 'Nuevo impuesto…', 'Novo imposto…'],
  taxName: ['Tax name', 'Nombre del impuesto', 'Nome do imposto'],
  taxPercent: ['Rate %', 'Porcentaje %', 'Percentual %'],
  cadence: ['How often', 'Frecuencia', 'Frequência'],
  createSetup: ['Save billing setup', 'Guardar configuración', 'Salvar configuração'],
  noIssuer: [
    'No issuing company in this currency yet. Set it up in Advanced → Company and numbering.',
    'Aún no hay empresa emisora en esta moneda. Configúrala en Avanzado → Empresa y numeración.',
    'Ainda não há empresa emissora nesta moeda. Configure em Avançado → Empresa e numeração.',
  ],
  issuerAuthorityTitle: [
    'Which company issues this invoice?',
    '¿Qué empresa emite esta factura?',
    'Qual empresa emite esta fatura?',
  ],
  issuerAuthorityHint: [
    'Saved on the project; every invoice of this project is issued by this company.',
    'Se guarda en el proyecto; todas sus facturas las emite esta empresa.',
    'Salvo no projeto; todas as faturas deste projeto são emitidas por esta empresa.',
  ],
  issuerIncomplete: ['company record incomplete', 'ficha de empresa incompleta', 'cadastro da empresa incompleto'],
  issuerUse: ['Use this company', 'Usar esta empresa', 'Usar esta empresa'],
  issuerBank: ['Bank details for the invoice', 'Datos bancarios para la factura', 'Dados bancários para a fatura'],
  bankName: ['Bank', 'Banco', 'Banco'],
  bankAccount: ['Account / IBAN', 'Cuenta / IBAN', 'Conta / IBAN'],
  poTitle: ['No PO number', 'Sin número de PO', 'Sem número de PO'],
  poThisInvoice: ['Only this invoice', 'Solo esta factura', 'Só nesta fatura'],
  poProject: ['The whole project', 'Todo el proyecto', 'Todo o projeto'],
  poPending: ['PO {po} goes on this invoice.', 'El PO {po} irá en esta factura.', 'O PO {po} irá nesta fatura.'],
  advancedLink: ['Open in Advanced', 'Abrir en Avanzado', 'Abrir em Avançado'],
  projected: [
    'Includes {amount} pending your approval',
    'Incluye {amount} pendientes de tu aprobación',
    'Inclui {amount} aguardando sua aprovação',
  ],
  projectedNotIncluded: [
    'Not yet included: {amount} waiting for approval.',
    'Aún no incluido: {amount} pendientes de aprobación.',
    'Ainda não incluído: {amount} aguardando aprovação.',
  ],
  issueBlockedN: ['Resolve {count} to issue', 'Resuelve {count} para emitir', 'Resolva {count} para emitir'],
  saveDraft: ['Save draft', 'Guardar borrador', 'Salvar rascunho'],
  issueConfirmTitle: ['Issue invoice for {amount}?', '¿Emitir factura por {amount}?', 'Emitir fatura de {amount}?'],
  issueConfirmBody: [
    'To {client} · {period}. Issuing assigns the final number; a later correction keeps that number and adds a new version.',
    'Para {client} · {period}. Al emitir se asigna el número definitivo; una corrección posterior conserva ese número y añade una nueva versión.',
    'Para {client} · {period}. Ao emitir, o número definitivo é atribuído; uma correção posterior mantém esse número e adiciona uma nova versão.',
  ],
  issueConfirm: ['Confirm and issue', 'Confirmar y emitir', 'Confirmar e emitir'],
  issueFailedDraft: [
    'The draft was saved, but it could not be issued: {reason}',
    'El borrador se guardó, pero no se pudo emitir: {reason}',
    'O rascunho foi salvo, mas não pôde ser emitido: {reason}',
  ],
  alreadyInvoiced: ['Already invoiced · {number}', 'Ya facturado · {number}', 'Já faturado · {number}'],
  staleSource: [
    'A record changed while you were reviewing. Check again.',
    'Un registro cambió mientras revisabas. Revisa de nuevo.',
    'Um registro mudou enquanto você revisava. Verifique de novo.',
  ],
  lateWork: [
    '{hours} h of late work from {dates} not invoiced yet',
    '{hours} h de trabajo tardío del {dates} sin facturar',
    '{hours} h de trabalho atrasado de {dates} ainda não faturadas',
  ],
  lateWorkInclude: ['Review these dates', 'Revisar estas fechas', 'Revisar estas datas'],
  expenseTermsLocked: [
    'Not saved: these expense terms would cover expenses already invoiced or reimbursed. Set them from a later date in Project → Rates, pay and invoicing.',
    'No se guardó: estas condiciones de gastos cubrirían gastos ya facturados o reembolsados. Ponlas desde una fecha posterior en Proyecto → Tarifas, pago y facturación.',
    'Não salvo: estas condições de despesas cobririam despesas já faturadas ou reembolsadas. Defina a partir de uma data posterior em Projeto → Tarifas, pagamento e faturamento.',
  ],
  fixFailed: ['Not saved: {reason}', 'No se guardó: {reason}', 'Não salvo: {reason}'],
  showMore: ['Show {count} more', 'Mostrar {count} más', 'Mostrar mais {count}'],
  people: ['people', 'personas', 'pessoas'],
  close: ['Close', 'Cerrar', 'Fechar'],
  lines: ['Lines', 'Líneas', 'Linhas'],
  // Split by assignment PO (owner decision 2026-11-17)
  splitTitle: ['{count} invoices, one per PO', '{count} facturas, una por PO', '{count} faturas, uma por PO'],
  splitHelp: [
    'People on these dates have different POs. Each invoice prints its own PO; they are created together.',
    'Las personas de estas fechas tienen PO distintos. Cada factura lleva su PO; se crean todas a la vez.',
    'As pessoas destas datas têm POs diferentes. Cada fatura leva o seu PO; são criadas juntas.',
  ],
  amountHeadingSplit: ['Amount of these invoices', 'Importe de estas facturas', 'Valor destas faturas'],
  splitNoPo: ['Project PO', 'PO del proyecto', 'PO do projeto'],
  splitIssued: ['{count} invoices issued', '{count} facturas emitidas', '{count} faturas emitidas'],
  splitDrafts: ['{count} drafts saved', '{count} borradores guardados', '{count} rascunhos salvos'],
  issueConfirmSplit: [
    'Issue {count} invoices for {amount} in total?',
    '¿Emitir {count} facturas por {amount} en total?',
    'Emitir {count} faturas no total de {amount}?',
  ],
  saveDraftsSplit: ['Save {count} drafts', 'Guardar {count} borradores', 'Salvar {count} rascunhos'],
  issueButtonSplit: ['Issue {count} invoices', 'Emitir {count} facturas', 'Emitir {count} faturas'],
  // Expenses waiting for approval / a client decision
  approveExpenseOne: ['1 expense not approved yet', '1 gasto sin aprobar', '1 despesa não aprovada'],
  approveExpenses: ['{count} expenses not approved yet', '{count} gastos sin aprobar', '{count} despesas não aprovadas'],
  expenseOne: ['1 expense', '1 gasto', '1 despesa'],
  expenseMany: ['{count} expenses', '{count} gastos', '{count} despesas'],
  approveExpenseFirst: [
    'First decide below how the client pays these expenses.',
    'Primero decide abajo cómo paga el cliente estos gastos.',
    'Primeiro defina abaixo como o cliente paga estas despesas.',
  ],
  approveConfirmExpenses: [
    'Approve {count} expenses of {name}?',
    '¿Aprobar {count} gastos de {name}?',
    'Aprovar {count} despesas de {name}?',
  ],
  rateSavedProject: [
    'Saved as the project rate from {date} (Rates → Project rate).',
    'Guardada como tarifa del proyecto desde {date} (Tarifas → Tarifa del proyecto).',
    'Salva como tarifa do projeto a partir de {date} (Tarifas → Tarifa do projeto).',
  ],
  // Foreign-currency expenses: exact conversion entered here
  expenseInvoiceCurrency: [
    'Invoice currency: {currency}',
    'Moneda de la factura: {currency}',
    'Moeda da fatura: {currency}',
  ],
  convertHelp: [
    'Recorded in {from}. Enter the exact conversion to {to} from the receipt or bank statement.',
    'Registrado en {from}. Escribe la conversión exacta a {to} del recibo o del extracto.',
    'Registrado em {from}. Digite a conversão exata para {to} do recibo ou extrato.',
  ],
  convertConfirmed: [
    'Converted: {amount} (1 {from} = {rate} {to}, {source}) · saved in Currency conversions',
    'Convertido: {amount} (1 {from} = {rate} {to}, {source}) · guardado en Conversiones de moneda',
    'Convertido: {amount} (1 {from} = {rate} {to}, {source}) · salvo em Conversões de moeda',
  ],
  convertSourceEcb: ['ECB rate', 'cambio BCE', 'câmbio BCE'],
  convertSourceManual: ['manual rate', 'cambio manual', 'câmbio manual'],
  convertChange: ['Change conversion', 'Cambiar conversión', 'Alterar conversão'],
  convertAmount: ['Amount in {to}', 'Importe en {to}', 'Valor em {to}'],
  convertRate: ['or rate: 1 {from} = ? {to}', 'o cambio: 1 {from} = ? {to}', 'ou câmbio: 1 {from} = ? {to}'],
  markupInvalid: [
    'Enter a markup between 0 and 100 %, for example 10 or 12.5.',
    'Escribe un recargo entre 0 y 100 %, por ejemplo 10 o 12,5.',
    'Digite um acréscimo entre 0 e 100 %, por exemplo 10 ou 12,5.',
  ],
  convertNeeded: [
    'Enter the {to} amount or the exchange rate of this {from} expense, or leave it out.',
    'Escribe el importe en {to} o el cambio de este gasto en {from}, o déjalo fuera.',
    'Digite o valor em {to} ou o câmbio desta despesa em {from}, ou deixe-a de fora.',
  ],
  expenseLeaveOut: ['Leave out of this invoice', 'Dejar fuera de esta factura', 'Deixar fora desta fatura'],
  expenseLeftOut: [
    'Left out of this invoice ({count})',
    'Fuera de esta factura ({count})',
    'Fora desta fatura ({count})',
  ],
  expenseInclude: ['Include again', 'Volver a incluir', 'Incluir de novo'],
  ifApproved: ['If approved', 'Si se aprueba', 'Se aprovado'],
  // R4: profit line under the total (plan 12 4.17).
  invoiceProfit: [
    'Profit on this invoice: {amount} ({percent})',
    'Ganancia de esta factura: {amount} ({percent})',
    'Lucro desta fatura: {amount} ({percent})',
  ],
  invoiceProfitBoth: [
    'Both invoices together: {amount} ({percent})',
    'Las dos facturas juntas: {amount} ({percent})',
    'As duas faturas juntas: {amount} ({percent})',
  ],
  invoiceWorkerExtrasWithHours: [
    'Worker per diem and allowance costs are counted with the hours worked.',
    'El coste de las dietas y los complementos del trabajador se cuenta con las horas trabajadas.',
    'O custo das diárias e dos adicionais do trabalhador é contabilizado com as horas trabalhadas.',
  ],
  invoiceProfitNote: [
    'Only you see this. It is not on the invoice.',
    'Solo lo ves tú. No aparece en la factura.',
    'Só você vê isto. Não aparece na fatura.',
  ],
  invoiceNoExchangeRate: [
    'Profit not known. Set the exchange rate for {currencies}.',
    'Ganancia desconocida. Define el tipo de cambio de {currencies}.',
    'Lucro desconhecido. Defina a taxa de câmbio de {currencies}.',
  ],
  invoiceNoPay: [
    'Profit not known: {name} has no pay set.',
    'Ganancia desconocida: {name} no tiene pago definido.',
    'Lucro desconhecido: {name} não tem pagamento definido.',
  ],
} satisfies Record<string, Triple>;

export type QuickInvoiceCopyKey = keyof typeof copy;

const index = (locale: PortalLocale) => (locale === 'es' ? 1 : locale === 'pt' ? 2 : 0);

export function quickInvoiceText(locale: PortalLocale, key: QuickInvoiceCopyKey): string {
  return copy[key][index(locale)];
}

/** Copy with `{name}` placeholders filled in (values are already locale-formatted). */
export function quickInvoiceFormat(
  locale: PortalLocale,
  key: QuickInvoiceCopyKey,
  params: Record<string, string | number>,
): string {
  return copy[key][index(locale)].replace(/\{(\w+)\}/gu, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

type Warning = {
  code: string;
  count: number;
  minutes: number;
  /** currency_closed_days: first day of the project currency and the currency before it. */
  params?: { day: string; currency: string; projectCurrency: string };
};

/** "1 Sep 2026" in the locale (a calendar day, no time zone shift). */
const dayText = (day: string, locale: PortalLocale) => {
  const date = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? day
    : new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
};

/** Decimal hours with the locale's decimal separator ("1,5 h" in ES/PT). */
const hours = (minutes: number, locale: PortalLocale = 'en') => {
  const value = String(Math.round((minutes / 60) * 100) / 100);
  return locale === 'en' ? value : value.replace('.', ',');
};

/** Plain-language sentence for one warning. Unknown codes fall back to the caller. */
export function quickInvoiceWarningText(locale: PortalLocale, warning: Warning): string | null {
  const n = warning.count;
  const h = warning.minutes ? ` (${hours(warning.minutes, locale)} h)` : '';
  const i = index(locale);
  const closed = warning.params;
  const closedDay = closed ? dayText(closed.day, locale) : '';
  const messages: Record<string, Triple> = {
    // Owner currency change after invoicing (project-currency-start.ts).
    currency_closed_days: [
      `This project invoices in ${closed?.projectCurrency ?? ''} from ${closedDay}. Days before that stay in ${closed?.currency ?? ''} and are closed.` +
        (n ? ` ${n} hour ${n === 1 ? 'entry or receipt' : 'entries or receipts'} from those days ${n === 1 ? 'was' : 'were'} never invoiced and can no longer be invoiced.` : ''),
      `Este proyecto factura en ${closed?.projectCurrency ?? ''} desde el ${closedDay}. Los días anteriores se quedan en ${closed?.currency ?? ''} y están cerrados.` +
        (n ? ` ${n} ${n === 1 ? 'registro de horas o recibo' : 'registros de horas o recibos'} de esos días no se ${n === 1 ? 'facturó' : 'facturaron'} y ya no se ${n === 1 ? 'puede' : 'pueden'} facturar.` : ''),
      `Este projeto fatura em ${closed?.projectCurrency ?? ''} a partir de ${closedDay}. Os dias anteriores ficam em ${closed?.currency ?? ''} e estão fechados.` +
        (n ? ` ${n} ${n === 1 ? 'registo de horas ou recibo' : 'registos de horas ou recibos'} desses dias não ${n === 1 ? 'foi faturado e já não pode' : 'foram faturados e já não podem'} ser faturado${n === 1 ? '' : 's'}.` : ''),
    ],
    pending_time_submission: [
      `${n} time ${n === 1 ? 'entry is' : 'entries are'} not submitted yet${h}.`,
      `${n} ${n === 1 ? 'registro de horas no está enviado' : 'registros de horas no están enviados'}${h}.`,
      `${n} ${n === 1 ? 'registro de horas não foi enviado' : 'registros de horas não foram enviados'}${h}.`,
    ],
    pending_time_approval: [
      `${n} time ${n === 1 ? 'entry is' : 'entries are'} waiting for approval${h}.`,
      `${n} ${n === 1 ? 'registro de horas espera' : 'registros de horas esperan'} aprobación${h}.`,
      `${n} ${n === 1 ? 'registro de horas aguarda' : 'registros de horas aguardam'} aprovação${h}.`,
    ],
    pending_time_finance_review: [
      `${n} time ${n === 1 ? 'entry needs' : 'entries need'} a finance review${h}.`,
      `${n} ${n === 1 ? 'registro de horas necesita' : 'registros de horas necesitan'} revisión financiera${h}.`,
      `${n} ${n === 1 ? 'registro de horas precisa' : 'registros de horas precisam'} de revisão financeira${h}.`,
    ],
    pending_time_correction: [
      `${n} approved time ${n === 1 ? 'entry is' : 'entries are'} left out: ${n === 1 ? 'its correction waits' : 'their corrections wait'} for approval${h}.`,
      `${n} ${n === 1 ? 'registro de horas aprobado queda' : 'registros de horas aprobados quedan'} fuera: ${n === 1 ? 'su corrección espera' : 'sus correcciones esperan'} aprobación${h}.`,
      `${n} ${n === 1 ? 'registro de horas aprovado fica' : 'registros de horas aprovados ficam'} de fora: ${n === 1 ? 'a correção aguarda' : 'as correções aguardam'} aprovação${h}.`,
    ],
    pending_expense_approval: [
      `${n} ${n === 1 ? 'expense is' : 'expenses are'} waiting for approval.`,
      `${n} ${n === 1 ? 'gasto espera' : 'gastos esperan'} aprobación.`,
      `${n} ${n === 1 ? 'despesa aguarda' : 'despesas aguardam'} aprovação.`,
    ],
    missing_expense_classification: [
      `${n} ${n === 1 ? 'expense needs' : 'expenses need'} to be marked billable or not.`,
      `${n} ${n === 1 ? 'gasto necesita' : 'gastos necesitan'} indicar si se refactura.`,
      `${n} ${n === 1 ? 'despesa precisa' : 'despesas precisam'} indicar se é refaturada.`,
    ],
    missing_expense_currency_conversion: [
      `${n} ${n === 1 ? 'expense needs' : 'expenses need'} a currency conversion.`,
      `${n} ${n === 1 ? 'gasto necesita' : 'gastos necesitan'} conversión de moneda.`,
      `${n} ${n === 1 ? 'despesa precisa' : 'despesas precisam'} de conversão de moeda.`,
    ],
    missing_expense_finance_projection: [
      `${n} ${n === 1 ? 'expense needs' : 'expenses need'} a finance review.`,
      `${n} ${n === 1 ? 'gasto necesita' : 'gastos necesitan'} revisión financiera.`,
      `${n} ${n === 1 ? 'despesa precisa' : 'despesas precisam'} de revisão financeira.`,
    ],
    missing_client_rate: [
      `No client rate for ${n} time ${n === 1 ? 'entry' : 'entries'}${h}.`,
      `Falta la tarifa de cliente para ${n} ${n === 1 ? 'registro' : 'registros'} de horas${h}.`,
      `Falta a tarifa do cliente para ${n} ${n === 1 ? 'registro' : 'registros'} de horas${h}.`,
    ],
    stale_billing_configuration: [
      'The hours, rates or billing settings changed after this draft was made. Refresh the draft to recalculate it before issuing.',
      'Las horas, tarifas o la configuración de facturación cambiaron después de crear este borrador. Actualiza el borrador para recalcularlo antes de emitirlo.',
      'As horas, tarifas ou a configuração de faturamento mudaram depois que este rascunho foi criado. Atualize o rascunho para recalculá-lo antes de emitir.',
    ],
    missing_overtime_client_rate: [
      `Overtime rate missing: ${n} time ${n === 1 ? 'entry has' : 'entries have'} overtime${h} that would be billed at $0. Set the overtime rate.`,
      `Falta la tarifa de horas extra: ${n} ${n === 1 ? 'registro tiene' : 'registros tienen'} horas extra${h} que se facturarían a $0. Define la tarifa de horas extra.`,
      `Falta a tarifa de hora extra: ${n} ${n === 1 ? 'registro tem' : 'registros têm'} hora extra${h} que seria faturada a $0. Defina a tarifa de hora extra.`,
    ],
    ambiguous_client_rate: [
      `More than one client rate fits ${n} time ${n === 1 ? 'entry' : 'entries'}${h}.`,
      `Hay más de una tarifa posible para ${n} ${n === 1 ? 'registro' : 'registros'}${h}.`,
      `Há mais de uma tarifa possível para ${n} ${n === 1 ? 'registro' : 'registros'}${h}.`,
    ],
    missing_internal_cost: [
      `Internal cost is missing for ${n} time ${n === 1 ? 'entry' : 'entries'}${h}.`,
      `Falta el coste interno de ${n} ${n === 1 ? 'registro' : 'registros'}${h}.`,
      `Falta o custo interno de ${n} ${n === 1 ? 'registro' : 'registros'}${h}.`,
    ],
    missing_compensation_rule: [
      `Worker pay is not set for ${n} time ${n === 1 ? 'entry' : 'entries'}${h}.`,
      `Falta el pago del trabajador para ${n} ${n === 1 ? 'registro' : 'registros'}${h}.`,
      `Falta o pagamento do trabalhador para ${n} ${n === 1 ? 'registro' : 'registros'}${h}.`,
    ],
    fixed_fee_already_billed: [
      'An existing invoice already includes this fixed fee. Open that invoice to review it.',
      'Una factura existente ya incluye esta cuota fija. Ábrela para revisarla.',
      'Uma fatura existente já inclui esse valor fixo. Abra a fatura para revisá-la.',
    ],
    source_already_reserved: [
      `${n} ${n === 1 ? 'record is' : 'records are'} already on another unissued invoice${h}.`,
      `${n} ${n === 1 ? 'registro ya está' : 'registros ya están'} en otra factura sin emitir${h}.`,
      `${n} ${n === 1 ? 'registro já está' : 'registros já estão'} em outra fatura não emitida${h}.`,
    ],
    complete_client_billing_group_required: [
      `${n} ${n === 1 ? 'entry belongs' : 'entries belong'} to a day or week that is not fully approved${h}.`,
      `${n} ${n === 1 ? 'registro pertenece' : 'registros pertenecen'} a un día o semana sin aprobar del todo${h}.`,
      `${n} ${n === 1 ? 'registro pertence' : 'registros pertencem'} a um dia ou semana não totalmente aprovado${h}.`,
    ],
    canonical_legal_entity_revision_required: [
      'The issuing company is not set for this project. You can create the draft, but not issue it.',
      'La empresa emisora no está definida para este proyecto. Puedes crear el borrador, pero no emitirlo.',
      'A empresa emissora não está definida para este projeto. Você pode criar o rascunho, mas não emiti-lo.',
    ],
    missing_accountant_approved_number_policy: [
      'Invoice numbering is not set up. You can create the draft, but not issue it.',
      'La numeración de facturas no está configurada. Puedes crear el borrador, pero no emitirlo.',
      'A numeração de faturas não está configurada. Você pode criar o rascunho, mas não emiti-lo.',
    ],
    customer_signoff_required: [
      'The client must sign the period report before this invoice can be issued.',
      'El cliente debe firmar el informe del periodo antes de emitir esta factura.',
      'O cliente precisa assinar o relatório do período antes de emitir esta fatura.',
    ],
    // Per-invoice currency (FX): the issuer has no bank account in the printed currency (e.g. AED).
    issuer_bank_details_missing_for_currency: [
      'Your company has no bank details in this invoice’s currency yet. Add them in Invoices › Company and numbering › Issuer payment and contact settings › Edit › Bank details for other invoice currencies, then issue the invoice.',
      'Tu empresa aún no tiene datos bancarios en la moneda de esta factura. Añádelos en Facturas › Empresa y numeración › Configuración de pago y contacto del emisor › Editar › Datos bancarios para facturas en otras monedas y luego emite la factura.',
      'A sua empresa ainda não tem dados bancários na moeda desta fatura. Adicione-os em Faturas › Empresa e numeração › Configurações de pagamento e contato do emissor › Editar › Dados bancários para faturas em outras moedas e depois emita a fatura.',
    ],
    missing_issuer_settings: [
      'Bank details are missing on the invoice document.',
      'Faltan los datos bancarios en el documento de la factura.',
      'Faltam os dados bancários no documento da fatura.',
    ],
    missing_purchase_order: [
      'No PO number: the invoice will be sent without one.',
      'Sin número de PO: la factura saldrá sin él.',
      'Sem número de PO: a fatura sairá sem ele.',
    ],
    missing_billing_stream: [
      'This project has no billing set up (rates, cadence, issuing company).',
      'Este proyecto no tiene facturación configurada (tarifas, frecuencia, empresa emisora).',
      'Este projeto não tem faturamento configurado (tarifas, frequência, empresa emissora).',
    ],
    billing_rule_outside_effective_window: [
      'These dates are outside the project’s billing terms.',
      'Estas fechas están fuera de las condiciones de facturación del proyecto.',
      'Estas datas estão fora das condições de faturamento do projeto.',
    ],
    period_cutoff_mismatch: [
      'These dates don’t match the project’s billing cycle. Pick one of the suggested periods.',
      'Estas fechas no coinciden con el ciclo de facturación. Elige uno de los periodos sugeridos.',
      'Estas datas não coincidem com o ciclo de faturamento. Escolha um dos períodos sugeridos.',
    ],
    updates_existing_draft: [
      'A draft for these dates already exists. Create invoice updates it with the amount above.',
      'Ya existe un borrador para estas fechas. Crear factura lo actualiza con este importe.',
      'Já existe um rascunho para estas datas. Criar fatura o atualiza com este valor.',
    ],
    expenses_separate: [
      'Expenses of this project go on a separate invoice (Advanced options → What to invoice).',
      'Los gastos de este proyecto van en otra factura (Opciones avanzadas → Qué facturar).',
      'As despesas deste projeto vão em outra fatura (Opções avançadas → O que faturar).',
    ],
    line_rate_currency_changed: [
      `${n} ${n === 1 ? 'rate you typed was' : 'rates you typed were'} in another currency, so ${n === 1 ? 'it was' : 'they were'} removed. The hours stay. Type the rate again in this invoice’s currency.`,
      `${n} ${n === 1 ? 'tarifa que escribiste estaba' : 'tarifas que escribiste estaban'} en otra moneda y se ${n === 1 ? 'quitó' : 'quitaron'}. Las horas se mantienen. Vuelve a escribir la tarifa en la moneda de esta factura.`,
      `${n} ${n === 1 ? 'tarifa que escreveu estava' : 'tarifas que escreveu estavam'} em outra moeda e ${n === 1 ? 'foi removida' : 'foram removidas'}. As horas continuam. Digite a tarifa de novo na moeda desta fatura.`,
    ],
    cap_exhausted: [
      'The PO cap of this project is used up.',
      'El tope del PO de este proyecto está agotado.',
      'O teto do PO deste projeto está esgotado.',
    ],
  };
  return messages[warning.code]?.[i] ?? null;
}
