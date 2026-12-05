import { termsText } from './client-worker-terms-copy';
import { extrasText } from './assignment-extras-copy';
import { projectOvertimeText } from './project-overtime-copy';
import { hoursTaxText } from './hours-tax-copy';
import { expenseInvoiceText } from './expense-invoice-copy';
import { quickInvoiceText } from './billing-quick-invoice-copy';
import { contactsText } from './client-contacts-copy';
import { timeOwnerControlsText } from './time-owner-controls-copy';
import { invoiceActionsText } from './invoice-actions-copy';
import { moneyText } from './money-copy';
import { clientOfficesText } from './client-offices-copy';
import { portalText, type PortalLocale } from '../portal-i18n';
import { approvalQueueText, type ApprovalQueueCopyKey } from './sections/approval-queue-copy';
import { supplierCopy, supplierDraftCopy } from '../../routes/app/supplier/copy';
import { workerMessageText, type WorkerMessageCopyKey } from '@ja/domain';
import { backOfficeText, type BackOfficeCopyKey } from './back-office-copy';
import { workerMessagesText, type WorkerMessagesCopyKey } from './worker-messages-copy';

/**
 * `{{c:module.key}}` (plan 12, section 7): a label from a tuple copy module, so a help text
 * always shows the same words as the button. Only the modules listed here resolve.
 */
function copyLookup<K extends string>(lookup: (locale: PortalLocale, key: K) => string) {
  return (locale: PortalLocale, key: string) => lookup(locale, key as K);
}

const copyModules: Record<string, (locale: PortalLocale, key: string) => string> = {
  terms: copyLookup(termsText),
  extras: copyLookup(extrasText),
  ot: copyLookup(projectOvertimeText),
  tax: copyLookup(hoursTaxText),
  placement: copyLookup(expenseInvoiceText),
  quick: copyLookup(quickInvoiceText),
  contacts: copyLookup(contactsText),
  time: copyLookup(timeOwnerControlsText),
  invoice: copyLookup(invoiceActionsText),
  money: copyLookup(moneyText),
  offices: copyLookup(clientOfficesText),
  backOffice: (locale, key) => backOfficeText(locale, key as BackOfficeCopyKey),
  workerMessages: (locale, key) => workerMessagesText(locale, key as WorkerMessagesCopyKey),
  workerMessage: (locale, key) => workerMessageText(locale, key as WorkerMessageCopyKey),
};

function copyLabel(locale: PortalLocale, token: string): string {
  const [module, key] = token.split('.', 2);
  const text = module && key ? copyModules[module]?.(locale, key) : undefined;
  if (!text) throw new Error(`Unknown help label {{c:${token}}}`);
  return text;
}

/** A supplier page label as the coordinator sees it ("{count}" shown as N). */
function supplierLabel(locale: PortalLocale, key: string): string {
  const pick = (table: Record<string, unknown>) =>
    typeof table[key] === 'string' ? (table[key] as string) : undefined;
  const text =
    pick(supplierCopy[locale] as Record<string, unknown>) ??
    pick(supplierDraftCopy[locale] as Record<string, unknown>) ??
    key;
  return text.replace(/\s*\(\{count\}\)/u, '').replaceAll('{count}', 'N');
}
type Topic = { id: string; title: string; body: string; route: string };
const topics: Record<
  string,
  {
    roles: string[];
    /** A finance_admin sees the topic only as the back office (R5, plan 10 section 2). */
    financeNeedsBackOffice?: true;
    route: string;
    en: [string, string];
    es: [string, string];
    pt: [string, string];
  }
> = {
  navigation: {
    roles: [
      'owner_admin',
      'finance_admin',
      'project_manager',
      'worker',
      'auditor_read_only',
      'chief',
      'supplier_coordinator',
      'external_technician',
    ],
    // The app root resolves the active role/profile before showing its landing workspace.
    route: '',
    en: [
      'Find sections, tasks and records',
      'Use {{Search}} (Ctrl/⌘ K) to find a section by its name in English, Spanish or Portuguese, a task your account can do, or (when your account can search records) a project, client or person. Choosing a result only opens the page or form; nothing is saved, sent or approved until you do it there. The destination checks your access again. Supplier coordinators manage their team under {{My team}}.',
    ],
    es: [
      'Buscar secciones, tareas y registros',
      'Usa {{Search}} (Ctrl/⌘ K) para encontrar una sección por su nombre en inglés, español o portugués, una tarea que tu cuenta puede hacer o (si tu cuenta puede buscar registros) un proyecto, cliente o persona. Elegir un resultado solo abre la página o el formulario; no se guarda, envía ni aprueba nada hasta que lo hagas allí. El destino vuelve a comprobar tu acceso. Los coordinadores de proveedor gestionan su equipo en {{My team}}.',
    ],
    pt: [
      'Encontrar seções, tarefas e registros',
      'Use {{Search}} (Ctrl/⌘ K) para encontrar uma seção pelo nome em inglês, espanhol ou português, uma tarefa que sua conta pode fazer ou (se sua conta puder buscar registros) um projeto, cliente ou pessoa. Escolher um resultado só abre a página ou o formulário; nada é salvo, enviado ou aprovado até você fazer isso lá. O destino verifica seu acesso novamente. Coordenadores de fornecedor gerenciam a equipe em {{My team}}.',
    ],
  },
  time: {
    roles: ['worker', 'project_manager', 'owner_admin'],
    route: 'time',
    en: [
      'Record and submit time',
      'Choose Log time, the assigned project and the actual date and hours. Save draft lets you check or edit it. Submit sends the record to the project reviewer; it does not approve or pay it. Open the record to inspect its history.',
    ],
    es: [
      'Registrar y enviar horas',
      'En {{Log time}} elige el proyecto asignado y la fecha y horas reales. {{Save draft}} guarda un borrador editable. {{Submit}} lo envía al responsable del proyecto; no lo aprueba ni lo paga. Abre el registro para consultar su historial.',
    ],
    pt: [
      'Registrar e enviar horas',
      'Em {{Log time}} selecione o projeto atribuído, a data e as horas reais. {{Save draft}} salva um rascunho editável. {{Submit}} envia ao responsável do projeto; não aprova nem paga. Abra o registro para consultar o histórico.',
    ],
  },
  expenses: {
    roles: ['worker', 'project_manager', 'owner_admin', 'finance_admin'],
    route: 'expenses',
    en: [
      'Expenses and reimbursement',
      'Record expense saves the receipt, vendor, date, currency, amount and who paid. Submit sends it for operational approval. Approved means the expense was accepted, not that the worker was repaid. Finance records the repayment date, amount and reference in Worker reimbursement queue.',
    ],
    es: [
      'Gastos y reembolsos',
      '{{Record expense}} guarda el recibo, proveedor, fecha, moneda, importe y quién pagó. {{Submit}} lo envía a aprobación operativa. {{Approved}} significa aceptado, no reembolsado. Finanzas registra fecha, importe y referencia del pago al trabajador en {{Worker reimbursement queue}}.',
    ],
    pt: [
      'Despesas e reembolsos',
      '{{Record expense}} salva comprovante, fornecedor, data, moeda, valor e pagador. {{Submit}} envia para aprovação operacional. {{Approved}} significa aceito, não reembolsado. Finanças registra data, valor e referência do pagamento em {{Worker reimbursement queue}}.',
    ],
  },
  pay: {
    roles: ['worker', 'project_manager'],
    route: 'pay',
    en: [
      'Your hours and payment dates',
      '{{My Pay}} shows your own hours and their approval, your expense refunds, and for each pay period whether it is scheduled or paid and on which day. Your hourly rate is private. The owner sends your pay statement separately.',
    ],
    es: [
      'Tus horas y fechas de pago',
      '{{My Pay}} muestra tus propias horas y su aprobación, tus reembolsos de gastos y, para cada periodo de pago, si está programado o pagado y en qué día. Tu tarifa por hora es privada. El propietario te envía la liquidación por separado.',
    ],
    pt: [
      'Suas horas e datas de pagamento',
      '{{My Pay}} mostra as suas horas e a aprovação delas, os reembolsos das suas despesas e, para cada período de pagamento, se está programado ou pago e em que dia. Sua tarifa por hora é privada. O proprietário envia seu demonstrativo separadamente.',
    ],
  },
  reports: {
    roles: ['worker', 'project_manager', 'owner_admin'],
    route: 'reports',
    en: [
      'Daily, technical and customer reports',
      'Daily records completed work, blockers and next steps. Technical / PLC records the problem, diagnosis, change, validation and backup evidence, with its author. Save and submit your report. Client Sign-off is a separate reviewed period of approved hours and activities for customer acceptance; Finance prepares its file and the customer signs it.',
    ],
    es: [
      'Informes diarios, técnicos y del cliente',
      '{{Daily}} recoge trabajo realizado, bloqueos y próximos pasos. {{Technical / PLC}} registra problema, diagnóstico, cambio, validación y copias de seguridad, con su autor. Guarda y envía tu informe. {{Client Sign-off}} es un periodo revisado de horas aprobadas y actividades para la conformidad del cliente: Finanzas prepara el archivo y el cliente firma.',
    ],
    pt: [
      'Relatórios diários, técnicos e do cliente',
      '{{Daily}} registra trabalho, impedimentos e próximos passos. {{Technical / PLC}} registra problema, diagnóstico, alteração, validação e cópias de segurança, com o autor. Salve e envie seu relatório. {{Client Sign-off}} reúne horas aprovadas e atividades do período: Finanças prepara o arquivo e o cliente assina.',
    ],
  },
  approvals: {
    roles: ['project_manager', 'owner_admin', 'finance_admin'],
    route: 'approvals',
    en: [
      'What the Project Manager reviews',
      'The Project Manager coordinates assigned projects, plans the team, checks submitted hours, receipts and reports, and approves or requests changes. {{Approvals}} lists only what is waiting: hours and expenses grouped by person and week, oldest week first, and reports one by one. Use {{q:approveWeek}}, {{q:approveAllVisible}} or {{q:sendBack}}; the person sees your note and can fix and resubmit. What is approved but not invoiced yet is under {{q:approvedOpen}}. Finance does not approve hours; it checks approved records for billing. {{Project approvals}} reviews project milestones.',
    ],
    es: [
      'Qué revisa el {{Project manager}}',
      'El {{Project manager}} coordina proyectos asignados, planifica el equipo, revisa horas, recibos e informes enviados y aprueba o solicita cambios. {{Approvals}} muestra solo lo pendiente: horas y gastos agrupados por persona y semana, la semana más antigua primero, e informes uno a uno. Usa {{q:approveWeek}}, {{q:approveAllVisible}} o {{q:sendBack}}; la persona ve tu nota y puede corregir y reenviar. Lo aprobado aún sin facturar está en {{q:approvedOpen}}. Finanzas no aprueba horas; revisa lo aprobado para facturar. {{Project approvals}} revisa hitos del proyecto.',
    ],
    pt: [
      'O que o {{Project manager}} revisa',
      'O {{Project manager}} coordena projetos atribuídos, planeja a equipe, revisa horas, comprovantes e relatórios enviados e aprova ou solicita correções. {{Approvals}} mostra só o que está pendente: horas e despesas agrupadas por pessoa e semana, a semana mais antiga primeiro, e relatórios um a um. Use {{q:approveWeek}}, {{q:approveAllVisible}} ou {{q:sendBack}}; a pessoa vê sua nota e pode corrigir e reenviar. O que foi aprovado e ainda não faturado está em {{q:approvedOpen}}. Finanças não aprova horas; confere os registros aprovados para faturar. {{Project approvals}} revisa marcos.',
    ],
  },
  projects: {
    roles: ['owner_admin', 'project_manager', 'finance_admin'],
    route: 'projects',
    en: [
      'Clients, projects and access',
      'Create the client with its billing identity, then create its project. Team assigns people for specific dates; Planning schedules expected work. A schedule never creates actual hours. Edit or end an assignment when access changes, keeping its history.',
    ],
    es: [
      'Clientes, proyectos y acceso',
      'Crea el cliente con sus datos de facturación y después su proyecto. {{Team}} asigna personas para fechas concretas; {{Planning}} programa trabajo previsto. La planificación nunca crea horas reales. Edita o finaliza asignaciones para cambiar acceso conservando su historial.',
    ],
    pt: [
      'Clientes, projetos e acesso',
      'Crie o cliente com os dados de cobrança e depois o projeto. {{Team}} atribui pessoas por datas; {{Planning}} programa o trabalho previsto. O planejamento nunca cria horas reais. Edite ou encerre atribuições para alterar o acesso preservando o histórico.',
    ],
  },
  economics: {
    roles: ['owner_admin'],
    route: 'finance?view=economic',
    en: [
      'Economics and expected worker payment',
      '{{c:money.detailed}} compares invoiced revenue with direct labor and expense costs. Source records opens the contributing entries. Compensation settlements groups approved worker compensation for a period. Expected worker payment is a planned amount or date, not proof of payment. Finalize only after reviewing the source hours and rules; record the actual payment separately.',
    ],
    es: [
      'Economía y pago previsto al trabajador',
      '{{c:money.detailed}} compara ingresos facturados con costes directos de personal y gastos. {{Source records}} muestra los registros que los forman. {{Compensation settlements}} agrupa compensación aprobada por periodo. {{Expected worker payment}} es una previsión, no un pago realizado. Finaliza tras revisar horas y reglas; registra el pago real por separado.',
    ],
    pt: [
      'Economia e pagamento previsto',
      '{{c:money.detailed}} compara receita faturada com custos diretos de pessoal e despesas. {{Source records}} mostra os registros de origem. {{Compensation settlements}} agrupa remuneração aprovada por período. {{Expected worker payment}} é uma previsão, não um pagamento realizado. Finalize após revisar horas e regras; registre o pagamento real separadamente.',
    ],
  },
  financialSettlement: {
    roles: ['finance_admin'],
    route: 'finance?view=economic',
    en: [
      'Review obligations and payment evidence',
      'Inspect the permitted source records and selected compensation period. Verify the approved inputs, review state, expected payment date and recorded payment evidence separately. Follow the Owner-approved process for corrections and restricted setup inputs.',
    ],
    es: [
      'Revisar obligaciones y justificantes de pago',
      'Inspecciona los registros permitidos y el periodo seleccionado. Verifica por separado los datos aprobados, el estado, la fecha prevista y los justificantes de pago. Sigue el procedimiento aprobado por el Owner para correcciones y configuración restringida.',
    ],
    pt: [
      'Revisar obrigações e comprovantes de pagamento',
      'Inspecione os registros permitidos e o período selecionado. Verifique separadamente os dados aprovados, o status, a data prevista e os comprovantes de pagamento. Siga o procedimento aprovado pelo Owner para correções e configuração restrita.',
    ],
  },
  billing: {
    roles: ['owner_admin', 'finance_admin'],
    route: 'billing',
    en: [
      'Prepare, review and issue an invoice',
      'Choose selected records for an eligible subset, or Whole period or milestone for the complete configured period; whole-period totals always describe that full period, never a selected subset. Worker, Show and Record type filters change visibility only. Select visible records adds visible eligible rows; Clear selection explicitly removes the selection. Check visible/selected counts and selected records outside these filters. The whole-period composer has three stages, all 12 details and nine direct shortcuts. Edit selected stream settings returns to this sheet and revalidates sources; a newly reserved source is removed and linked to its draft. If revalidation cannot be confirmed, no invoice draft was created or issued; check the period and selected records before continuing. An empty selection refreshes period readiness without a record preview. Tax is read-only in the current editor: choose Edit selected stream settings → New effective-dated conditions and select a successor tax profile for the applicable dates. Cadence and commercial changes also use effective-dated successors. A blank optional recipient or missing tax profile does not block a draft; without a profile the draft adds no tax. Saving a draft does not issue or send it; wait until a queued/running document is Ready before use. Review the invoice and PDF, then approve, issue and send only through their explicit controls. Issued invoices keep their historical values; use void or credit/adjustment to correct them.',
    ],
    es: [
      'Preparar, revisar y emitir una factura',
      'Elige registros seleccionados para una parte elegible o Período completo o hito para todo el período configurado; sus totales siempre describen el período entero, nunca una selección parcial. Los filtros Trabajador, Mostrar y Tipo de registro solo cambian lo visible. Seleccionar registros visibles añade filas elegibles visibles; Quitar selección elimina expresamente la selección. Comprueba los recuentos visibles/seleccionados y los registros seleccionados fuera de estos filtros. El flujo de período completo tiene tres etapas, 12 detalles y nueve accesos directos. Editar ajustes del flujo seleccionado vuelve a esta hoja y revalida los registros; si una fuente queda reservada, se quita de la selección y se enlaza a su borrador. Si no se puede confirmar la revalidación, no se creó ni emitió ningún borrador; revisa el período y los registros seleccionados antes de continuar. Una selección vacía actualiza la disponibilidad del período sin vista previa de registros. El perfil fiscal es de solo lectura: elige Editar ajustes del flujo seleccionado → Nuevas condiciones con fecha de vigencia y selecciona un perfil sucesor para las fechas aplicables. La frecuencia y las condiciones comerciales también usan sucesores con fecha de vigencia. Un destinatario opcional vacío o la ausencia de perfil fiscal no bloquean un borrador; sin perfil no se añade impuesto. Guardar el borrador no lo emite ni lo envía; espera a que el documento en cola o en proceso indique Listo. Revisa la factura y el PDF, y luego aprueba, emite y envía solo mediante sus controles explícitos. Las facturas emitidas conservan su histórico; se corrigen mediante anulación o abono/ajuste.',
    ],
    pt: [
      'Preparar, revisar e emitir uma fatura',
      'Escolha registros selecionados para uma parte elegível ou Período completo ou marco para todo o período configurado; os totais sempre descrevem o período inteiro, nunca uma seleção parcial. Os filtros Trabalhador, Mostrar e Tipo de registro alteram somente a visibilidade. Selecionar registros visíveis adiciona linhas elegíveis visíveis; Limpar seleção remove a seleção expressamente. Confira as quantidades visíveis/selecionadas e os registros selecionados fora destes filtros. O fluxo de período completo tem três etapas, 12 detalhes e nove atalhos diretos. Editar configurações do fluxo selecionado retorna a esta tela e revalida os registros; se uma fonte ficar reservada, ela é removida da seleção e vinculada ao rascunho correspondente. Se não for possível confirmar a revalidação, nenhum rascunho foi criado ou emitido; confira o período e os registros selecionados antes de continuar. Uma seleção vazia atualiza a prontidão do período sem prévia de registros. O perfil fiscal é somente leitura: escolha Editar configurações do fluxo selecionado → Novas condições com data de vigência e selecione um perfil sucessor para as datas aplicáveis. Frequência e condições comerciais também usam sucessores com data de vigência. Destinatário opcional em branco ou ausência de perfil fiscal não bloqueiam um rascunho; sem perfil, nenhum imposto é adicionado. Salvar o rascunho não o emite nem envia; aguarde o documento na fila ou em processamento indicar Pronto. Revise a fatura e o PDF; depois aprove, emita e envie somente por controles explícitos. Faturas emitidas preservam o histórico; corrija por anulação ou crédito/ajuste.',
    ],
  },
  cash: {
    roles: ['owner_admin', 'finance_admin'],
    route: 'ledger',
    en: [
      'Collections, ledger and cash calendar',
      'Collections / Ledger links each issued invoice to receipts and its outstanding balance. Record each full or partial receipt with its date and reference. Cash calendar groups planned receipts and payments by date. Planned cash is separate from money actually received or paid.',
    ],
    es: [
      'Cobros, libro mayor y calendario de caja',
      '{{Collections / Ledger}} vincula cada factura emitida con cobros y saldo pendiente. Registra cobros completos o parciales con fecha y referencia. {{Cash calendar}} agrupa cobros y pagos previstos por fecha. Las previsiones están separadas del dinero realmente recibido o pagado.',
    ],
    pt: [
      'Recebimentos, livro-razão e calendário de caixa',
      '{{Collections / Ledger}} vincula cada fatura emitida aos recebimentos e saldo em aberto. Registre recebimentos totais ou parciais com data e referência. {{Cash calendar}} agrupa previsões por data, separadas do dinheiro efetivamente recebido ou pago.',
    ],
  },
  accounting: {
    roles: ['owner_admin', 'finance_admin'],
    route: 'accounting',
    en: [
      'Generate and finalize a monthly pack',
      'Generate pack assembles invoices, collections, labor costs and expenses for the chosen period in PDF and spreadsheets. Queued means automatic processing is pending; Ready enables download, and Failed offers retry. Finalize freezes the reviewed figures as a historical version. Later corrections require a new version.',
    ],
    es: [
      'Generar y finalizar el paquete mensual',
      '{{Generate pack}} reúne facturas, cobros, costes de personal y gastos del periodo en PDF y hojas de cálculo. {{Queued}} indica procesamiento pendiente; {{Ready}} permite descargar y {{Failed}} reintentar. {{Finalize}} fija las cifras revisadas como versión histórica. Las correcciones posteriores requieren otra versión.',
    ],
    pt: [
      'Gerar e finalizar o pacote mensal',
      '{{Generate pack}} reúne faturas, recebimentos, custos de pessoal e despesas em PDF e planilhas. {{Queued}} indica processamento pendente; {{Ready}} permite baixar e {{Failed}} tentar novamente. {{Finalize}} fixa os valores revisados como versão histórica. Correções posteriores exigem outra versão.',
    ],
  },
  supplier: {
    roles: ['supplier_coordinator', 'external_technician', 'owner_admin'],
    route: 'supplier/report',
    en: [
      'Supplier access and operational report',
      'The {{Owner}} authorizes a supplier and its coordinator for a project and a date range, and only the {{Owner}} approves supplier hours; the coordinator can send submitted hours back to his technician with a note. {{Operational report}} lists the hours and reports of the authorized projects; it contains no pay, rates or financial results. External accounts cannot open My Pay or worker statements.',
    ],
    es: [
      'Acceso de proveedor e informe operativo',
      'El {{Owner}} autoriza al proveedor y a su coordinador para un proyecto y unas fechas, y solo el {{Owner}} aprueba las horas de proveedor; el coordinador puede devolver a su técnico las horas enviadas, con una nota. {{Operational report}} muestra las horas e informes de los proyectos autorizados; no contiene pagos, tarifas ni resultados financieros. Las cuentas externas no pueden abrir {{My Pay}} ni extractos.',
    ],
    pt: [
      'Acesso de fornecedor e relatório operacional',
      'O {{Owner}} autoriza o fornecedor e seu coordenador por projeto e datas, e somente o {{Owner}} aprova as horas de fornecedor; o coordenador pode devolver ao seu técnico as horas enviadas, com uma nota. {{Operational report}} mostra as horas e os relatórios dos projetos autorizados; não contém pagamentos, tarifas ou resultados financeiros. Contas externas não podem abrir {{My Pay}} ou demonstrativos.',
    ],
  },
  // R5 help topics (plan 12, section 7). Words in {{c:...}} are the labels of the buttons.
  twoSides: {
    roles: ['owner_admin', 'finance_admin'],
    route: 'projects',
    en: [
      'What the client pays and what the worker gets',
      'In {{Projects}}, open a project, choose {{Team}} and select a person. In {{c:terms.title}}, the left column shows what goes on the invoice in the project currency. The right column shows what the person earns in their pay currency. A field marked {{c:terms.sourceProject}} follows the project default until you enter a value for the person.',
    ],
    es: [
      'Lo que paga el cliente y lo que recibe el trabajador',
      'En {{Projects}}, abre el proyecto, entra en {{Team}} y elige una persona. En «{{c:terms.title}}», la columna izquierda muestra lo que se factura en la moneda del proyecto. La derecha muestra lo que cobra la persona en su moneda de pago. Un campo marcado como «{{c:terms.sourceProject}}» sigue la configuración del proyecto hasta que indiques un valor para esa persona.',
    ],
    pt: [
      'O que o cliente paga e o que o trabalhador recebe',
      'Em {{Projects}}, abra o projeto, entre em {{Team}} e escolha uma pessoa. Em “{{c:terms.title}}”, a coluna da esquerda mostra o valor faturado na moeda do projeto. A da direita mostra o que a pessoa recebe na moeda de pagamento dela. Um campo marcado como “{{c:terms.sourceProject}}” segue a configuração do projeto até você informar um valor para a pessoa.',
    ],
  },
  extrasHelp: {
    roles: ['owner_admin', 'finance_admin'],
    route: 'projects',
    en: [
      'Per diem and allowances',
      'Under {{c:terms.cardExtras}}, choose {{c:terms.addItem}}. Enter the amount on either or both sides. A worker sees only their own extras. {{c:terms.counted}} determines whether the amount applies by day with approved hours, by month, or by recorded quantity. Use {{c:extras.checkTitle}} to review the amounts by date.',
    ],
    es: [
      'Viáticos y complementos',
      'En {{c:terms.cardExtras}}, elige «{{c:terms.addItem}}». Indica el importe de uno o de ambos lados. Cada trabajador ve únicamente sus propios extras. «{{c:terms.counted}}» determina si el importe se aplica por día con horas aprobadas, por mes o por cantidad registrada. Usa «{{c:extras.checkTitle}}» para revisar los importes por fecha.',
    ],
    pt: [
      'Diária e adicionais',
      'Em {{c:terms.cardExtras}}, escolha “{{c:terms.addItem}}”. Informe o valor de um ou dos dois lados. Cada trabalhador vê apenas os próprios extras. “{{c:terms.counted}}” determina se o valor se aplica por dia com horas aprovadas, por mês ou pela quantidade registrada. Use “{{c:extras.checkTitle}}” para conferir os valores por data.',
    ],
  },
  overtimeSides: {
    roles: ['owner_admin', 'finance_admin'],
    route: 'projects',
    en: [
      'Overtime for the client and for the worker',
      'Open {{c:ot.title}} in the project settings. Set the daily or weekly threshold, week start and double-time days. {{c:ot.columnClient}} and {{c:ot.columnWorker}} can use different rates. For example, the client can pay 1.5 times the regular rate while the worker keeps their regular rate. Travel hours do not count towards overtime.',
    ],
    es: [
      'Horas extra para el cliente y para el trabajador',
      'Abre «{{c:ot.title}}» en la configuración del proyecto. Indica el umbral diario o semanal, el inicio de la semana y los días de horas dobles. «{{c:ot.columnClient}}» y «{{c:ot.columnWorker}}» pueden tener tarifas distintas. Por ejemplo, el cliente puede pagar 1,5 veces la tarifa normal mientras el trabajador cobra su tarifa habitual. Las horas de viaje quedan fuera del cálculo de horas extra.',
    ],
    pt: [
      'Horas extras para o cliente e para o trabalhador',
      'Abra “{{c:ot.title}}” nas configurações do projeto. Defina o limite diário ou semanal, o início da semana e os dias de horas em dobro. “{{c:ot.columnClient}}” e “{{c:ot.columnWorker}}” podem ter tarifas diferentes. Por exemplo, o cliente pode pagar 1,5 vez a tarifa normal enquanto o trabalhador recebe a tarifa habitual. As horas de viagem ficam fora do cálculo de horas extras.',
    ],
  },
  invoiceSettings: {
    roles: ['owner_admin', 'finance_admin'],
    route: 'projects',
    en: [
      'Tax, rounding and where per diem is printed',
      'In the project billing settings, hours on the same invoice line are added before rounding up. Two entries of 10 h 20 min on that line bill as 21 h. {{c:tax.label}} applies to hours. {{c:placement.extrasLabel}} selects the hours or expenses invoice. Review the tax and placement on the invoice preview before issuing it.',
    ],
    es: [
      'Impuesto, redondeo y dónde se imprimen los viáticos',
      'En la configuración de facturación del proyecto, primero se suman las horas de una misma línea y luego se redondean al alza. Dos registros de 10 h 20 min en esa línea se facturan como 21 h. «{{c:tax.label}}» se aplica a las horas. «{{c:placement.extrasLabel}}» permite elegir la factura de horas o la de gastos. Revisa el impuesto y los extras en la vista previa antes de emitirla.',
    ],
    pt: [
      'Imposto, arredondamento e onde a diária é impressa',
      'Na configuração de faturamento do projeto, as horas da mesma linha são somadas antes do arredondamento para cima. Dois registros de 10 h 20 min nessa linha são faturados como 21 h. “{{c:tax.label}}” incide sobre as horas. “{{c:placement.extrasLabel}}” permite escolher a fatura de horas ou a de despesas. Confira o imposto e os extras na prévia antes de emitir a fatura.',
    ],
  },
  invoiceFromProject: {
    roles: ['owner_admin', 'finance_admin'],
    route: 'projects',
    en: [
      'Make and send an invoice from the project',
      'Open the project and choose {{c:quick.newInvoice}}. Select the stream and period, then check the lines, amount, tax and proposed number. Follow any instructions in the preview. {{c:quick.issueButton}} assigns the invoice number. Check {{c:contacts.sendTo}} before confirming the separate email action.',
    ],
    es: [
      'Hacer y enviar una factura desde el proyecto',
      'Abre el proyecto y elige «{{c:quick.newInvoice}}». Selecciona qué facturar y el período. Revisa las líneas, el importe, el impuesto y el número propuesto. Sigue las instrucciones de la vista previa si aparece algún aviso. «{{c:quick.issueButton}}» asigna el número de factura. Comprueba «{{c:contacts.sendTo}}» antes de confirmar el envío por correo.',
    ],
    pt: [
      'Fazer e enviar uma fatura a partir do projeto',
      'Abra o projeto e escolha “{{c:quick.newInvoice}}”. Selecione o que faturar e o período. Confira as linhas, o valor, o imposto e o número previsto. Siga as orientações da prévia se houver um aviso. “{{c:quick.issueButton}}” atribui o número da fatura. Confira “{{c:contacts.sendTo}}” antes de confirmar o envio por e-mail.',
    ],
  },
  fixRecords: {
    roles: ['owner_admin', 'finance_admin'],
    route: 'time',
    en: [
      'Fix hours and expenses',
      'Open the project, choose {{Time}} or {{Expenses}}, and filter by week or state. The owner can edit or remove registered and approved records. For a waiting time entry, {{c:time.actEditApprove}} saves the correction and approves it. Select several eligible records for a bulk change. If an invoice or settlement has locked a record, open the remedy shown beside it and review the linked document first.',
    ],
    es: [
      'Corregir horas y gastos',
      'Abre el proyecto, elige {{Time}} o {{Expenses}} y filtra por semana o estado. El propietario puede editar o eliminar registros ya guardados o aprobados. En horas pendientes, «{{c:time.actEditApprove}}» guarda la corrección y aprueba el registro. Selecciona varios registros disponibles para modificarlos juntos. Si una factura o liquidación bloquea un registro, abre la solución indicada y revisa primero el documento asociado.',
    ],
    pt: [
      'Corrigir horas e despesas',
      'Abra o projeto, escolha {{Time}} ou {{Expenses}} e filtre por semana ou estado. O proprietário pode editar ou excluir registros já salvos ou aprovados. Para horas pendentes, “{{c:time.actEditApprove}}” salva a correção e aprova o registro. Selecione vários registros disponíveis para alterá-los juntos. Se uma fatura ou um acerto bloquear um registro, abra a ação indicada e confira primeiro o documento vinculado.',
    ],
  },
  fixInvoice: {
    roles: ['owner_admin', 'finance_admin'],
    route: 'billing',
    en: [
      'Fix, cancel or delete an invoice',
      'On an issued invoice, the owner can choose {{c:invoice.fix}} to create a revision with the same number. Earlier versions remain available. Send the revision separately if the client needs it. {{c:invoice.cancel}} releases the source records for a replacement. For permanent removal, open {{c:invoice.more}} and choose {{c:invoice.deleteForGood}}. Review any recorded payments and enter the displayed invoice number to confirm.',
    ],
    es: [
      'Corregir, anular o eliminar una factura',
      'En una factura emitida, el propietario puede elegir «{{c:invoice.fix}}» para crear una versión con el mismo número. Las versiones anteriores siguen disponibles. Envía la versión corregida por separado si el cliente la necesita. «{{c:invoice.cancel}}» libera los registros para la factura de reemplazo. Para eliminarla definitivamente, abre «{{c:invoice.more}}» y elige «{{c:invoice.deleteForGood}}». Revisa los cobros registrados y escribe el número de factura que se muestra para confirmar.',
    ],
    pt: [
      'Corrigir, cancelar ou excluir uma fatura',
      'Em uma fatura emitida, o proprietário pode escolher “{{c:invoice.fix}}” para criar uma versão com o mesmo número. As versões anteriores continuam disponíveis. Envie a versão corrigida separadamente se o cliente precisar dela. “{{c:invoice.cancel}}” libera os registros para a fatura substituta. Para excluir em definitivo, abra “{{c:invoice.more}}” e escolha “{{c:invoice.deleteForGood}}”. Confira os recebimentos registrados e digite o número de fatura exibido para confirmar.',
    ],
  },
  profit: {
    roles: ['owner_admin', 'finance_admin'],
    route: 'finance?view=overview',
    en: [
      'Income, cost and profit',
      '{{c:money.income}} is the invoiced amount before tax. {{c:money.cost}} includes worker pay, reimbursements and expenses paid by the company. {{c:money.profit}} is the difference. Select a figure to see the records behind it. An estimated conversion or missing cost is marked so you can check it before relying on the result.',
    ],
    es: [
      'Ingresos, coste y ganancia',
      '«{{c:money.income}}» es el importe facturado antes de impuestos. «{{c:money.cost}}» incluye el pago a los trabajadores, los reembolsos y los gastos pagados por la empresa. «{{c:money.profit}}» es la diferencia. Selecciona una cifra para ver los registros que la componen. Las conversiones estimadas y los costes pendientes se indican para que puedas revisarlos.',
    ],
    pt: [
      'Receita, custo e lucro',
      '“{{c:money.income}}” é o valor faturado antes dos impostos. “{{c:money.cost}}” inclui pagamentos a trabalhadores, reembolsos e despesas pagas pela empresa. “{{c:money.profit}}” é a diferença. Selecione um valor para ver os registros que o compõem. As conversões estimadas e os custos pendentes são indicados para que você possa conferi-los.',
    ],
  },
  officesContacts: {
    roles: ['owner_admin', 'finance_admin'],
    route: 'clients',
    en: [
      'Client offices and contacts',
      'In {{Clients}}, use {{c:offices.section}} to register an office address and contacts. Choose an active office when creating a project so its invoices use that address. Check {{c:contacts.sendTo}} on each invoice. {{c:contacts.addContact}} adds a recipient. An archived office or contact can be restored.',
    ],
    es: [
      'Oficinas y contactos del cliente',
      'En {{Clients}}, usa «{{c:offices.section}}» para registrar la dirección y los contactos de cada oficina. Elige una oficina activa al crear el proyecto para que sus facturas lleven esa dirección. Revisa «{{c:contacts.sendTo}}» en cada factura. «{{c:contacts.addContact}}» añade un destinatario. Puedes restaurar una oficina o un contacto archivados.',
    ],
    pt: [
      'Escritórios e contatos do cliente',
      'Em {{Clients}}, use “{{c:offices.section}}” para cadastrar o endereço e os contatos de cada escritório. Escolha um escritório ativo ao criar o projeto para que suas faturas usem esse endereço. Confira “{{c:contacts.sendTo}}” em cada fatura. “{{c:contacts.addContact}}” adiciona um destinatário. Você pode restaurar um escritório ou contato arquivado.',
    ],
  },
  workerExtras: {
    roles: ['worker'],
    route: 'pay',
    en: [
      'Check your per diem and allowances',
      'Open {{My Pay}} and choose the period. Review your approved hours. {{c:extras.payExtras}} lists your daily, monthly or quantity-based extras when you have any. If an amount or day looks wrong, tell the office which project and date to check.',
    ],
    es: [
      'Consultar mis viáticos y complementos',
      'Abre {{My Pay}} y elige el período. Revisa tus horas aprobadas. «{{c:extras.payExtras}}» muestra tus extras por día, por mes o por cantidad cuando los tienes asignados. Si un importe o un día te parece incorrecto, indica a la oficina qué proyecto y fecha debe revisar.',
    ],
    pt: [
      'Conferir minhas diárias e adicionais',
      'Abra {{My Pay}} e escolha o período. Confira suas horas aprovadas. “{{c:extras.payExtras}}” mostra seus extras por dia, por mês ou por quantidade quando houver. Se algum valor ou dia parecer incorreto, informe ao escritório o projeto e a data que devem ser conferidos.',
    ],
  },
  messagesMissing: {
    roles: ['owner_admin', 'finance_admin'],
    financeNeedsBackOffice: true,
    route: 'time?view=missing',
    en: [
      'Tell a worker what is missing',
      '"{{c:workerMessages.missing}}" lists the people who were planned to work and have not sent hours or a daily report. Press "{{c:workerMessages.send}}" on a row, or tick several rows. Choose what it is about: the worker reads the request in his own language, and you can add your own text. Tick "{{c:workerMessages.alsoEmail}}" to send a copy. "{{c:workerMessages.next}}" shows who gets it and, with the copy, the exact e-mail; nothing goes until you confirm. The worker sees the message on {{Home}}. When the hours or the report arrive, the message is marked "{{c:workerMessages.stDone}}" by itself.',
    ],
    es: [
      'Avisar a un trabajador de lo que falta',
      '«{{c:workerMessages.missing}}» muestra a las personas que tenían trabajo previsto y no han enviado horas o informe diario. Pulsa «{{c:workerMessages.send}}» en una fila o marca varias filas. Elige el asunto: el trabajador lee la petición en su idioma y tú puedes añadir tu propio texto. Marca «{{c:workerMessages.alsoEmail}}» para mandar una copia. «{{c:workerMessages.next}}» muestra quién lo recibe y, con la copia, el correo exacto; no sale nada hasta que confirmas. El trabajador ve el mensaje en {{Home}}. Cuando llegan las horas o el informe, el mensaje pasa a «{{c:workerMessages.stDone}}» por sí solo.',
    ],
    pt: [
      'Avisar um trabalhador do que falta',
      '"{{c:workerMessages.missing}}" lista as pessoas que tinham trabalho previsto e não enviaram horas ou relatório diário. Clique em "{{c:workerMessages.send}}" em uma linha ou marque várias linhas. Escolha o assunto: o trabalhador lê o pedido no idioma dele, e você pode acrescentar seu próprio texto. Marque "{{c:workerMessages.alsoEmail}}" para mandar uma cópia. "{{c:workerMessages.next}}" mostra quem recebe e, com a cópia, o e-mail exato; nada sai até você confirmar. O trabalhador vê a mensagem em {{Home}}. Quando as horas ou o relatório chegam, a mensagem passa para "{{c:workerMessages.stDone}}" sozinha.',
    ],
  },
  backOffice: {
    roles: ['owner_admin'],
    route: 'projects?view=team',
    en: [
      'Give someone back-office access',
      'Open a finance person in {{Team}} and switch on "{{c:backOffice.switchRole}}". They can edit hours and expenses, send them back to the worker and message workers. They cannot approve, cancel invoices or delete for good. With "{{c:backOffice.needApproval}}" on, you confirm each change to an approved record before it counts. "{{c:backOffice.seePay}}" is off unless you switch it on.',
    ],
    es: [
      'Dar acceso de back office a alguien',
      'Abre a una persona de finanzas en {{Team}} y activa «{{c:backOffice.switchRole}}». Puede editar horas y gastos, devolverlos al trabajador y enviar mensajes a los trabajadores. No puede aprobar, anular facturas ni eliminar para siempre. Con «{{c:backOffice.needApproval}}» activado, confirmas cada cambio en un registro aprobado antes de que cuente. «{{c:backOffice.seePay}}» está desactivado salvo que lo actives.',
    ],
    pt: [
      'Dar acesso de back office a alguém',
      'Abra uma pessoa do financeiro em {{Team}} e ligue "{{c:backOffice.switchRole}}". Ela pode editar horas e despesas, devolvê-las ao trabalhador e enviar mensagens aos trabalhadores. Não pode aprovar, cancelar faturas nem excluir para sempre. Com "{{c:backOffice.needApproval}}" ligado, você confirma cada mudança em um registro aprovado antes de valer. "{{c:backOffice.seePay}}" fica desligado, a menos que você ligue.',
    ],
  },
  planning: {
    roles: ['owner_admin', 'finance_admin', 'project_manager'],
    route: 'planning',
    en: ['Read the work plan', 'Choose the week and filter by project or worker. Open a shift to check its dates and assignment. Workers record the hours actually worked in Time.'],
    es: ['Consultar la planificación', 'Elige la semana y filtra por proyecto o trabajador. Abre un turno para consultar sus fechas y su asignación. Las horas realmente trabajadas se registran en Horas.'],
    pt: ['Consultar o planejamento', 'Escolha a semana e filtre por projeto ou trabalhador. Abra um turno para conferir as datas e a atribuição. As horas efetivamente trabalhadas são registradas em Horas.'],
  },
  crew: {
    roles: ['owner_admin', 'chief', 'worker'],
    route: 'crew',
    en: ['Review a crew’s day', 'Choose the project and work date. Check the people listed for that shift before saving or submitting their hours. Review existing entries to avoid entering the same shift twice.'],
    es: ['Revisar la jornada de un equipo', 'Elige el proyecto y la fecha de trabajo. Comprueba las personas que figuran en el turno antes de guardar o enviar sus horas. Revisa los registros existentes para evitar duplicar el turno.'],
    pt: ['Revisar o dia de uma equipe', 'Escolha o projeto e a data de trabalho. Confira as pessoas listadas no turno antes de salvar ou enviar suas horas. Revise os registros existentes para evitar duplicar o turno.'],
  },
  projectHours: {
    roles: ['owner_admin', 'finance_admin'],
    route: 'projects',
    en: ['Choose project hours for an invoice', 'Open a project and select Hours not yet invoiced. Check the entries to include and open the invoice for those hours. Review the selected records, calculate the invoice and save the draft. Hours held by another draft link to that invoice.'],
    es: ['Elegir horas del proyecto para una factura', 'Abre el proyecto y selecciona las horas pendientes de facturar. Marca los registros que quieres incluir y abre la factura para esas horas. Revisa la selección, calcula la factura y guarda el borrador. Las horas reservadas por otro borrador enlazan a esa factura.'],
    pt: ['Escolher horas do projeto para uma fatura', 'Abra o projeto e selecione as horas ainda não faturadas. Marque os registros que deseja incluir e abra a fatura dessas horas. Revise a seleção, calcule a fatura e salve o rascunho. Horas reservadas por outro rascunho têm um link para essa fatura.'],
  },
  documents: {
    roles: ['owner_admin', 'finance_admin', 'project_manager', 'worker', 'auditor_read_only'],
    route: 'documents',
    en: ['Find a project document', 'Locate the document in the register and check its project and revision. Open the document to review its details before downloading the file.'],
    es: ['Buscar un documento del proyecto', 'Localiza el documento en el registro y comprueba su proyecto y su revisión. Abre el documento para revisar los detalles antes de descargar el archivo.'],
    pt: ['Encontrar um documento do projeto', 'Localize o documento no registro e confira o projeto e a revisão. Abra o documento para ver os detalhes antes de baixar o arquivo.'],
  },
  profile: {
    roles: ['owner_admin', 'finance_admin', 'project_manager', 'worker', 'auditor_read_only', 'chief'],
    route: 'profile',
    en: ['Manage sign-in methods', 'Open your profile to review the sign-in methods registered to your account. In Passkeys, check the device name before adding or removing a key.'],
    es: ['Gestionar los métodos de acceso', 'Abre tu perfil para revisar los métodos de acceso registrados en tu cuenta. En las claves de acceso, comprueba el nombre del dispositivo antes de añadir o eliminar una clave.'],
    pt: ['Gerenciar os métodos de acesso', 'Abra seu perfil para conferir os métodos de acesso registrados na conta. Em chaves de acesso, confira o nome do dispositivo antes de adicionar ou remover uma chave.'],
  },
  notifications: {
    roles: ['owner_admin', 'finance_admin', 'project_manager', 'worker', 'auditor_read_only', 'chief'],
    route: 'notifications',
    en: ['Find an unread notification', 'Open the bell and filter the list to unread notifications. Open the related record when a link is available. Mark a notification as read once you have reviewed it.'],
    es: ['Buscar una notificación sin leer', 'Abre la campana y filtra la lista por notificaciones sin leer. Abre el registro relacionado si hay un enlace disponible. Marca la notificación como leída cuando la hayas revisado.'],
    pt: ['Encontrar uma notificação não lida', 'Abra o sino e filtre a lista pelas notificações não lidas. Abra o registro relacionado quando houver um link. Marque a notificação como lida depois de revisá-la.'],
  },
  audit: {
    roles: ['owner_admin', 'auditor_read_only'],
    route: 'audit',
    en: ['Trace a change in the audit log', 'Choose the date range. Narrow the results by record type, then expand an event to review its details.'],
    es: ['Consultar un cambio en el registro de auditoría', 'Elige el intervalo de fechas. Filtra por tipo de registro y despliega un evento para revisar sus detalles.'],
    pt: ['Consultar uma alteração no histórico de auditoria', 'Escolha o intervalo de datas. Filtre pelo tipo de registro e expanda um evento para ver os detalhes.'],
  },
  teamDirectory: {
    roles: ['owner_admin', 'project_manager'],
    route: 'projects?view=team',
    en: ['Find a team member', 'Open Team and find the person by name. Open their record to review the assignments and settings available to your role.'],
    es: ['Buscar a una persona del equipo', 'Abre Equipo y busca a la persona por su nombre. Abre su ficha para consultar las asignaciones y los ajustes disponibles para tu rol.'],
    pt: ['Encontrar uma pessoa da equipe', 'Abra Equipe e procure a pessoa pelo nome. Abra o registro para conferir as atribuições e as configurações disponíveis para seu perfil.'],
  },
  workerMessages: {
    roles: ['worker'],
    route: '',
    en: [
      'Messages from the office',
      'When hours, an expense or a daily report is missing, the office can send you a message. It appears on {{Home}} with a button that opens the right form. Send what is missing and the message closes by itself, or press "{{c:workerMessage.markDone}}".',
    ],
    es: [
      'Mensajes de la oficina',
      'Cuando faltan horas, un gasto o un informe diario, la oficina puede enviarte un mensaje. Aparece en {{Home}} con un botón que abre el formulario correcto. Envía lo que falta y el mensaje se cierra solo, o pulsa «{{c:workerMessage.markDone}}».',
    ],
    pt: [
      'Mensagens do escritório',
      'Quando faltam horas, uma despesa ou um relatório diário, o escritório pode enviar uma mensagem para você. Ela aparece em {{Home}} com um botão que abre o formulário certo. Envie o que falta e a mensagem fecha sozinha, ou clique em "{{c:workerMessage.markDone}}".',
    ],
  },
};
// Supplier accounts (T81): their own wording instead of the J&A worker
// topics, which promised a project-manager review, a worker reimbursement
// queue and client sign-off work they never do.
const supplierTopics: Record<
  string,
  {
    profiles: string[];
    route: string;
    en: [string, string];
    es: [string, string];
    pt: [string, string];
  }
> = {
  team: {
    profiles: ['supplier_coordinator'],
    route: 'supplier',
    en: [
      'Record hours for your team',
      'In {{My team}} › {{s:time}} choose the authorized project and date, select the technicians and apply shared hours or a time interval. {{s:saveSelected}} keeps one editable draft per technician. Unsent drafts are listed under {{s:draftsTitle}}: check them, tick “{{s:reviewedConfirm}}” and press {{s:submitDrafts}}; they all go to J&A together, where the owner approves them. While J&A has not decided yet, you can send submitted hours back to your technician with {{s:sendBack}} and a note. If J&A sends hours back, the reason is shown next to the entry: fix the draft and send it again.',
    ],
    es: [
      'Registrar horas de tu equipo',
      'En {{My team}} › {{s:time}} elige el proyecto autorizado y la fecha, selecciona los técnicos y aplica horas comunes o un intervalo. {{s:saveSelected}} guarda un borrador editable por técnico. Los borradores sin enviar aparecen en {{s:draftsTitle}}: revísalos, marca «{{s:reviewedConfirm}}» y pulsa {{s:submitDrafts}}; se envían todos juntos a J&A, donde los aprueba el propietario. Mientras J&A no haya decidido, puedes devolver a tu técnico las horas enviadas con {{s:sendBack}} y una nota. Si J&A devuelve horas, el motivo aparece junto al registro: corrige el borrador y envíalo de nuevo.',
    ],
    pt: [
      'Registrar horas da sua equipe',
      'Em {{My team}} › {{s:time}} escolha o projeto autorizado e a data, selecione os técnicos e aplique horas comuns ou um intervalo. {{s:saveSelected}} salva um rascunho editável por técnico. Os rascunhos não enviados aparecem em {{s:draftsTitle}}: confira-os, marque “{{s:reviewedConfirm}}” e clique em {{s:submitDrafts}}; todos vão juntos à J&A, onde o proprietário os aprova. Enquanto a J&A não decidir, você pode devolver ao seu técnico as horas enviadas com {{s:sendBack}} e uma nota. Se a J&A devolver horas, o motivo aparece junto ao registro: corrija o rascunho e envie novamente.',
    ],
  },
  // D3: the coordinator records his team's hours (topic "team"), never his own.
  time: {
    profiles: ['external_technician'],
    route: 'time',
    en: [
      'Record and send your hours',
      'In {{Time}} record the actual hours on the authorized project and date. {{Save draft}} keeps an editable draft; {{Submit}} sends it to J&A, where the owner reviews it. If J&A or your coordinator sends it back, the reason is shown on the entry: fix the draft and send it again.',
    ],
    es: [
      'Registrar y enviar tus horas',
      'En {{Time}} registra las horas reales en el proyecto autorizado y la fecha. {{Save draft}} guarda un borrador editable; {{Submit}} lo envía a J&A, donde lo revisa el propietario. Si J&A o tu coordinador lo devuelven, el motivo aparece en el registro: corrige el borrador y envíalo de nuevo.',
    ],
    pt: [
      'Registrar e enviar suas horas',
      'Em {{Time}} registre as horas reais no projeto autorizado e na data. {{Save draft}} salva um rascunho editável; {{Submit}} envia à J&A, onde o proprietário o revisa. Se a J&A ou seu coordenador devolver, o motivo aparece no registro: corrija o rascunho e envie novamente.',
    ],
  },
  expenses: {
    profiles: ['external_technician'],
    route: 'expenses',
    en: [
      'Record and send expenses',
      '{{Record expense}} saves the receipt, vendor, date, currency, amount and who paid. {{Submit}} sends it to J&A for review. {{Approved}} means the expense was accepted, not that it was repaid.',
    ],
    es: [
      'Registrar y enviar gastos',
      '{{Record expense}} guarda el recibo, proveedor, fecha, moneda, importe y quién pagó. {{Submit}} lo envía a J&A para su revisión. {{Approved}} significa aceptado, no reembolsado.',
    ],
    pt: [
      'Registrar e enviar despesas',
      '{{Record expense}} salva comprovante, fornecedor, data, moeda, valor e pagador. {{Submit}} envia à J&A para revisão. {{Approved}} significa aceito, não reembolsado.',
    ],
  },
  reports: {
    profiles: ['supplier_coordinator', 'external_technician'],
    route: 'reports',
    en: [
      'Daily and technical reports',
      '{{Daily}} records completed work, blockers and next steps. {{Technical / PLC}} records the problem, diagnosis, change, validation and backup evidence, with its author. Save and send your report. Never sign for the customer.',
    ],
    es: [
      'Informes diarios y técnicos',
      '{{Daily}} recoge trabajo realizado, bloqueos y próximos pasos. {{Technical / PLC}} registra problema, diagnóstico, cambio, validación y copias de seguridad, con su autor. Guarda y envía tu informe. Nunca firmes por el cliente.',
    ],
    pt: [
      'Relatórios diários e técnicos',
      '{{Daily}} registra trabalho, impedimentos e próximos passos. {{Technical / PLC}} registra problema, diagnóstico, alteração, validação e cópias de segurança, com o autor. Salve e envie seu relatório. Nunca assine pelo cliente.',
    ],
  },
};

const isSupplierProfile = (profile: string | undefined): boolean =>
  profile === 'supplier_coordinator' || profile === 'external_technician';

export function helpWorkflows(
  role: string,
  profile: string | undefined,
  locale: PortalLocale,
  options: { backOffice?: boolean; crewChief?: boolean } = {},
): Topic[] {
  const effectiveRole = profile || role;
  // {{q:key}} = Approvals button label, {{s:key}} = supplier page label, so help names the
  // exact controls (B13); {{Label}} = portal catalog.
  const render = (text: string) =>
    text.replace(/\{\{([^}]+)\}\}/g, (_placeholder, key: string) => {
      if (key.startsWith('q:'))
        return approvalQueueText(locale, key.slice(2) as ApprovalQueueCopyKey, { count: 'N' })
          .replace(/\s*\(N\)$/u, '')
          .trim();
      if (key.startsWith('s:')) return supplierLabel(locale, key.slice(2));
      if (key.startsWith('c:')) return copyLabel(locale, key.slice(2));
      return portalText(locale, key);
    });
  const toTopic = (id: string, topic: {
    route: string;
    en: [string, string];
    es: [string, string];
    pt: [string, string];
  }) => ({
    id,
    title: render(topic[locale][0]),
    body: render(topic[locale][1]),
    route: topic.route,
  });
  if (isSupplierProfile(profile)) {
    const own = Object.entries(supplierTopics).filter(([, topic]) => topic.profiles.includes(profile!));
    return [
      toTopic('navigation', topics.navigation!),
      ...own.map(([id, topic]) => toTopic(`supplier-${id}`, topic)),
      toTopic('supplier', topics.supplier!),
    ];
  }
  return Object.entries(topics)
    .filter(
      ([id, topic]) =>
        (topic.roles.includes(effectiveRole) &&
          (id !== 'crew' || effectiveRole !== 'worker' || options.crewChief) &&
          !(
            topic.financeNeedsBackOffice &&
            effectiveRole === 'finance_admin' &&
            !options.backOffice
          )) ||
        (profile && topic.roles.includes('worker') && ['time', 'expenses', 'reports'].includes(topic.route)),
    )
    .map(([id, topic]) => toTopic(id, topic));
}
