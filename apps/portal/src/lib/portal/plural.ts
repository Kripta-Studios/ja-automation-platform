/**
 * Plural choice for copy tables (triage item 34): "1 worker", never "1 workers" or
 * "1 expense(s)". Uses Intl.PluralRules for the page language, so Portuguese, Spanish and
 * English each follow their own rule. A copy table opts in by adding a "<key>One" entry.
 */
const rules = new Map<string, Intl.PluralRules>();

function tagFor(locale: string | undefined): string {
  return locale?.startsWith('es') ? 'es-ES' : locale?.startsWith('pt') ? 'pt-BR' : 'en-US';
}

/** True when `count` takes the singular ("one") form in `locale`. */
export function isPluralOne(locale: string | undefined, count: unknown): boolean {
  const value = typeof count === 'number' ? count : Number(count);
  if (count === undefined || count === null || count === '' || !Number.isFinite(value))
    return false;
  const tag = tagFor(locale);
  let rule = rules.get(tag);
  if (!rule) {
    rule = new Intl.PluralRules(tag);
    rules.set(tag, rule);
  }
  return rule.select(value) === 'one';
}

/**
 * The key to read: `<key>One` when the table has it and the count (params.count or
 * params.n) is singular in this language; otherwise `key`.
 */
export function pluralKey<K extends string>(
  locale: string | undefined,
  key: K,
  params: Readonly<Record<string, string | number>>,
  has: (candidate: string) => boolean,
): K {
  const count = params.count ?? params.n;
  const one = `${key}One`;
  // The "<key>One" texts spell the number ("1 despesa"), so they apply to exactly 1:
  // Portuguese plural rules also call 0 singular, which printed "1 despesa" for 0 rows.
  return Number(count) === 1 && isPluralOne(locale, count) && has(one) ? (one as K) : key;
}

/** Join the parts that are present with " · " (one space on each side, never "x· y"). */
export function joinParts(parts: ReadonlyArray<string | null | undefined | false>): string {
  return parts
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)
    .join(' · ');
}
