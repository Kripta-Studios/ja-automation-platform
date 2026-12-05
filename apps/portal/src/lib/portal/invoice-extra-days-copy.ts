import type { PortalLocale } from '$lib/portal-i18n';

/**
 * Days of per diem / allowance added to or removed from one invoice (plan 04 section 14 and
 * plan 12 section 4.10, R3). Plain words used on New invoice.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  extraDays: ['Days', 'Días', 'Dias'],
  extraDaysHelp: [
    'Add or remove days for this invoice only. A reason is needed.',
    'Añade o quita días solo en esta factura. Hace falta un motivo.',
    'Adicione ou retire dias só nesta fatura. É preciso um motivo.',
  ],
  daysField: ['Days on this invoice', 'Días en esta factura', 'Dias nesta fatura'],
  reason: ['Why? (not printed)', '¿Por qué? (no se imprime)', 'Por quê? (não é impresso)'],
  reasonNeeded: [
    'Say why the days change.',
    'Indica por qué cambian los días.',
    'Diga por que os dias mudam.',
  ],
  addDay: ['Add a day', 'Añadir un día', 'Adicionar um dia'],
  removeDay: ['Remove', 'Quitar', 'Retirar'],
  putBack: ['Put back', 'Volver a poner', 'Repor'],
  added: ['added', 'añadido', 'adicionado'],
  removedNote: [
    'Removed days stay open for a later invoice.',
    'Los días quitados quedan pendientes para otra factura.',
    'Os dias retirados ficam em aberto para outra fatura.',
  ],
  changeDays: ['Change days', 'Cambiar días', 'Alterar dias'],
  daysRow: [
    '{item}, {name}: {count} days instead of {before}',
    '{item}, {name}: {count} días en lugar de {before}',
    '{item}, {name}: {count} dias em vez de {before}',
  ],
  // Hotel allowance counted by nights (owner decision 2026-12-05).
  hotelNights: ['Hotel nights', 'Noches de hotel', 'Noites de hotel'],
  nightsHelp: [
    'Add or remove hotel nights for this invoice only, at the client price per night. A reason is needed.',
    'Añade o quita noches de hotel solo en esta factura, al precio por noche del cliente. Hace falta un motivo.',
    'Adicione ou retire noites de hotel só nesta fatura, pelo preço por noite do cliente. É preciso um motivo.',
  ],
  nightsPerson: ['Person', 'Persona', 'Pessoa'],
  nightsChange: ['Nights to add (+) or remove (−)', 'Noches a añadir (+) o quitar (−)', 'Noites a adicionar (+) ou retirar (−)'],
  addNight: ['Add a night', 'Añadir una noche', 'Adicionar uma noite'],
  removeNight: ['Remove a night', 'Quitar una noche', 'Retirar uma noite'],
  nightsRemovedNote: [
    'Removed nights stay open for a later invoice.',
    'Las noches quitadas quedan pendientes para otra factura.',
    'As noites retiradas ficam em aberto para outra fatura.',
  ],
  reasonNeededNights: [
    'Say why the nights change.',
    'Indica por qué cambian las noches.',
    'Diga por que as noites mudam.',
  ],
  nightsRow: [
    '{item}, {name}: {change} nights on this invoice',
    '{item}, {name}: {change} noches en esta factura',
    '{item}, {name}: {change} noites nesta fatura',
  ],
  footer: [
    'Rates, hours and pay are not changed.',
    'Tarifas, horas y pagos no cambian.',
    'Tarifas, horas e pagamentos não mudam.',
  ],
} as const satisfies Record<string, Triple>;

export type InvoiceExtraDaysCopyKey = keyof typeof copy;

export function invoiceExtraDaysText(
  locale: PortalLocale,
  key: InvoiceExtraDaysCopyKey,
  params: Record<string, string | number> = {},
): string {
  const text: string = copy[key][locale === 'es' ? 1 : locale === 'pt' ? 2 : 0];
  return text.replace(/\{(\w+)\}/gu, (match, name: string) =>
    params[name] === undefined ? match : String(params[name]),
  );
}
