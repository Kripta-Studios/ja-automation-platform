/**
 * "Tax on hours" project switch (R0 N2, owner call 2026-12-04): the owner turns the tax on,
 * names it and types the percent. The tax profile behind it is created on save; the words
 * "tax profile" only appear under the advanced choice.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  label: ['Tax on hours', 'Impuesto sobre las horas', 'Imposto sobre as horas'],
  help: [
    'Added to hours lines only. Expenses and per diem are never taxed.',
    'Se añade solo a las líneas de horas. Gastos y viáticos nunca llevan impuesto.',
    'Aplica-se só às linhas de horas. Despesas e diárias nunca têm imposto.',
  ],
  name: ['Name on the invoice', 'Nombre en la factura', 'Nome na fatura'],
  percent: ['Percent', 'Porcentaje', 'Percentagem'],
  advanced: [
    'Other tax profiles (advanced)',
    'Otros perfiles fiscales (avanzado)',
    'Outros perfis fiscais (avançado)',
  ],
} as const satisfies Record<string, Triple>;

export type HoursTaxCopyKey = keyof typeof copy;

export function hoursTaxText(locale: 'en' | 'es' | 'pt' | string, key: HoursTaxCopyKey): string {
  const index = locale === 'es' ? 1 : locale === 'pt' ? 2 : 0;
  return copy[key][index];
}

export const hoursTaxCopyKeys = Object.keys(copy) as HoursTaxCopyKey[];

/** 850 basis points -> "8.5" (integer arithmetic; the form shows what the owner typed). */
export function basisPointsToPercent(basisPoints: number): string {
  const whole = Math.trunc(basisPoints / 100);
  const fraction = String(basisPoints % 100)
    .padStart(2, '0')
    .replace(/0+$/u, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}
