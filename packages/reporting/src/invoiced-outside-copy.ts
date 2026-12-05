import type { ReportLocale } from './report-i18n.ts';

/**
 * Open point 26: words for amounts invoiced outside the system in the collection ledger
 * export and the accounting pack. Short, en/es/pt.
 */
export type InvoicedOutsideCopy = Readonly<{
  label: string;
  note: string;
  reference: string;
  invoiceDate: string;
  client: string;
  project: string;
  currency: string;
  amount: string;
  amountMinor: string;
  records: string;
  source: string;
  status: string;
  inSystem: string;
  subtotal: string;
  none: string;
}>;

export const invoicedOutsideCopy: Record<ReportLocale, InvoicedOutsideCopy> = {
  en: {
    label: 'Invoiced outside the system',
    note: 'Invoiced outside the system. Not in the invoice register, collections or receivables.',
    reference: 'Outside invoice reference',
    invoiceDate: 'Outside invoice date',
    client: 'Customer',
    project: 'Project',
    currency: 'Currency',
    amount: 'Amount invoiced outside',
    amountMinor: 'Amount invoiced outside (minor units)',
    records: 'Records',
    source: 'Source',
    status: 'Outside the system',
    inSystem: 'In the system',
    subtotal: 'Subtotal invoiced outside the system',
    none: 'Nothing invoiced outside the system in this period.',
  },
  es: {
    label: 'Facturado fuera del sistema',
    note: 'Facturado fuera del sistema. No está en el registro de facturas, cobros ni pendientes.',
    reference: 'Referencia de la factura externa',
    invoiceDate: 'Fecha de la factura externa',
    client: 'Cliente',
    project: 'Proyecto',
    currency: 'Moneda',
    amount: 'Importe facturado fuera',
    amountMinor: 'Importe facturado fuera (unidades mínimas)',
    records: 'Registros',
    source: 'Origen',
    status: 'Fuera del sistema',
    inSystem: 'En el sistema',
    subtotal: 'Subtotal facturado fuera del sistema',
    none: 'Nada facturado fuera del sistema en este periodo.',
  },
  pt: {
    label: 'Faturado fora do sistema',
    note: 'Faturado fora do sistema. Não está no registro de faturas, recebimentos nem em aberto.',
    reference: 'Referência da fatura externa',
    invoiceDate: 'Data da fatura externa',
    client: 'Cliente',
    project: 'Projeto',
    currency: 'Moeda',
    amount: 'Valor faturado fora',
    amountMinor: 'Valor faturado fora (unidades mínimas)',
    records: 'Registros',
    source: 'Origem',
    status: 'Fora do sistema',
    inSystem: 'No sistema',
    subtotal: 'Subtotal faturado fora do sistema',
    none: 'Nada faturado fora do sistema neste período.',
  },
};
