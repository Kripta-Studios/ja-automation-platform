import type { PortalLocale } from '$lib/portal-i18n';

/**
 * One word per concept (plan 12, section 1.1). Screens that name a concept use these words;
 * tests/regression/glossary.test.ts checks the labels against them and fails new copy on the
 * banned variants of section 1.2. To change a word (for example open point 27, Spanish for
 * "Per diem"), change it here and in the banned list of that test in the same commit.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  client: ['Client', 'Cliente', 'Cliente'],
  worker: ['Worker', 'Trabajador', 'Trabalhador'],
  clientSide: ['Client pays', 'El cliente paga', 'O cliente paga'],
  workerSide: ['Worker gets', 'El trabajador recibe', 'O trabalhador recebe'],
  extras: ['Extras', 'Extras', 'Extras'],
  perDiem: ['Per diem', 'Viáticos', 'Diária'],
  allowance: ['Allowance', 'Complemento', 'Adicional'],
  regular: ['Regular', 'Normales', 'Normais'],
  overtime: ['Overtime', 'Horas extra', 'Horas extras'],
  doubleTime: ['Double time', 'Horas dobles', 'Horas em dobro'],
  travel: ['Travel', 'Viaje', 'Viagem'],
  rate: ['Rate', 'Tarifa', 'Tarifa'],
  pay: ['Pay', 'Pago', 'Pagamento'],
  payCurrency: ['Pay currency', 'Moneda de pago', 'Moeda de pagamento'],
  expense: ['Expense', 'Gasto', 'Despesa'],
  chargeToClient: ['Charge to client', 'Cobrar al cliente', 'Cobrar do cliente'],
  refund: ['Refund', 'Reembolso', 'Reembolso'],
  tax: ['Tax', 'Impuesto', 'Imposto'],
  roundUp: ['Round up', 'Redondear hacia arriba', 'Arredondar para cima'],
  invoice: ['Invoice', 'Factura', 'Fatura'],
  draft: ['Draft', 'Borrador', 'Rascunho'],
  issue: ['Issue', 'Emitir', 'Emitir'],
  fix: ['Fix', 'Corregir', 'Corrigir'],
  cancel: ['Cancel', 'Anular', 'Cancelar'],
  delete: ['Delete', 'Eliminar', 'Excluir'],
  deleteForGood: ['Delete for good', 'Eliminar para siempre', 'Excluir para sempre'],
  company: ['Company', 'Empresa', 'Empresa'],
  office: ['Office', 'Oficina', 'Escritório'],
  contact: ['Contact', 'Contacto', 'Contato'],
  income: ['Income', 'Ingresos', 'Receita'],
  cost: ['Cost', 'Coste', 'Custo'],
  profit: ['Profit', 'Ganancia', 'Lucro'],
  margin: ['Margin', 'Margen', 'Margem'],
  estimate: ['estimate', 'estimación', 'estimativa'],
  backOffice: ['Back office', 'Back office', 'Back office'],
  message: ['Message', 'Mensaje', 'Mensagem'],
  missing: ['Missing', 'Falta', 'Falta'],
  notBilled: ['Not billed to the client', 'No se factura al cliente', 'Não faturado ao cliente'],
} as const satisfies Record<string, Triple>;

export type GlossaryCopyKey = keyof typeof copy;
export const GLOSSARY_COPY_KEYS = Object.keys(copy) as GlossaryCopyKey[];

export function glossaryText(locale: PortalLocale | string, key: GlossaryCopyKey): string {
  return copy[key][locale === 'es' ? 1 : locale === 'pt' ? 2 : 0];
}
