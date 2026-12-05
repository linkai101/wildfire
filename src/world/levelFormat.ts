/**
 * Serialise a level the way level.json is written by hand: two-space
 * indent, short arrays of numbers or strings kept on one line, so saves from
 * the editor give small, readable diffs. Pure.
 */

/** Arrays of primitives up to this many characters stay on one line. */
const INLINE_MAX = 100;

export function formatLevelJson(value: unknown): string {
  return `${format(value, '')}\n`;
}

/** Round to millimetres: gizmo drags produce long floats nobody needs. */
export function roundCoord(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function format(v: unknown, indent: string): string {
  if (Array.isArray(v)) {
    if (v.length === 0) return '[]';
    if (v.every((x) => x === null || typeof x !== 'object')) {
      const line = `[${v.map((x) => JSON.stringify(x)).join(', ')}]`;
      if (line.length <= INLINE_MAX) return line;
    }
    const inner = indent + '  ';
    return `[\n${v.map((x) => inner + format(x, inner)).join(',\n')}\n${indent}]`;
  }
  if (v !== null && typeof v === 'object') {
    const entries = Object.entries(v).filter(([, x]) => x !== undefined);
    if (entries.length === 0) return '{}';
    const inner = indent + '  ';
    return `{\n${entries.map(([k, x]) => `${inner}${JSON.stringify(k)}: ${format(x, inner)}`).join(',\n')}\n${indent}}`;
  }
  return JSON.stringify(v);
}
