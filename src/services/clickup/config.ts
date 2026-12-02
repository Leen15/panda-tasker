import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import type { ImportConfig } from './types.js';
const text = { type: 'string', minLength: 1, maxLength: 160 };
const uuid = { type: 'string', format: 'uuid' };
const object = (properties: Record<string, object>, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const destination = object(
  { key: { ...text, pattern: '^[a-zA-Z0-9_-]{1,64}$' }, name: text, id: uuid },
  ['key', 'name']
);
const schema = object(
  {
    assigneeMapping: {
      type: 'object',
      additionalProperties: { type: ['string', 'null'], format: 'email' },
    },
    workspaceId: { ...text, pattern: '^[0-9]+$' },
    subtasks: { enum: ['nest', 'flatten', 'exclude'] },
    lists: {
      type: 'array',
      minItems: 1,
      items: object(
        {
          sourceListId: { ...text, pattern: '^[0-9]+$' },
          project: destination,
          list: destination,
          statusMapping: {
            type: 'object',
            additionalProperties: object({
              id: uuid,
              name: { ...text, maxLength: 100 },
              category: { enum: ['active', 'completed'] },
              color: { ...text, maxLength: 32 },
            }),
          },
          fieldMapping: {
            type: 'object',
            additionalProperties: object({
              id: uuid,
              name: { ...text, maxLength: 120 },
              type: { enum: ['text', 'number', 'currency', 'date', 'checkbox', 'select'] },
              skip: { type: 'boolean' },
            }),
          },
        },
        ['sourceListId', 'project', 'list']
      ),
    },
  },
  ['workspaceId', 'lists']
);
export function parseImportConfig(input: unknown): ImportConfig {
  const result = new AjvJsonSchemaValidator().getValidator<ImportConfig>(schema)(input);
  if (!result.valid) throw new Error(`Invalid ClickUp import config: ${result.errorMessage}`);
  const config = input as ImportConfig;
  if (new Set(config.lists.map((list) => list.sourceListId)).size !== config.lists.length)
    throw new Error('Duplicate source list mapping');
  const destinations = new Map<string, string>();
  for (const mapping of config.lists) {
    for (const [key, value] of [
      [`project:${mapping.project.key}`, mapping.project],
      [`list:${mapping.project.key}:${mapping.list.key}`, mapping.list],
    ] as const) {
      const encoded = JSON.stringify(value);
      if (destinations.has(key) && destinations.get(key) !== encoded)
        throw new Error(`Conflicting destination: ${key}`);
      destinations.set(key, encoded);
    }
  }
  return { ...config, subtasks: config.subtasks ?? 'nest' };
}
