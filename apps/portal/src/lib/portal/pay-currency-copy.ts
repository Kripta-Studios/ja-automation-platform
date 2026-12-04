/**
 * Plain words for the pay currency of one person on one project (R1, plan 02 sections 1 and
 * 13.4; owner answer 13). [en-US, es-ES, pt-BR]. Owner / Finance only (Team, person row).
 */
type CopyValue = readonly [string, string, string];

const copy = {
  label: ['Pay currency', 'Moneda de pago', 'Moeda de pagamento'],
  sameAsProject: [
    '{currency} (project currency)',
    '{currency} (moneda del proyecto)',
    '{currency} (moeda do projeto)',
  ],
  change: ['Change', 'Cambiar', 'Alterar'],
  cancel: ['Cancel', 'Cancelar', 'Cancelar'],
  save: ['Save', 'Guardar', 'Salvar'],
  saved: ['Pay currency saved.', 'Moneda de pago guardada.', 'Moeda de pagamento salva.'],
  intro: [
    'The client is invoiced in {project}. Worker pay, worker extras, settlements and My Pay of this person on this project use this currency. Amounts are never converted: enter the pay rule and the worker extras in this currency.',
    'Al cliente se le factura en {project}. El pago, los extras del trabajador, las liquidaciones y Mi pago de esta persona en este proyecto usan esta moneda. Los importes nunca se convierten: introduce la regla de pago y los extras del trabajador en esta moneda.',
    'O cliente é faturado em {project}. O pagamento, os extras do trabalhador, as liquidações e Meu pagamento desta pessoa neste projeto usam esta moeda. Os valores nunca são convertidos: informe a regra de pagamento e os extras do trabalhador nesta moeda.',
  ],
  locked: [
    'Fixed: pay of this person on this project is already approved or settled.',
    'Fija: el pago de esta persona en este proyecto ya está aprobado o liquidado.',
    'Fixa: o pagamento desta pessoa neste projeto já está aprovado ou liquidado.',
  ],
} as const satisfies Record<string, CopyValue>;

export type PayCurrencyCopyKey = keyof typeof copy;

export function payCurrencyCopy(
  locale: string | undefined,
  key: PayCurrencyCopyKey,
  params: Record<string, string | number> = {},
): string {
  const index = locale?.startsWith('es') ? 1 : locale?.startsWith('pt') ? 2 : 0;
  let value: string = copy[key][index] ?? copy[key][0];
  for (const [name, replacement] of Object.entries(params))
    value = value.replaceAll(`{${name}}`, String(replacement));
  return value;
}
