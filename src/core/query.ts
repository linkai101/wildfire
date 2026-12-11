/**
 * Tidying a page's query string: only the arguments the game reads, each with
 * a value it takes, are kept (the first of each, as URLSearchParams.get reads
 * it), in the order given and spelled as given. Pure: no DOM.
 */

/** Argument name -> whether a value is one the game takes ('' for a bare `?name`). */
export type QueryRules = Record<string, (value: string) => boolean>;

/** `search` (with or without its "?") with every unknown, repeated or badly valued argument left out: "" or "?...". */
export function cleanQuery(search: string, rules: QueryRules): string {
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const pair of search.replace(/^\?/, '').split('&')) {
    if (!pair) continue;
    const entry = [...new URLSearchParams(pair)][0];
    if (!entry) continue;
    const [key, value] = entry;
    if (seen.has(key)) continue;
    seen.add(key);
    const ok = Object.hasOwn(rules, key) && rules[key](value);
    if (ok) kept.push(pair);
  }
  return kept.length ? `?${kept.join('&')}` : '';
}

/** A value from a list. */
export const oneOf =
  (values: Iterable<string>) =>
  (v: string): boolean =>
    new Set(values).has(v);

/** `min` to `max` finite numbers, comma-separated. */
export const numbers =
  (min: number, max: number) =>
  (v: string): boolean => {
    const parts = v.split(',');
    return parts.length >= min && parts.length <= max && parts.every((p) => p.trim() !== '' && Number.isFinite(Number(p)));
  };
