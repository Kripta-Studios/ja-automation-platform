import type { PortalLocale } from '$lib/portal-i18n';

/**
 * Copy of "Currency" on the page of a saved draft (fx review 2026-12-09): change the rate of
 * this one invoice, or go back to the project currency. Plain words for the owner, en/es/pt.
 * `{name}` placeholders are filled by `draftCurrencyText`.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  title: ['Currency', 'Moneda', 'Moeda'],
  inProject: [
    'This draft is in {currency}, the project currency.',
    'Este borrador está en {currency}, la moneda del proyecto.',
    'Este rascunho está em {currency}, a moeda do projeto.',
  ],
  inOther: [
    'This draft is in {currency}. The project stays in {project}.',
    'Este borrador está en {currency}. El proyecto sigue en {project}.',
    'Este rascunho está em {currency}. O projeto continua em {project}.',
  ],
  rebuildNote: [
    'Changing the currency rebuilds this draft with the latest approved hours and rates. Your other changes on this draft stay.',
    'Al cambiar la moneda, este borrador se rehace con las horas y tarifas aprobadas más recientes. Tus otros cambios en este borrador se mantienen.',
    'Ao mudar a moeda, este rascunho é refeito com as horas e tarifas aprovadas mais recentes. As suas outras alterações neste rascunho mantêm-se.',
  ],
  typedRatesNote: [
    'Rates you typed on this draft are converted to the new currency. A rate typed on a line of this page is removed (its hours stay). Check the lines afterwards.',
    'Las tarifas que escribiste en este borrador se convierten a la nueva moneda. Una tarifa escrita en una línea de esta página se quita (sus horas se mantienen). Revisa las líneas después.',
    'As tarifas que escreveu neste rascunho são convertidas para a nova moeda. Uma tarifa escrita numa linha desta página é removida (as horas mantêm-se). Verifique as linhas depois.',
  ],
  changed: ['Currency changed.', 'Moneda cambiada.', 'Moeda alterada.'],
  ratesConverted: [
    'Typed rates converted to {currency}: {count}.',
    'Tarifas escritas convertidas a {currency}: {count}.',
    'Tarifas escritas convertidas para {currency}: {count}.',
  ],
  ratesRemoved: [
    'Typed rates removed: {count}. Their hours and descriptions stay.',
    'Tarifas escritas quitadas: {count}. Sus horas y descripciones se mantienen.',
    'Tarifas escritas removidas: {count}. As horas e descrições mantêm-se.',
  ],
  rateChanged: [
    'The proposed rate has changed. Look at the new rate and apply again.',
    'El tipo propuesto ha cambiado. Mira el nuevo tipo y vuelve a aplicarlo.',
    'A taxa proposta mudou. Veja a nova taxa e aplique de novo.',
  ],
  staleUnconfirmed: [
    'This rate is several days old. Tick the box to confirm it.',
    'Este tipo tiene varios días. Marca la casilla para confirmarlo.',
    'Esta taxa tem vários dias. Marque a caixa para a confirmar.',
  ],
  rateRequired: [
    'There is no published rate for this currency. Type the rate you want to use.',
    'No hay un tipo publicado para esta moneda. Escribe el tipo que quieres usar.',
    'Não há uma taxa publicada para esta moeda. Escreva a taxa que quer usar.',
  ],
  failed: [
    'The currency could not be changed. Reload the page and try again.',
    'No se pudo cambiar la moneda. Recarga la página y vuelve a intentarlo.',
    'Não foi possível mudar a moeda. Recarregue a página e tente de novo.',
  ],
} satisfies Record<string, Triple>;

export type DraftCurrencyCopyKey = keyof typeof copy;

const index: Record<PortalLocale, 0 | 1 | 2> = { en: 0, es: 1, pt: 2 };

export function draftCurrencyText(
  locale: PortalLocale,
  key: DraftCurrencyCopyKey,
  params: Record<string, string | number> = {},
): string {
  const text = copy[key][index[locale] ?? 0];
  return text.replace(/\{(\w+)\}/gu, (match, name: string) => (name in params ? String(params[name]) : match));
}

export const draftCurrencyCopyKeys = Object.keys(copy) as DraftCurrencyCopyKey[];
