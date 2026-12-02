import type { FormulaNode } from './types.js';

export function compileFormulaToSql(
  node: FormulaNode,
  resolveField: (key: string) => string
): string {
  const compile = (child: FormulaNode) => compileFormulaToSql(child, resolveField);
  switch (node.kind) {
    case 'number':
      return `('${node.value}'::numeric)`;
    case 'field':
      return `(${resolveField(node.key)})`;
    case 'unary':
      return `(-${compile(node.operand)})`;
    case 'binary': {
      const right = compile(node.right);
      return `(${compile(node.left)} ${node.op} ${node.op === '/' ? `(NULLIF(${right}, (0::numeric)))` : right})`;
    }
    case 'call': {
      const name =
        node.name === 'min' ? 'LEAST' : node.name === 'max' ? 'GREATEST' : node.name.toUpperCase();
      const args = node.args.map((arg, index) =>
        node.name === 'round' && index === 1 && arg.kind === 'number'
          ? `(${Number(arg.value)}::integer)`
          : compile(arg)
      );
      return `(${name}(${args.join(', ')}))`;
    }
  }
}
