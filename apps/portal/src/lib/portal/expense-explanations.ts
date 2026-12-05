import type { PortalLocale } from '$lib/portal-i18n';

type Explanation = { label: string; text: string };
type Topic = 'charge' | 'refund' | 'totals' | 'conversion' | 'review' | 'billing';

const explanations: Record<PortalLocale, Record<Topic, Explanation>> = {
  en: {
    charge: { label: 'Explain charging the client', text: 'Choose Yes to bill this expense to the customer. Choose No when J&A covers the cost. The worker’s reimbursement is a separate choice.' },
    refund: { label: 'Explain worker reimbursement', text: 'Choose Yes when J&A owes the worker money they spent. The reimbursement stays pending until payment is recorded, even if the customer has already paid.' },
    totals: { label: 'Explain expense totals by currency', text: 'Each total adds receipts in their original currency. A USD receipt adds to the USD total, and a EUR receipt adds to the EUR total.' },
    conversion: { label: 'Explain the project-currency amount', text: 'For a foreign receipt, Finance confirms the conversion used for the project. The original amount and currency stay on the receipt.' },
    review: { label: 'Explain expense review statuses', text: 'Submitted expenses are waiting for review. Approved expenses passed that review. Reimbursed means a payment to the worker has been recorded.' },
    billing: { label: 'Explain expense billing statuses', text: 'A billable expense can appear on a customer invoice. A draft can still change. Once the invoice is issued, the amount remains due until the customer’s payment is recorded.' },
  },
  es: {
    charge: { label: 'Explicar el cobro al cliente', text: 'Elige Sí para facturar este gasto al cliente. Elige No si J&A asume el coste. El reembolso al trabajador se decide por separado.' },
    refund: { label: 'Explicar el reembolso al trabajador', text: 'Elige Sí si el trabajador adelantó el dinero y J&A debe devolvérselo. El reembolso queda pendiente hasta que registres el pago, aunque el cliente ya haya pagado.' },
    totals: { label: 'Explicar los totales por moneda', text: 'Cada total suma los gastos en su moneda original. Un ticket en USD se suma al total en USD y uno en EUR al total en EUR.' },
    conversion: { label: 'Explicar el importe en la moneda del proyecto', text: 'Si el ticket está en otra moneda, Finanzas confirma la conversión que se usa en el proyecto. El ticket conserva su importe y su moneda original.' },
    review: { label: 'Explicar los estados de revisión de gastos', text: 'Los gastos enviados esperan revisión. Los aprobados ya la han pasado. Reembolsado indica que se ha registrado el pago al trabajador.' },
    billing: { label: 'Explicar los estados de facturación de gastos', text: 'Un gasto facturable puede incluirse en la factura del cliente. El borrador se puede modificar. Una vez emitida la factura, el importe queda pendiente de cobro hasta que se registre el pago del cliente.' },
  },
  pt: {
    charge: { label: 'Explicar a cobrança do cliente', text: 'Selecione Sim para cobrar esta despesa do cliente. Se a J&A assumir o custo, selecione Não. O reembolso ao trabalhador é uma escolha separada.' },
    refund: { label: 'Explicar o reembolso ao trabalhador', text: 'Selecione Sim quando o trabalhador tiver adiantado o dinheiro e a J&A precisar reembolsá-lo. O reembolso fica pendente até o registro do pagamento, mesmo que o cliente já tenha pagado.' },
    totals: { label: 'Explicar os totais por moeda', text: 'Cada total soma as despesas na moeda original. Um recibo em USD entra no total em USD e um recibo em EUR entra no total em EUR.' },
    conversion: { label: 'Explicar o valor na moeda do projeto', text: 'Quando o recibo está em outra moeda, o Financeiro confirma a conversão usada no projeto. O recibo mantém o valor e a moeda originais.' },
    review: { label: 'Explicar os status da análise de despesas', text: 'Despesas enviadas aguardam análise. Despesas aprovadas já passaram pela análise. Reembolsada significa que o pagamento ao trabalhador foi registrado.' },
    billing: { label: 'Explicar os status de faturamento das despesas', text: 'Uma despesa faturável pode entrar na fatura do cliente. O rascunho pode ser alterado. Depois da emissão, o valor fica a receber até o registro do pagamento do cliente.' },
  },
};

export function expenseExplanation(locale: PortalLocale, topic: Topic): Explanation {
  return explanations[locale][topic];
}
