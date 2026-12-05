export type NotificationLocale = 'en' | 'es' | 'pt';

export type NotificationCopy = Readonly<{
  subject: string;
  body: string;
}>;

type CopyPair = Readonly<{
  subject: string;
  body: string;
}>;

const copy: Readonly<Record<string, Readonly<Record<NotificationLocale, CopyPair>>>> = {
  // R5 (plan 10, 5.3): a typed message from the owner or the back office. The inbox and Home
  // render the full text from @ja/domain workerMessage* (same text as the e-mail copy).
  worker_message: {
    en: {
      subject: 'New message',
      body: 'Open the app to answer by sending what is missing.',
    },
    es: {
      subject: 'Mensaje nuevo',
      body: 'Abre la app para responder enviando lo que falta.',
    },
    pt: {
      subject: 'Nova mensagem',
      body: 'Abra o app para responder enviando o que falta.',
    },
  },
  // R5 (plan 10, 4.2, switch off): owner only.
  back_office_change: {
    en: {
      subject: 'The back office changed approved hours',
      body: 'Open the record to see what changed, who changed it and why.',
    },
    es: {
      subject: 'El back office cambió horas aprobadas',
      body: 'Abre el registro para ver qué cambió, quién lo cambió y por qué.',
    },
    pt: {
      subject: 'O back office alterou horas aprovadas',
      body: 'Abra o registro para ver o que mudou, quem mudou e por quê.',
    },
  },
  // Open point 22 (plan 10, 3.1): owner only; a project manager approved hours or expenses.
  // In-app only, one notice per batch. Lines and the Home card: pm-approval-copy.ts.
  pm_approval: {
    en: {
      subject: 'A project manager approved records',
      body: 'Open it to see who approved what, on which project and date.',
    },
    es: {
      subject: 'Un jefe de proyecto aprobó registros',
      body: 'Ábrelo para ver quién aprobó qué, en qué proyecto y fecha.',
    },
    pt: {
      subject: 'Um gerente de projeto aprovou registros',
      body: 'Abra para ver quem aprovou o quê, em qual projeto e data.',
    },
  },
  digital_work_followup: {
    en: {
      subject: 'Work item follow-up due',
      body: 'Review the assigned work item, evidence and next step in Digital workers.',
    },
    es: {
      subject: 'Seguimiento de tarea pendiente',
      body: 'Revisa la tarea asignada, las evidencias y el siguiente paso en Trabajadores digitales.',
    },
    pt: {
      subject: 'Acompanhamento de tarefa pendente',
      body: 'Revise a tarefa atribuída, as evidências e o próximo passo em Trabalhadores digitais.',
    },
  },
  missing_time: {
    en: {
      subject: 'Missing time entry reminder',
      body: 'Submit time for this project/date. Sign in to the J&A Automation portal to review the current record.',
    },
    es: {
      subject: 'Recordatorio de horas pendientes',
      body: 'Registra las horas de este proyecto/fecha. Entra en el portal de J&A Automation para revisar el registro actual.',
    },
    pt: {
      subject: 'Lembrete de horas pendentes',
      body: 'Registre as horas deste projeto/data. Entre no portal J&A Automation para revisar o registro atual.',
    },
  },
  approval_requested_time: {
    en: {
      subject: 'Time approval requested',
      body: 'Review the submitted time record in the J&A Automation portal.',
    },
    es: {
      subject: 'Solicitud de aprobación de horas',
      body: 'Revisa el registro de horas enviado en el portal de J&A Automation.',
    },
    pt: {
      subject: 'Pedido de aprovação de horas',
      body: 'Revise o registro de horas enviado no portal J&A Automation.',
    },
  },
  approval_returned_time: {
    en: {
      subject: 'Time record returned',
      body: 'Review the reason and submit the corrected time record in the J&A Automation portal.',
    },
    es: {
      subject: 'Registro de horas devuelto',
      body: 'Revisa el motivo y envía el registro de horas corregido en el portal de J&A Automation.',
    },
    pt: {
      subject: 'Registro de horas devolvido',
      body: 'Revise o motivo e envie o registro de horas corrigido no portal J&A Automation.',
    },
  },
  approval_requested_expense: {
    en: {
      subject: 'Expense approval requested',
      body: 'Review the submitted expense record in the J&A Automation portal.',
    },
    es: {
      subject: 'Solicitud de aprobación de gasto',
      body: 'Revisa el gasto enviado en el portal de J&A Automation.',
    },
    pt: {
      subject: 'Pedido de aprovação de despesa',
      body: 'Revise a despesa enviada no portal J&A Automation.',
    },
  },
  approval_returned_expense: {
    en: {
      subject: 'Expense record returned',
      body: 'Review the reason and submit the corrected expense record in the J&A Automation portal.',
    },
    es: {
      subject: 'Gasto devuelto',
      body: 'Revisa el motivo y envía el gasto corregido en el portal de J&A Automation.',
    },
    pt: {
      subject: 'Despesa devolvida',
      body: 'Revise o motivo e envie a despesa corrigida no portal J&A Automation.',
    },
  },
  approval_requested_daily: {
    en: {
      subject: 'Daily report approval requested',
      body: 'Review the submitted daily report in the J&A Automation portal.',
    },
    es: {
      subject: 'Solicitud de aprobación de informe diario',
      body: 'Revisa el informe diario enviado en el portal de J&A Automation.',
    },
    pt: {
      subject: 'Pedido de aprovação de relatório diário',
      body: 'Revise o relatório diário enviado no portal J&A Automation.',
    },
  },
  approval_returned_daily: {
    en: {
      subject: 'Daily report returned',
      body: 'Review the reason and submit the corrected daily report in the J&A Automation portal.',
    },
    es: {
      subject: 'Informe diario devuelto',
      body: 'Revisa el motivo y envía el informe diario corregido en el portal de J&A Automation.',
    },
    pt: {
      subject: 'Relatório diário devolvido',
      body: 'Revise o motivo e envie o relatório diário corrigido no portal J&A Automation.',
    },
  },
  approval_requested_technical: {
    en: {
      subject: 'Technical report approval requested',
      body: 'Review the submitted technical report in the J&A Automation portal.',
    },
    es: {
      subject: 'Solicitud de aprobación de informe técnico',
      body: 'Revisa el informe técnico enviado en el portal de J&A Automation.',
    },
    pt: {
      subject: 'Pedido de aprovação de relatório técnico',
      body: 'Revise o relatório técnico enviado no portal J&A Automation.',
    },
  },
  approval_returned_technical: {
    en: {
      subject: 'Technical report returned',
      body: 'Review the reason and submit the corrected technical report in the J&A Automation portal.',
    },
    es: {
      subject: 'Informe técnico devuelto',
      body: 'Revisa el motivo y envía el informe técnico corregido en el portal de J&A Automation.',
    },
    pt: {
      subject: 'Relatório técnico devolvido',
      body: 'Revise o motivo e envie o relatório técnico corrigido no portal J&A Automation.',
    },
  },
  period_ready: {
    en: {
      subject: 'Billing period ready',
      body: 'A billing period is ready for review in the J&A Automation portal.',
    },
    es: {
      subject: 'Periodo de facturación listo',
      body: 'Un periodo de facturación está listo para revisar en el portal de J&A Automation.',
    },
    pt: {
      subject: 'Período de faturamento pronto',
      body: 'Um período de faturamento está pronto para revisão no portal J&A Automation.',
    },
  },
  period_blocked: {
    en: {
      subject: 'Billing period blocked',
      body: 'A billing period is blocked and needs review in the J&A Automation portal.',
    },
    es: {
      subject: 'Periodo de facturación bloqueado',
      body: 'Un periodo de facturación está bloqueado y necesita revisión en el portal de J&A Automation.',
    },
    pt: {
      subject: 'Período de faturamento bloqueado',
      body: 'Um período de faturamento está bloqueado e precisa de revisão no portal J&A Automation.',
    },
  },
  signature_outstanding: {
    en: {
      subject: 'Customer signature outstanding',
      body: 'Customer sign-off is still outstanding for a period report. Review it in the J&A Automation portal.',
    },
    es: {
      subject: 'Firma del cliente pendiente',
      body: 'La aprobación del cliente sigue pendiente para un informe de periodo. Revísalo en el portal de J&A Automation.',
    },
    pt: {
      subject: 'Assinatura do cliente pendente',
      body: 'A aprovação do cliente continua pendente para um relatório de período. Revise-o no portal J&A Automation.',
    },
  },
  invoice_overdue: {
    en: {
      subject: 'Invoice overdue',
      body: 'An invoice is overdue. Review the current record in the J&A Automation portal.',
    },
    es: {
      subject: 'Factura vencida',
      body: 'Una factura está vencida. Revisa el registro actual en el portal de J&A Automation.',
    },
    pt: {
      subject: 'Fatura vencida',
      body: 'Uma fatura está vencida. Revise o registro atual no portal J&A Automation.',
    },
  },
  missing_receipt: {
    en: {
      subject: 'Receipt missing',
      body: 'Add the required receipt to the expense record in the J&A Automation portal.',
    },
    es: {
      subject: 'Falta el recibo',
      body: 'Añade el recibo requerido al gasto en el portal de J&A Automation.',
    },
    pt: {
      subject: 'Comprovante ausente',
      body: 'Adicione o comprovante necessário ao registro da despesa no portal J&A Automation.',
    },
  },
  budget_exception: {
    en: {
      subject: 'Project budget exception',
      body: 'A project budget threshold needs review in the J&A Automation portal.',
    },
    es: {
      subject: 'Excepción de presupuesto del proyecto',
      body: 'Un umbral de presupuesto del proyecto necesita revisión en el portal de J&A Automation.',
    },
    pt: {
      subject: 'Exceção de orçamento do projeto',
      body: 'Um limite do orçamento do projeto precisa de revisão no portal J&A Automation.',
    },
  },
  cap_exception: {
    en: {
      subject: 'Project cap exception',
      body: 'A project or purchase-order cap needs review in the J&A Automation portal.',
    },
    es: {
      subject: 'Excepción del límite del proyecto',
      body: 'Un límite del proyecto o de la orden de compra necesita revisión en el portal de J&A Automation.',
    },
    pt: {
      subject: 'Exceção do limite do projeto',
      body: 'Um limite do projeto ou da ordem de compra precisa de revisão no portal J&A Automation.',
    },
  },
  issuer_payee_changed: {
    en: {
      subject: 'Invoice bank details changed',
      body: 'The bank or payee details printed on invoices changed. Check them in Billing setup › Issuer settings and in the audit log.',
    },
    es: {
      subject: 'Cambiaron los datos bancarios de las facturas',
      body: 'Cambiaron los datos bancarios o de beneficiario que se imprimen en las facturas. Revísalos en Configuración de facturación › Datos del emisor y en el registro de auditoría.',
    },
    pt: {
      subject: 'Os dados bancários das faturas foram alterados',
      body: 'Os dados bancários ou de beneficiário impressos nas faturas foram alterados. Confira em Configuração de faturamento › Dados do emissor e no registro de auditoria.',
    },
  },
  settlement_status_changed: {
    en: {
      subject: 'Worker settlement status changed',
      body: 'Your worker settlement status changed. Review your current pay record in the J&A Automation portal.',
    },
    es: {
      subject: 'Cambió el estado de tu liquidación',
      body: 'Cambió el estado de tu liquidación. Revisa tu registro de pagos actual en el portal de J&A Automation.',
    },
    pt: {
      subject: 'O estado da sua liquidação mudou',
      body: 'O estado da sua liquidação mudou. Revise o seu registro de pagamentos no portal J&A Automation.',
    },
  },
  // Review 2026-11-29 item 29: dates only, never an amount.
  pay_period_status: {
    en: {
      subject: 'Your pay was paid or scheduled',
      body: 'J&A paid or scheduled your pay for a period. Open My Pay to see the date.',
    },
    es: {
      subject: 'Tu pago se pagó o se programó',
      body: 'J&A pagó o programó tu pago de un período. Abre Mi pago para ver la fecha.',
    },
    pt: {
      subject: 'Seu pagamento foi pago ou agendado',
      body: 'A J&A pagou ou agendou seu pagamento de um período. Abra Meu pagamento para ver a data.',
    },
  },
  worker_payment_status: {
    en: {
      subject: 'Worker payment status changed',
      body: 'Your worker payment status changed. Review the current expense record in the J&A Automation portal.',
    },
    es: {
      subject: 'Cambió el estado de tu pago',
      body: 'Cambió el estado de tu pago. Revisa el gasto actual en el portal de J&A Automation.',
    },
    pt: {
      subject: 'O estado do seu pagamento mudou',
      body: 'O estado do seu pagamento mudou. Revise o registro da despesa no portal J&A Automation.',
    },
  },
  assignment_published: {
    en: {
      subject: 'Project assignment updated',
      body: 'Your project assignment was updated. Sign in to the J&A Automation portal to review it.',
    },
    es: {
      subject: 'Asignación de proyecto actualizada',
      body: 'Tu asignación de proyecto se actualizó. Entra en el portal de J&A Automation para revisarla.',
    },
    pt: {
      subject: 'Atribuição ao projeto atualizada',
      body: 'A sua atribuição ao projeto foi atualizada. Entre no portal J&A Automation para revisá-la.',
    },
  },
  report_submitted: {
    en: {
      subject: 'Report awaiting review',
      body: 'A report is awaiting review. Sign in to the J&A Automation portal to review the current record.',
    },
    es: {
      subject: 'Informe pendiente de revisión',
      body: 'Un informe está pendiente de revisión. Entra en el portal de J&A Automation para revisar el registro actual.',
    },
    pt: {
      subject: 'Relatório aguardando revisão',
      body: 'Um relatório aguarda revisão. Entre no portal J&A Automation para revisar o registro atual.',
    },
  },
  report_approved: {
    en: {
      subject: 'Report approved',
      body: 'A report was approved. Sign in to the J&A Automation portal to review the current record.',
    },
    es: {
      subject: 'Informe aprobado',
      body: 'Se aprobó un informe. Entra en el portal de J&A Automation para revisar el registro actual.',
    },
    pt: {
      subject: 'Relatório aprovado',
      body: 'Um relatório foi aprovado. Entre no portal J&A Automation para revisar o registro atual.',
    },
  },
  report_needs_changes: {
    en: {
      subject: 'Report returned for changes',
      body: 'A report was returned for changes. Sign in to the J&A Automation portal to review the reason.',
    },
    es: {
      subject: 'Informe devuelto para cambios',
      body: 'Se devolvió un informe para cambios. Entra en el portal de J&A Automation para revisar el motivo.',
    },
    pt: {
      subject: 'Relatório devolvido para alterações',
      body: 'Um relatório foi devolvido para alterações. Entre no portal J&A Automation para revisar o motivo.',
    },
  },
  approval_rejected_time: {
    en: {
      subject: 'Time record rejected',
      body: 'A reviewer rejected this time record. Open it to read the reason.',
    },
    es: {
      subject: 'Registro de horas rechazado',
      body: 'Un revisor rechazó este registro de horas. Ábrelo para ver el motivo.',
    },
    pt: {
      subject: 'Registro de horas rejeitado',
      body: 'Um revisor rejeitou este registro de horas. Abra-o para ver o motivo.',
    },
  },
  approval_rejected_expense: {
    en: {
      subject: 'Expense rejected',
      body: 'A reviewer rejected this expense. Open it to read the reason.',
    },
    es: {
      subject: 'Gasto rechazado',
      body: 'Un revisor rechazó este gasto. Ábrelo para ver el motivo.',
    },
    pt: {
      subject: 'Despesa rejeitada',
      body: 'Um revisor rejeitou esta despesa. Abra-a para ver o motivo.',
    },
  },
  approval_rejected_daily: {
    en: {
      subject: 'Daily report rejected',
      body: 'A reviewer rejected this daily report. Open it to read the reason.',
    },
    es: {
      subject: 'Informe diario rechazado',
      body: 'Un revisor rechazó este informe diario. Ábrelo para ver el motivo.',
    },
    pt: {
      subject: 'Relatório diário rejeitado',
      body: 'Um revisor rejeitou este relatório diário. Abra-o para ver o motivo.',
    },
  },
  approval_rejected_technical: {
    en: {
      subject: 'Technical report rejected',
      body: 'A reviewer rejected this technical report. Open it to read the reason.',
    },
    es: {
      subject: 'Informe técnico rechazado',
      body: 'Un revisor rechazó este informe técnico. Ábrelo para ver el motivo.',
    },
    pt: {
      subject: 'Relatório técnico rejeitado',
      body: 'Um revisor rejeitou este relatório técnico. Abra-o para ver o motivo.',
    },
  },
  report_modified: {
    en: {
      subject: 'Report changed',
      body: 'A report you follow was changed. Open it to see what changed.',
    },
    es: {
      subject: 'Informe modificado',
      body: 'Se modificó un informe que sigues. Ábrelo para ver qué cambió.',
    },
    pt: {
      subject: 'Relatório alterado',
      body: 'Um relatório que você acompanha foi alterado. Abra-o para ver o que mudou.',
    },
  },
  owner_edited_time: {
    en: {
      subject: 'Your hours were changed and approved',
      body: 'The owner corrected these hours and approved them. See what changed below.',
    },
    es: {
      subject: 'Tus horas se cambiaron y aprobaron',
      body: 'El propietario corrigió estas horas y las aprobó. Abajo ves lo que cambió.',
    },
    pt: {
      subject: 'Suas horas foram alteradas e aprovadas',
      body: 'O proprietário corrigiu estas horas e as aprovou. Veja abaixo o que mudou.',
    },
  },
  owner_edited_expense: {
    en: {
      subject: 'Your expense was changed and approved',
      body: 'The owner corrected this expense and approved it. See what changed below.',
    },
    es: {
      subject: 'Tu gasto se cambió y aprobó',
      body: 'El propietario corrigió este gasto y lo aprobó. Abajo ves lo que cambió.',
    },
    pt: {
      subject: 'Sua despesa foi alterada e aprovada',
      body: 'O proprietário corrigiu esta despesa e a aprovou. Veja abaixo o que mudou.',
    },
  },
  workspace_activity: {
    en: {
      subject: 'Record no longer available',
      body: 'You can no longer open the record behind this notification. Ask an owner if you still need it.',
    },
    es: {
      subject: 'Registro ya no disponible',
      body: 'Ya no puedes abrir el registro de esta notificación. Pregunta a un propietario si aún lo necesitas.',
    },
    pt: {
      subject: 'Registro não disponível',
      body: 'Você não pode mais abrir o registro desta notificação. Fale com um proprietário se ainda precisar dele.',
    },
  },
};

const fallback: Readonly<Record<NotificationLocale, CopyPair>> = {
  en: {
    subject: 'J&A Automation notification',
    body: 'Sign in to the J&A Automation portal to review the current record.',
  },
  es: {
    subject: 'Notificación de J&A Automation',
    body: 'Entra en el portal de J&A Automation para revisar el registro actual.',
  },
  pt: {
    subject: 'Notificação da J&A Automation',
    body: 'Entre no portal J&A Automation para revisar o registro atual.',
  },
};

const removedNote: Readonly<Record<NotificationLocale, string>> = {
  en: 'The record behind this notification was removed, so there is nothing left to open.',
  es: 'El registro de esta notificación se eliminó, así que no hay nada que abrir.',
  pt: 'O registro desta notificação foi removido, então não há nada para abrir.',
};

/** Shown instead of the record details when the source record no longer exists. */
export function notificationRemovedNote(locale: NotificationLocale | unknown = 'en'): string {
  return removedNote[normalizeNotificationLocale(locale)];
}

export function normalizeNotificationLocale(value: unknown): NotificationLocale {
  const language = typeof value === 'string' ? value.trim().toLowerCase().split('-')[0] : '';
  return language === 'es' || language === 'pt' ? language : 'en';
}

export function notificationCopy(
  kind: string,
  locale: NotificationLocale | unknown = 'en',
): NotificationCopy {
  const normalizedLocale = normalizeNotificationLocale(locale);
  const localized = copy[kind]?.[normalizedLocale];
  return localized ?? fallback[normalizedLocale];
}
