import { describe, expect, it } from 'vitest';
import { cleanQuery, numbers, oneOf } from '../src/core/query';
import { queryRules } from '../src/core/pageUrl';

describe('cleanQuery', () => {
  const rules = { a: oneOf(['1', '2']), flag: oneOf(['']), n: numbers(2, 3) };

  it('keeps only known arguments with values they take, the first of each, as written', () => {
    expect(cleanQuery('?a=1&b=2&flag&n=1,2.5', rules)).toBe('?a=1&flag&n=1,2.5');
    expect(cleanQuery('a=3&a=1', rules)).toBe('');
    expect(cleanQuery('?a=2&a=1&&n=1', rules)).toBe('?a=2');
    expect(cleanQuery('?flag=x&n=1,,2&n=1,2', rules)).toBe('');
    expect(cleanQuery('', rules)).toBe('');
    expect(cleanQuery('?toString=1&__proto__=1', rules)).toBe('');
  });
});

describe('the game’s query arguments', () => {
  const live = queryRules(false), dev = queryRules(true);

  it('takes the documented ones, with real values', () => {
    const ok = '?quality=high&preset=dusk&biome=californiaFoothills&cam=1,2,3,0,-5&debug=1&fire=hill-fire&engine=engine_lake&scene=trail';
    expect(cleanQuery(ok, live)).toBe(ok);
    expect(cleanQuery('?scene=free&quality=LOW', live)).toBe('?scene=free&quality=LOW');
  });

  it('drops the rest: unknown names, unknown values, debug off, and ?edit off the dev server', () => {
    expect(cleanQuery('?utm_source=x&quality=ultra&preset=noon&cam=1,2&debug=0&fire=nowhere&engine=garage&scene=nope', live)).toBe('');
    expect(cleanQuery('?edit=trail', live)).toBe('');
    expect(cleanQuery('?edit=trail', dev)).toBe('?edit=trail');
    expect(cleanQuery('?edit', dev)).toBe('?edit');
    expect(cleanQuery('?edit=nope', dev)).toBe('');
  });
});
