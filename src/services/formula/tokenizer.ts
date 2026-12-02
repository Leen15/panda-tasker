import { FormulaError } from './types.js';

export interface Token {
  kind: 'number' | 'field' | 'name' | 'symbol' | 'end';
  value: string;
  position: number;
}

export function tokenize(source: string): Token[] {
  if (source.length > 1000)
    throw new FormulaError('FORMULA_TOO_COMPLEX', 'Source exceeds 1000 characters', 1000);
  const tokens: Token[] = [];
  let position = 0;
  while (position < source.length) {
    const rest = source.slice(position);
    const whitespace = /^\s+/.exec(rest);
    if (whitespace) {
      position += whitespace[0].length;
      continue;
    }
    const number = /^\d+(?:\.\d+)?/.exec(rest);
    const field = /^\{([a-z][a-z0-9_]{0,63})\}/.exec(rest);
    const name = /^[a-zA-Z]+/.exec(rest);
    const match = number ?? field ?? name;
    if (match) {
      tokens.push({
        kind: number ? 'number' : field ? 'field' : 'name',
        value: field ? field[1] : match[0],
        position,
      });
      position += match[0].length;
      continue;
    }
    if ('+-*/(),'.includes(source[position])) {
      tokens.push({ kind: 'symbol', value: source[position], position: position++ });
      continue;
    }
    throw new FormulaError('FORMULA_SYNTAX', 'Unexpected character', position);
  }
  tokens.push({ kind: 'end', value: '', position });
  return tokens;
}
