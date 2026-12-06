import type { PortalLocale } from '../portal-i18n';

export function forecastExplanation(locale: PortalLocale, key: string) {
  const copy = {
    en: {
      etc: 'Remaining labor cost plus the unused expense budget (or travel budget when no expense budget is set).',
      eac: 'Direct cost to date plus the estimate to complete.',
      margin: 'Expected revenue at completion minus expected cost at completion.',
      profit: 'Revenue candidate minus approved direct cost.',
      wip: 'Pending labor value plus pending expense value.',
      budget: 'Cost used divided by budget, multiplied by 100.',
      hours: 'Approved hours divided by the labor hours budget, multiplied by 100.',
      plan: 'Person plans take precedence. Remaining hours are calculated per person, or for the project when there are no person plans.',
    },
    es: {
      etc: 'Coste laboral pendiente más el presupuesto de gastos sin utilizar (o de viajes si no hay presupuesto de gastos).',
      eac: 'Coste directo hasta la fecha más el coste pendiente estimado.',
      margin: 'Ingresos previstos al finalizar menos coste previsto al finalizar.',
      profit: 'Ingresos candidatos menos coste directo aprobado.',
      wip: 'Valor de horas pendientes más valor de gastos pendientes.',
      budget: 'Coste utilizado dividido por el presupuesto, multiplicado por 100.',
      hours: 'Horas aprobadas divididas por el presupuesto de horas, multiplicado por 100.',
      plan: 'Los planes individuales tienen prioridad. Las horas restantes se calculan por persona o, si no hay planes individuales, para el proyecto.',
    },
    pt: {
      etc: 'Custo de trabalho restante mais o orçamento de despesas disponível (ou de viagens quando não há orçamento de despesas).',
      eac: 'Custo direto até hoje mais o custo estimado restante.',
      margin: 'Receita prevista na conclusão menos o custo previsto na conclusão.',
      profit: 'Receita candidata menos o custo direto aprovado.',
      wip: 'Valor do trabalho pendente mais o valor das despesas pendentes.',
      budget: 'Custo utilizado dividido pelo orçamento, multiplicado por 100.',
      hours: 'Horas aprovadas divididas pelo orçamento de horas, multiplicado por 100.',
      plan: 'Os planos individuais têm prioridade. As horas restantes são calculadas por pessoa ou, sem planos individuais, para o projeto.',
    },
  }[locale];
  switch (key) {
    case 'etc-direct-cost':
      return copy.etc;
    case 'eac-direct-cost':
      return copy.eac;
    case 'expected-final-margin':
      return copy.margin;
    case 'contribution':
      return copy.profit;
    case 'unapproved-wip':
      return copy.wip;
    case 'travel-budget-used':
    case 'expense-budget-used':
      return copy.budget;
    case 'hours-consumed':
      return copy.hours;
    default:
      return copy.plan;
  }
}

const fields = {
  'ETC labor cost': [
    'Remaining labor cost',
    'Coste laboral pendiente',
    'Custo de trabalho restante',
  ],
  'Unused expense budget': [
    'Unused expense budget',
    'Presupuesto de gastos disponible',
    'Orçamento de despesas disponível',
  ],
  'Revenue at completion': [
    'Revenue at completion',
    'Ingresos previstos al finalizar',
    'Receita prevista na conclusão',
  ],
  'Labor budget': ['Labor hours budget', 'Horas presupuestadas', 'Orçamento de horas'],
} as const;

export function forecastLabel(
  locale: PortalLocale,
  label: string,
  translate: (label: string) => string,
) {
  const values = fields[label as keyof typeof fields];
  return values?.[locale === 'es' ? 1 : locale === 'pt' ? 2 : 0] ?? translate(label);
}
