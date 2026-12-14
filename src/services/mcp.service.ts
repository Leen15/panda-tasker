import { Injectable, Logger, ValidationPipe, type Type } from '@nestjs/common';
import { Readable } from 'node:stream';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import {
  ChangeAssigneesDto,
  CreateTaskDto,
  UpdateTaskDto,
  MoveTaskDto,
  DuplicateTaskDto,
  ChangeTagsDto,
  CommentDto,
  TaskQueryDto,
} from '../dto/task.dto.js';
import { UploadAttachmentDto } from '../dto/attachment.dto.js';
import { attachmentMaxBytes } from './storage/storage-provider.js';
import { actorContext } from '../utils/actor.js';
import type { Actor } from '../utils/actor.js';
import { ActivityOrigin } from '../models/task-activity.entity.js';
import { AppException, AppBadRequestException } from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';
import { ProjectService } from './project.service.js';
import { ListService } from './list.service.js';
import { TagService } from './tag.service.js';
import { CustomFieldService } from './custom-field.service.js';
import { TaskService } from './task.service.js';
import { TaskQueryService } from './task-query.service.js';
import { CommentService } from './comment.service.js';
import { ActivityService } from './activity.service.js';
import { UserService } from './user.service.js';
import { AssigneeService } from './assignee.service.js';
import { AttachmentService } from './attachment.service.js';

const UUID = { type: 'string', format: 'uuid' };
const PROJECT_REFERENCE = {
  anyOf: [UUID, { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9]{0,5}$' }],
};
const TASK_REFERENCE = {
  anyOf: [UUID, { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9]{0,5}-[1-9][0-9]{0,18}$' }],
};
const TEXT = { type: 'string' };
const BOOL = { type: 'boolean' };
const DATE = { type: ['string', 'null'], format: 'date' };
const ids = { type: 'array', items: UUID, maxItems: 500 };
const choice = (...values: string[]) => ({ type: 'string', enum: values });
const object = (properties: Record<string, object>, required: string[] = []) => ({
  type: 'object' as const,
  properties,
  required,
  additionalProperties: false,
});
const anchor = object({
  previousId: { ...UUID, type: ['string', 'null'] },
  nextId: { ...UUID, type: ['string', 'null'] },
});
const taskProperties = {
  parentId: { ...UUID, type: ['string', 'null'] },
  assigneeIds: ids,
  title: { ...TEXT, minLength: 1, maxLength: 500 },
  description: { ...TEXT, maxLength: 200000 },
  statusId: UUID,
  startDate: DATE,
  dueDate: DATE,
  values: {
    type: 'object',
    propertyNames: { format: 'uuid' },
    additionalProperties: { type: ['string', 'boolean', 'null'] },
  },
};
const querySchema = object({
  assigneeIds: ids,
  assignedToMe: BOOL,
  search: { ...TEXT, maxLength: 200 },
  statusIds: ids,
  statusCategory: choice('active', 'completed'),
  tagIds: ids,
  tagMode: choice('any', 'all', 'none'),
  dueFrom: { type: 'string', format: 'date' },
  dueTo: { type: 'string', format: 'date' },
  hasDueDate: BOOL,
  fieldFilters: {
    type: 'array',
    items: object(
      {
        fieldId: UUID,
        op: choice('eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains', 'is_empty', 'is_not_empty'),
        value: { type: ['string', 'boolean', 'null'] },
      },
      ['fieldId', 'op']
    ),
  },
  archived: choice('exclude', 'only', 'include'),
  sort: {
    type: 'array',
    items: object({ column: { ...TEXT, minLength: 1 }, direction: choice('asc', 'desc') }, [
      'column',
      'direction',
    ]),
  },
  groupByStatus: BOOL,
  limit: { type: 'integer', minimum: 1, maximum: 1000 },
  offset: { type: 'integer', minimum: 0 },
});
type Args = Record<string, unknown>;
type Definition = Tool & { run: (args: Args, actor: Actor) => Promise<unknown> };

@Injectable()
export class McpService {
  private readonly logger = new Logger(McpService.name);
  private readonly validator = new AjvJsonSchemaValidator();
  private readonly pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    exceptionFactory: () =>
      new AppBadRequestException(ErrorCode.VALIDATION_FAILED, 'Invalid tool input'),
  });
  private readonly tools: Definition[];

  constructor(
    projects: ProjectService,
    lists: ListService,
    tags: TagService,
    fields: CustomFieldService,
    tasks: TaskService,
    queries: TaskQueryService,
    comments: CommentService,
    activity: ActivityService,
    attachments: AttachmentService,
    users: UserService,
    assignees: AssigneeService
  ) {
    const dto = <T>(type: Type<T>, value: unknown): Promise<T> =>
      this.pipe.transform(value, { type: 'body', metatype: type }) as Promise<T>;
    const id = (args: Args, key: string) => args[key] as string;
    const define = (
      name: string,
      description: string,
      inputSchema: Tool['inputSchema'],
      run: Definition['run'],
      readOnly = false
    ): Definition => ({
      name,
      description,
      inputSchema,
      run: async (args, actor) => {
        const resolved = { ...args };
        if (typeof args.projectId === 'string')
          resolved.projectId = await projects.resolveReference(args.projectId);
        if (typeof args.taskId === 'string')
          resolved.taskId = await tasks.resolveReference(args.taskId);
        return run(resolved, actor);
      },
      annotations: { readOnlyHint: readOnly, destructiveHint: !readOnly, openWorldHint: false },
    });
    this.tools = [
      define(
        'list_members',
        'List active members and administrators assignable in a project.',
        object({ projectId: PROJECT_REFERENCE }, ['projectId']),
        (a) => users.members(id(a, 'projectId')),
        true
      ),
      define(
        'change_task_assignees',
        'Set, add or remove task assignees. Only active project members and administrators are assignable.',
        object({ taskId: TASK_REFERENCE, change: object({ set: ids, add: ids, remove: ids }) }, [
          'taskId',
          'change',
        ]),
        async (a, actor) => {
          await assignees.change(id(a, 'taskId'), await dto(ChangeAssigneesDto, a.change), actor);
          return tasks.get(id(a, 'taskId'));
        }
      ),
      define(
        'list_projects',
        'List projects, optionally including archived projects.',
        object({ includeArchived: BOOL }),
        (a) => projects.list(a.includeArchived === true),
        true
      ),
      define(
        'list_lists',
        'List lists and their statuses and columns within one project.',
        object({ projectId: PROJECT_REFERENCE, includeArchived: BOOL }, ['projectId']),
        (a) => lists.listByProject(id(a, 'projectId'), a.includeArchived === true),
        true
      ),
      define(
        'list_statuses',
        'List the statuses belonging to one list.',
        object({ listId: UUID }, ['listId']),
        async (a) => (await lists.get(id(a, 'listId'))).statuses,
        true
      ),
      define(
        'list_tags',
        'List project tags and task counts.',
        object({ projectId: PROJECT_REFERENCE }, ['projectId']),
        (a) => tags.list(id(a, 'projectId')),
        true
      ),
      define(
        'list_fields',
        'List project custom field definitions, types, options and formulas.',
        object({ projectId: PROJECT_REFERENCE, includeArchived: BOOL }, ['projectId']),
        (a) => fields.list(id(a, 'projectId'), a.includeArchived !== false),
        true
      ),
      define(
        'query_tasks',
        'Query tasks in one list with combined filters (including a task code in search), pagination, sorting and backend totals over all matches. Decimal values are strings.',
        object({ listId: UUID, query: querySchema }, ['listId']),
        async (a) => queries.query(id(a, 'listId'), await dto(TaskQueryDto, a.query ?? {})),
        true
      ),
      define(
        'get_task',
        'Get task detail by code (for example PNT-123) or UUID, including description, custom values, comments, activity and attachment metadata.',
        object({ taskId: TASK_REFERENCE }, ['taskId']),
        async (a) => ({
          task: await tasks.get(id(a, 'taskId')),
          comments: await comments.list(id(a, 'taskId')),
          activity: await activity.listForTask(id(a, 'taskId')),
          attachments: await attachments.list(id(a, 'taskId')),
        }),
        true
      ),
      define(
        'create_task',
        'Create a task with status, tags, dates, sanitized HTML description and custom values keyed by field UUID. Send decimals as strings. Optional notifySelf (default false) includes the actor in creation email recipients, subject to their email preferences and project access; useful for unattended automations acting as the assignee.',
        object(
          {
            listId: UUID,
            ...taskProperties,
            tagIds: ids,
            anchor,
            notifySelf: { ...BOOL, default: false },
          },
          ['listId', 'title']
        ),
        async ({ notifySelf, ...input }, actor) =>
          tasks.create(await dto(CreateTaskDto, input), actor, undefined, {
            notifySelf: notifySelf === true,
          })
      ),
      define(
        'update_task',
        'Update task properties. Custom values are keyed by field UUID; null clears a value. Use change_task_tags to add or remove tags.',
        object({ taskId: TASK_REFERENCE, changes: object(taskProperties) }, ['taskId', 'changes']),
        async (a, actor) =>
          tasks.update(id(a, 'taskId'), await dto(UpdateTaskDto, a.changes), actor)
      ),
      define(
        'change_task_tags',
        'Add or remove project tags without changing unrelated tags.',
        object({ taskId: TASK_REFERENCE, change: object({ add: ids, remove: ids }) }, [
          'taskId',
          'change',
        ]),
        async (a, actor) =>
          tasks.changeTags(id(a, 'taskId'), await dto(ChangeTagsDto, a.change), actor)
      ),
      define(
        'upload_task_attachment',
        'Upload an attachment to a task using raw base64-encoded file bytes (no data URI prefix). Maximum file size is ATTACHMENT_MAX_BYTES (20 MiB by default). Reuses the REST attachment storage, permissions and activity log.',
        object(
          {
            taskId: TASK_REFERENCE,
            name: { ...TEXT, minLength: 1, maxLength: 255 },
            mimeType: { ...TEXT, maxLength: 160 },
            contentBase64: { ...TEXT, minLength: 4 },
          },
          ['taskId', 'name', 'mimeType', 'contentBase64']
        ),
        async (a, actor) => {
          const encoded = a.contentBase64 as string;
          const maxBytes = attachmentMaxBytes();
          if (encoded.length > Math.ceil(maxBytes / 3) * 4)
            throw new AppException(
              413,
              ErrorCode.ATTACHMENT_TOO_LARGE,
              'Attachment exceeds the configured size limit'
            );
          if (encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
            throw new AppBadRequestException(
              ErrorCode.VALIDATION_FAILED,
              'contentBase64 must be canonical base64 without a data URI prefix'
            );
          const data = Buffer.from(encoded, 'base64');
          if (!data.length || data.toString('base64') !== encoded)
            throw new AppBadRequestException(
              ErrorCode.VALIDATION_FAILED,
              'contentBase64 must be canonical base64 without a data URI prefix'
            );
          if (data.length > maxBytes)
            throw new AppException(
              413,
              ErrorCode.ATTACHMENT_TOO_LARGE,
              'Attachment exceeds the configured size limit'
            );
          return attachments.upload(
            id(a, 'taskId'),
            await dto(UploadAttachmentDto, { name: a.name, mimeType: a.mimeType }),
            Readable.from([data]),
            actor
          );
        }
      ),
      define(
        'add_comment',
        'Add a sanitized rich text HTML comment as the authenticated actor.',
        object({ taskId: TASK_REFERENCE, body: { ...TEXT, minLength: 1, maxLength: 100000 } }, [
          'taskId',
          'body',
        ]),
        async (a, actor) =>
          comments.create(id(a, 'taskId'), (await dto(CommentDto, { body: a.body })).body, actor)
      ),
      define(
        'move_task',
        'Move or reorder a task, including its subtasks. Without a destination status, map by name, then category, then first status. Cross-project moves preserve compatible metadata; conflicting field settings or assignees without destination access abort the move.',
        object(
          { taskId: TASK_REFERENCE, destination: object({ listId: UUID, statusId: UUID, anchor }) },
          ['taskId', 'destination']
        ),
        async (a, actor) =>
          tasks.move(id(a, 'taskId'), await dto(MoveTaskDto, a.destination), actor)
      ),
      define(
        'delete_task',
        'Permanently delete a task and its subtasks, comments and attachments.',
        object({ taskId: TASK_REFERENCE }, ['taskId']),
        async (a) => {
          await tasks.delete(id(a, 'taskId'));
          return { deleted: true };
        }
      ),
      define(
        'duplicate_task',
        'Duplicate task properties, tags and custom values without comments, attachments or prior history.',
        object({ taskId: TASK_REFERENCE, title: { ...TEXT, maxLength: 500 } }, ['taskId']),
        async (a, actor) =>
          tasks.duplicate(
            id(a, 'taskId'),
            await dto(DuplicateTaskDto, a.title === undefined ? {} : { title: a.title }),
            actor
          )
      ),
      define(
        'archive_task',
        'Archive or restore a task. Archived tasks remain queryable.',
        object({ taskId: TASK_REFERENCE, archived: BOOL }, ['taskId', 'archived']),
        (a, actor) => tasks.setArchived(id(a, 'taskId'), a.archived === true, actor)
      ),
      define(
        'bulk_status',
        'Atomically change status for up to 500 tasks in one project. Selections across lists require statusByList (list UUID to status UUID).',
        object(
          {
            taskIds: { ...ids, minItems: 1 },
            statusId: UUID,
            statusByList: {
              type: 'object',
              propertyNames: { format: 'uuid' },
              additionalProperties: UUID,
            },
          },
          ['taskIds']
        ),
        (a, actor) =>
          tasks.bulk(
            a.taskIds as string[],
            {
              type: 'set_status',
              statusId: a.statusId as string | undefined,
              statusByList: a.statusByList as Record<string, string> | undefined,
            },
            actor
          )
      ),
    ];
    // Compile once; every request gets its own stateless protocol server.
    for (const tool of this.tools) this.validator.getValidator(tool.inputSchema);
  }

  createServer(actor: Actor): Server {
    const server = new Server(
      { name: 'panda-tasker', version: '0.3.0' },
      { capabilities: { tools: {} } }
    );
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: this.tools.map(({ run: _run, ...tool }) => tool),
    }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const started = performance.now();
      const tool = this.tools.find((item) => item.name === request.params.name);
      const prefix = `[MCP-${tool?.name ?? 'unknown'}]`;
      this.logger.log(`${prefix} Started`);
      try {
        if (!tool) throw new AppBadRequestException(ErrorCode.VALIDATION_FAILED, 'Unknown tool');
        const args = request.params.arguments ?? {};
        const result = this.validator.getValidator(tool.inputSchema)(args);
        if (!result.valid)
          throw new AppBadRequestException(ErrorCode.VALIDATION_FAILED, 'Invalid tool input', {
            validation: result.errorMessage,
          });
        const value = await actorContext.run(actor, () =>
          tool.run(args, { ...actor, origin: ActivityOrigin.MCP })
        );
        this.logger.log(`${prefix} Completed in ${(performance.now() - started).toFixed(1)}ms`);
        return { content: [{ type: 'text' as const, text: JSON.stringify(value) }] };
      } catch (error) {
        const message = `${prefix} Failed in ${(performance.now() - started).toFixed(1)}ms`;
        if (error instanceof AppException) this.logger.warn(`${message} ${error.errorCode}`);
        else this.logger.error(message);
        const body =
          error instanceof AppException
            ? error.getResponse()
            : { errorCode: 'INTERNAL_ERROR', message: 'Tool execution failed' };
        return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify(body) }] };
      }
    });
    return server;
  }
}
