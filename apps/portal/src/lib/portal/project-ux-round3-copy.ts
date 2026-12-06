/**
 * Copy for the simplified Projects/Clients screens (2026-11-16 owner round):
 * optional expected hours, free-text cost centers, editable references,
 * project PO, time zone picker and permanent deletion.
 */
type CopyValue = readonly [string, string, string];

const copy = {
  correctDocument: ['Replace file', 'Sustituir archivo', 'Substituir arquivo'],
  previousFile: ['Previous file', 'Archivo anterior', 'Arquivo anterior'],
  correctedDocument: ['Corrected file', 'Archivo corregido', 'Arquivo corrigido'],
  correctionReason: ['Reason for correction', 'Motivo de la corrección', 'Motivo da correção'],
  chooseCorrection: ['Choose a registered file', 'Elige un archivo registrado', 'Escolha um arquivo registrado'],
  documentCorrectionHelp: [
    'Upload the corrected file to this project with the same type and access settings. Once it is available, choose it here. The original will be archived with your reason.',
    'Sube el archivo corregido a este proyecto con el mismo tipo y permisos. Cuando esté disponible, selecciónalo aquí. El original se archivará junto con el motivo.',
    'Envie o arquivo corrigido a este projeto com o mesmo tipo e permissões. Quando estiver disponível, selecione-o aqui. O original será arquivado com o motivo.',
  ],
  correctionUnavailable: ['This file is unavailable for replacement here. Manage linked evidence from its original record.', 'Este archivo no está disponible para su sustitución aquí. Gestiona las pruebas vinculadas desde su registro de origen.', 'Este arquivo não está disponível para substituição aqui. Gerencie as evidências vinculadas no registro de origem.'],
  timezoneSearch: ['Search time zone', 'Buscar zona horaria', 'Buscar fuso horário'],
  timezoneChoose: ['Choose a time zone', 'Elige una zona horaria', 'Escolha um fuso horário'],
  timezoneCommon: ['Most used', 'Más usadas', 'Mais usados'],
  timezoneAll: ['All time zones', 'Todas las zonas horarias', 'Todos os fusos horários'],
  timezoneHint: [
    'Dates and hours on this project follow this time zone. It starts with the client time zone.',
    'Las fechas y horas del proyecto siguen esta zona horaria. Empieza con la del cliente.',
    'As datas e horas do projeto seguem este fuso horário. Começa com o fuso do cliente.',
  ],
  createTitle: ['New project', 'Nuevo proyecto', 'Novo projeto'],
  createIntro: [
    'Only the essentials. Everything else can be added later from the project page.',
    'Solo lo esencial. Todo lo demás se puede añadir después desde la página del proyecto.',
    'Somente o essencial. Todo o resto pode ser adicionado depois na página do projeto.',
  ],
  client: ['Client', 'Cliente', 'Cliente'],
  chooseClient: ['Choose a client', 'Elige un cliente', 'Escolha um cliente'],
  name: ['Project name', 'Nombre del proyecto', 'Nome do projeto'],
  costCenter: ['Cost center code', 'Código de centro de coste', 'Código do centro de custo'],
  costCenterHint: [
    'Any text, for example 001. Codes may repeat: the project reference adds the client code.',
    'Cualquier texto, por ejemplo 001. Puede repetirse: la referencia del proyecto añade el código del cliente.',
    'Qualquer texto, por exemplo 001. Pode se repetir: a referência do projeto adiciona o código do cliente.',
  ],
  costCenterAuto: [
    'Leave blank to number it automatically (001, 002…).',
    'Déjalo vacío para numerarlo automáticamente (001, 002…).',
    'Deixe em branco para numerar automaticamente (001, 002…).',
  ],
  clientRate: [
    'Client hourly rate ({currency}, optional)',
    'Tarifa por hora al cliente ({currency}, opcional)',
    'Tarifa horária do cliente ({currency}, opcional)',
  ],
  copySettings: [
    'Copy settings from another project of this client',
    'Copiar la configuración de otro proyecto de este cliente',
    'Copiar a configuração de outro projeto deste cliente',
  ],
  copySourceProject: ['Project to copy from', 'Proyecto de origen', 'Projeto de origem'],
  copySettingsHelp: [
    'Copies rates, overtime, extras, tax and invoice settings from {project}. Later changes there do not follow.',
    'Copia tarifas, horas extra, extras, impuesto y facturas de {project}. Los cambios posteriores allí no se copian.',
    'Copia tarifas, horas extras, extras, imposto e faturas de {project}. Mudanças futuras lá não são copiadas.',
  ],
  clientRateHint: [
    'Used to price approved hours on invoices. Rates per worker can be added later.',
    'Se usa para valorar las horas aprobadas en las facturas. Luego puedes añadir tarifas por trabajador.',
    'Usada para valorar as horas aprovadas nas faturas. Tarifas por trabalhador podem ser adicionadas depois.',
  ],
  referencePreview: [
    'Project reference: {reference}',
    'Referencia del proyecto: {reference}',
    'Referência do projeto: {reference}',
  ],
  referencePreviewSuffix: [
    'A number is added automatically if this reference already exists.',
    'Si esta referencia ya existe se añade un número automáticamente.',
    'Se esta referência já existir, um número é adicionado automaticamente.',
  ],
  referenceLabel: ['Project reference', 'Referencia del proyecto', 'Referência do projeto'],
  referenceHint: [
    'Shown everywhere the project is picked. Leave blank to rebuild it from client code and cost center.',
    'Se muestra donde se elige el proyecto. Déjala vacía para generarla con el código del cliente y el centro de coste.',
    'Aparece onde o projeto é escolhido. Deixe em branco para gerá-la com o código do cliente e o centro de custo.',
  ],
  invoicedReferenceWarning: [
    'This project already has invoices. Issued invoices keep the reference they were issued with; new drafts use the new one.',
    'Este proyecto ya tiene facturas. Las facturas emitidas conservan la referencia con la que se emitieron; los borradores nuevos usan la nueva.',
    'Este projeto já tem faturas. As faturas emitidas mantêm a referência com que foram emitidas; os novos rascunhos usam a nova.',
  ],
  poLabel: ['PO number (this project)', 'Número de PO (este proyecto)', 'Número de PO (este projeto)'],
  poHint: [
    "Printed on this project's invoices. Leave blank to use the client's default PO, if any.",
    'Se imprime en las facturas de este proyecto. Déjalo vacío para usar el PO por defecto del cliente, si existe.',
    'Impresso nas faturas deste projeto. Deixe em branco para usar o PO padrão do cliente, se houver.',
  ],
  siteLocation: ['Site / location', 'Planta / ubicación', 'Planta / local'],
  siteLocationHint: [
    'City or plant where the work happens.',
    'Ciudad o planta donde se trabaja.',
    'Cidade ou planta onde o trabalho acontece.',
  ],
  timezone: ['Site time zone', 'Zona horaria de la planta', 'Fuso horário do local'],
  projectManager: ['Project manager', 'Jefe de proyecto', 'Gerente de projeto'],
  unassigned: ['Not assigned', 'Sin asignar', 'Não atribuído'],
  startDate: ['Start date', 'Fecha de inicio', 'Data de início'],
  startDateHint: [
    'Blank = today in the site time zone.',
    'Vacío = hoy en la zona horaria de la planta.',
    'Em branco = hoje no fuso horário do local.',
  ],
  workers: ['Workers', 'Trabajadores', 'Trabalhadores'],
  moreSettings: ['More settings', 'Más ajustes', 'Mais configurações'],
  moreSettingsHint: [
    'End date, billing model, expected hours, budgets, site contact and reporting rules',
    'Fecha de fin, modelo de facturación, horas previstas, presupuestos, contacto en planta y reglas de informes',
    'Data de término, modelo de faturamento, horas previstas, orçamentos, contato no local e regras de relatórios',
  ],
  expectedHours: [
    'Expected hours per day (optional)',
    'Horas previstas por día (opcional)',
    'Horas previstas por dia (opcional)',
  ],
  expectedHint: [
    'Leave blank when there is no expectation. Time screens then show no expected or difference values.',
    'Déjalo vacío si no hay una previsión. Las pantallas de horas no mostrarán valores previstos ni diferencias.',
    'Deixe em branco se não houver previsão. As telas de horas não mostrarão valores previstos nem diferenças.',
  ],
  editIdentityNote: [
    'Client, currency, lifecycle status and close date stay read-only. Issued invoices keep the reference and PO they were issued with.',
    'El cliente, la moneda, el estado y la fecha de cierre no se pueden editar aquí. Las facturas emitidas conservan la referencia y el PO con los que se emitieron.',
    'Cliente, moeda, status e data de encerramento não podem ser editados aqui. As faturas emitidas mantêm a referência e o PO com que foram emitidas.',
  ],
  noExpectation: ['No expected hours', 'Sin horas previstas', 'Sem horas previstas'],
  weekdayRule: [
    'The project schedule sets {hours} for this weekday from {date} ({zone}).',
    'El horario del proyecto establece {hours} para este día de la semana desde el {date} ({zone}).',
    'O horário do projeto estabelece {hours} para este dia da semana desde {date} ({zone}).',
  ],
  noWeekdayAssignments: [
    'No published assignments for this weekday are visible here.',
    'Aquí no hay asignaciones publicadas visibles para este día de la semana.',
    'Não há atribuições publicadas visíveis aqui para este dia da semana.',
  ],
  create: ['Create project', 'Crear proyecto', 'Criar projeto'],
  saving: ['Saving…', 'Guardando…', 'Salvando…'],
  reviewErrors: [
    'Please correct {count} field(s):',
    'Corrige {count} campo(s):',
    'Corrija {count} campo(s):',
  ],
  searchProjects: ['Search projects', 'Buscar proyectos', 'Buscar projetos'],
  searchProjectsHint: [
    'Reference, name, client, site or PO',
    'Referencia, nombre, cliente, planta o PO',
    'Referência, nome, cliente, planta ou PO',
  ],
  newProject: ['New project', 'Nuevo proyecto', 'Novo projeto'],
  newClient: ['New client', 'Nuevo cliente', 'Novo cliente'],
  clients: ['Clients', 'Clientes', 'Clientes'],
  showArchived: ['Show archived', 'Mostrar archivados', 'Mostrar arquivados'],
  hideArchived: ['Hide archived', 'Ocultar archivados', 'Ocultar arquivados'],
  noProjects: ['No projects yet.', 'Todavía no hay proyectos.', 'Ainda não há projetos.'],
  noMatches: [
    'No project matches this search.',
    'Ningún proyecto coincide con la búsqueda.',
    'Nenhum projeto corresponde à busca.',
  ],
  projectCount: ['{count} projects', '{count} proyectos', '{count} projetos'],
  open: ['Open', 'Abrir', 'Abrir'],
  rowActions: ['Close, archive or delete', 'Cerrar, archivar o eliminar', 'Encerrar, arquivar ou excluir'],
  moreTools: ['More tools', 'Más herramientas', 'Mais ferramentas'],
  moreToolsHint: [
    'Calendar, assignments, milestones, schedules and contacts',
    'Calendario, asignaciones, hitos, horarios y contactos',
    'Calendário, atribuições, marcos, horários e contatos',
  ],
  closeForm: ['Close', 'Cerrar', 'Fechar'],
  // Lifecycle: reactivate / close date (B5)
  reactivateProject: ['Reactivate project', 'Reactivar proyecto', 'Reativar projeto'],
  reactivateHint: [
    'Back to Active: people can log hours and expenses again.',
    'Vuelve a Activo: se pueden registrar horas y gastos otra vez.',
    'Volta para Ativo: é possível lançar horas e despesas de novo.',
  ],
  reactivateReason: [
    'Why reactivate? (optional)',
    '¿Por qué reactivar? (opcional)',
    'Por que reativar? (opcional)',
  ],
  closeDate: ['Close date', 'Fecha de cierre', 'Data de encerramento'],
  // Plan 04-invoicing.md section 2: the save skipped the invoice part (no company in the currency).
  ratesSavedInvoicePending: [
    'Rates are saved. Invoices need a company in {currency}.',
    'Tarifas guardadas. Para facturar falta una empresa en {currency}.',
    'Tarifas salvas. Para faturar falta uma empresa em {currency}.',
  ],
  addCurrencyToCompany: [
    'Add {currency} to {company}',
    'Añadir {currency} a {company}',
    'Adicionar {currency} a {company}',
  ],
  chooseCompany: ['Choose the company', 'Elegir la empresa', 'Escolher a empresa'],
  issuerOnlyForInvoices: [
    'You can still continue and set each person’s rates and pay now; the issuer is only needed to save the invoice setup.',
    'Puedes continuar y fijar ya las tarifas y el pago de cada persona; el emisor solo hace falta para guardar la configuración de facturas.',
    'Você pode continuar e definir já as tarifas e o pagamento de cada pessoa; o emissor só é necessário para salvar a configuração de faturas.',
  ],
  roundPrompt: ['Round up unbilled hours on this project?', '¿Redondear las horas pendientes de facturar de este proyecto?', 'Arredondar as horas ainda não faturadas neste projeto?'],
  roundPromptBody: [
    'From the work date you select, each invoice hours line rounds up after the hours are added together. Issued invoices keep their original amounts.',
    'Desde la fecha de trabajo que elijas, las horas de cada línea de factura se suman y después se redondean hacia arriba. Las facturas emitidas conservan sus importes.',
    'A partir da data de trabalho escolhida, as horas de cada linha da fatura são somadas e depois arredondadas para cima. As faturas emitidas mantêm os valores originais.',
  ],
  roundPromptFrom: ['Work date from', 'Fecha de trabajo desde', 'Data de trabalho inicial'],
  roundPromptYes: ['Yes, round up', 'Sí, redondear', 'Sim, arredondar'],
  roundPromptNo: ['Not now', 'Ahora no', 'Agora não'],
  roundHoursUp: [
    'Round hours up on invoices',
    'Redondear horas hacia arriba en las facturas',
    'Arredondar horas para cima nas faturas',
  ],
  roundHoursUpHint: [
    'Each hours row on the client invoice (per person and hour type) is billed in full hours: 32:57 becomes 33 h.',
    'Cada fila de horas de la factura al cliente (por persona y tipo de hora) se factura en horas completas: 32:57 pasa a 33 h.',
    'Cada linha de horas da fatura ao cliente (por pessoa e tipo de hora) é faturada em horas completas: 32:57 vira 33 h.',
  ],
  // Plan 12 §4.6 (R1): pay side of the rounding switch, default off.
  roundPay: [
    'Also round up the hours you pay',
    'Redondear hacia arriba también las horas que pagas',
    'Arredondar para cima também as horas que você paga',
  ],
  roundPayHelp: [
    'Each line of the pay statement goes up to the next full hour. Leave off to pay exact time.',
    'Cada línea del resumen de pago sube a la hora completa siguiente. Déjalo desactivado para pagar el tiempo exacto.',
    'Cada linha do resumo de pagamento sobe para a hora completa seguinte. Deixe desligado para pagar o tempo exato.',
  ],
  // Archived documents (B8)
  archivedDocuments: ['Archived documents', 'Documentos archivados', 'Documentos arquivados'],
  archivedDocumentsEmpty: [
    'No archived documents.',
    'No hay documentos archivados.',
    'Não há documentos arquivados.',
  ],
  archivedOn: ['Archived {date} by {name}', 'Archivado el {date} por {name}', 'Arquivado em {date} por {name}'],
  restoreDocument: ['Restore document', 'Restaurar documento', 'Restaurar documento'],
  restoreReason: ['Why restore? (optional)', '¿Por qué restaurar? (opcional)', 'Por que restaurar? (opcional)'],
  // Permanent deletion
  dangerTitle: ['Delete permanently', 'Eliminar definitivamente', 'Excluir definitivamente'],
  dangerProjectBody: [
    'Removes this project and everything recorded in it: time, expenses, reports, invoices, payments and files. This cannot be undone. Archive it instead if you may need the history.',
    'Elimina este proyecto y todo lo registrado en él: horas, gastos, informes, facturas, pagos y archivos. No se puede deshacer. Archívalo si puedes necesitar el historial.',
    'Remove este projeto e tudo o que foi registrado nele: horas, despesas, relatórios, faturas, pagamentos e arquivos. Não pode ser desfeito. Arquive-o se puder precisar do histórico.',
  ],
  dangerClientBody: [
    'Removes this client, all its projects and everything recorded in them. This cannot be undone.',
    'Elimina este cliente, todos sus proyectos y todo lo registrado en ellos. No se puede deshacer.',
    'Remove este cliente, todos os seus projetos e tudo o que foi registrado neles. Não pode ser desfeito.',
  ],
  deleteProjectButton: [
    'Delete project permanently',
    'Eliminar proyecto definitivamente',
    'Excluir projeto definitivamente',
  ],
  deleteClientButton: [
    'Delete client permanently',
    'Eliminar cliente definitivamente',
    'Excluir cliente definitivamente',
  ],
  dialogTitle: [
    'Delete {label} permanently?',
    '¿Eliminar {label} definitivamente?',
    'Excluir {label} definitivamente?',
  ],
  willDelete: ['This will delete:', 'Se eliminará:', 'Será excluído:'],
  nothingElse: [
    'No other records are linked.',
    'No hay otros registros vinculados.',
    'Não há outros registros vinculados.',
  ],
  financeWarning: [
    'Issued invoices and payments are deleted too. Copies already sent to clients or accountants are not affected.',
    'También se eliminan las facturas emitidas y los pagos. Las copias ya enviadas a clientes o contables no se ven afectadas.',
    'Faturas emitidas e pagamentos também são excluídos. Cópias já enviadas a clientes ou contadores não são afetadas.',
  ],
  auditNote: [
    'The audit log keeps a record of who deleted it and when.',
    'El registro de auditoría guarda quién lo eliminó y cuándo.',
    'O registro de auditoria guarda quem excluiu e quando.',
  ],
  typeToConfirm: [
    'Type {reference} to confirm',
    'Escribe {reference} para confirmar',
    'Digite {reference} para confirmar',
  ],
  cancel: ['Cancel', 'Cancelar', 'Cancelar'],
  confirmDelete: ['Delete permanently', 'Eliminar definitivamente', 'Excluir definitivamente'],
  deleting: ['Deleting…', 'Eliminando…', 'Excluindo…'],
  loadingCounts: ['Counting records…', 'Contando registros…', 'Contando registros…'],
  countsFailed: [
    'Could not count the linked records. Close and try again.',
    'No se pudieron contar los registros vinculados. Cierra e inténtalo de nuevo.',
    'Não foi possível contar os registros vinculados. Feche e tente novamente.',
  ],
  count_projects: ['Projects', 'Proyectos', 'Projetos'],
  count_timeEntries: ['Time entries', 'Registros de horas', 'Registros de horas'],
  count_expenses: ['Expenses', 'Gastos', 'Despesas'],
  count_dailyReports: ['Daily reports', 'Informes diarios', 'Relatórios diários'],
  count_technicalReports: ['Technical reports', 'Informes técnicos', 'Relatórios técnicos'],
  count_periodReports: ['Period reports', 'Informes de periodo', 'Relatórios de período'],
  count_invoices: ['Invoices', 'Facturas', 'Faturas'],
  count_payments: ['Payment records', 'Registros de pago', 'Registros de pagamento'],
  count_documents: ['Documents', 'Documentos', 'Documentos'],
  count_files: ['Stored files', 'Archivos guardados', 'Arquivos armazenados'],
  count_assignments: ['Worker assignments', 'Asignaciones de trabajadores', 'Atribuições de trabalhadores'],
  count_planning: ['Planning entries', 'Entradas de planificación', 'Entradas de planejamento'],
  count_milestones: ['Milestones', 'Hitos', 'Marcos'],
  count_contacts: ['Client contacts', 'Contactos del cliente', 'Contatos do cliente'],
  count_totalRows: [
    'Database records in total',
    'Registros de base de datos en total',
    'Registros de banco de dados no total',
  ],
  // Clients
  clientCode: ['Client code', 'Código del cliente', 'Código do cliente'],
  clientCodeHint: [
    'Short code used in project references, for example IMPC. Changing it does not rename existing projects.',
    'Código corto usado en las referencias de proyecto, por ejemplo IMPC. Cambiarlo no renombra los proyectos existentes.',
    'Código curto usado nas referências de projeto, por exemplo IMPC. Alterá-lo não renomeia os projetos existentes.',
  ],
  clientPo: ['Default PO (optional)', 'PO por defecto (opcional)', 'PO padrão (opcional)'],
  clientPoHint: [
    'Used on invoices only when a project has no PO of its own.',
    'Se usa en las facturas solo cuando un proyecto no tiene su propio PO.',
    'Usado nas faturas somente quando um projeto não tem PO próprio.',
  ],
  clientTimezone: ['Client time zone', 'Zona horaria del cliente', 'Fuso horário do cliente'],
} satisfies Record<string, CopyValue>;

export type ProjectCopyKey = keyof typeof copy;

export function projectCopy(
  locale: string | undefined,
  key: ProjectCopyKey,
  params: Record<string, string | number> = {},
): string {
  const index = locale?.startsWith('es') ? 1 : locale?.startsWith('pt') ? 2 : 0;
  let value: string = copy[key]?.[index] ?? copy[key]?.[0] ?? key;
  for (const [name, replacement] of Object.entries(params))
    value = value.replaceAll(`{${name}}`, String(replacement));
  return value;
}

/** Client-side preview of the reference the server will build (without suffix). */
export function previewProjectReference(
  clientCode: string | null | undefined,
  clientNumber: string | null | undefined,
  costCenter: string,
): string {
  const part = (value: string) =>
    value
      .normalize('NFKC')
      .trim()
      .replace(/\s*[-–—_/·|,;:]+\s*/gu, '-')
      .replace(/\s+/gu, '-')
      .replace(/[^\p{L}\p{N}.-]/gu, '')
      .replace(/-{2,}/gu, '-')
      .replace(/^-+|-+$/gu, '');
  const code = part(clientCode ?? '');
  const digits = /(\d+)$/u.exec(costCenter.trim())?.[1];
  if (!code && digits && clientNumber) return `${clientNumber}-P-${digits.padStart(3, '0')}`;
  const prefix = code || part(clientNumber ?? '') || 'P';
  const center = part(costCenter) || 'P';
  return `${prefix}-${center}`.slice(0, 100).replace(/-+$/u, '');
}

/** "IMPC-001 · BBS Mexico" — how a project is shown wherever it is picked. */
export function projectPickLabel(project: {
  project_number?: unknown;
  name?: unknown;
}): string {
  const reference = String(project.project_number ?? '').trim();
  const name = String(project.name ?? '').trim();
  return reference && name ? `${reference} · ${name}` : reference || name;
}
