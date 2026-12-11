import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ChangeAssigneesDto,
  BulkTasksDto,
  ChangeTagsDto,
  CommentDto,
  CreateTaskDto,
  DuplicateTaskDto,
  MoveTaskDto,
  TaskQueryDto,
  TaskSearchDto,
  toBulkAction,
  UpdateTaskDto,
} from '../dto/task.dto.js';
import { ActivityService, type ActivityResponse } from '../services/activity.service.js';
import { CommentService, type CommentResponse } from '../services/comment.service.js';
import {
  TaskQueryService,
  type TaskQueryResult,
  type TaskRow,
} from '../services/task-query.service.js';
import { AssigneeService } from '../services/assignee.service.js';
import { AuthService } from '../services/auth.service.js';
import { TaskService, type TaskDetail } from '../services/task.service.js';
import { TaskSearchService, type TaskSearchPage } from '../services/task-search.service.js';
import { CurrentActor, type Actor } from '../utils/actor.js';

@Controller()
export class TaskController {
  constructor(
    private readonly assignees: AssigneeService,
    private readonly taskService: TaskService,
    private readonly queryService: TaskQueryService,
    private readonly commentService: CommentService,
    private readonly activityService: ActivityService,
    private readonly auth: AuthService,
    private readonly taskSearch: TaskSearchService
  ) {}

  @Get('context')
  context(@CurrentActor() actor: Actor) {
    return {
      actor: actor.name,
      userId: actor.userId,
      email: actor.email,
      name: actor.displayName ?? actor.name,
      isAdmin: actor.isAdmin === true,
      logoutUrl: this.auth.logoutUrl,
    };
  }

  // POST because the query carries structured filters; it does not change data.
  @Post('lists/:id/tasks/query')
  @HttpCode(200)
  query(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TaskQueryDto
  ): Promise<TaskQueryResult> {
    return this.queryService.query(id, dto);
  }

  @Post('tasks')
  create(@Body() dto: CreateTaskDto, @CurrentActor() actor: Actor): Promise<TaskDetail> {
    return this.taskService.create(dto, actor);
  }

  @Post('tasks/bulk')
  @HttpCode(200)
  bulk(
    @Body() dto: BulkTasksDto,
    @CurrentActor() actor: Actor
  ): Promise<{ tasks: TaskRow[]; deletedIds: string[] }> {
    return this.taskService.bulk(dto.taskIds, toBulkAction(dto.action), actor);
  }

  @Get('tasks/search')
  @Header('Cache-Control', 'private, no-store')
  search(@Query() dto: TaskSearchDto): Promise<TaskSearchPage> {
    return this.taskSearch.search(dto.q, dto.offset);
  }

  @Get('tasks/:id')
  get(@Param('id', ParseUUIDPipe) id: string): Promise<TaskDetail> {
    return this.taskService.get(id);
  }

  @Patch('tasks/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTaskDto,
    @CurrentActor() actor: Actor
  ): Promise<TaskDetail> {
    return this.taskService.update(id, dto, actor);
  }

  @Post('tasks/:id/assignees')
  async changeAssignees(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeAssigneesDto,
    @CurrentActor() actor: Actor
  ): Promise<TaskDetail> {
    await this.assignees.change(id, dto, actor);
    return this.taskService.get(id);
  }

  @Post('tasks/:id/tags')
  changeTags(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeTagsDto,
    @CurrentActor() actor: Actor
  ): Promise<TaskDetail> {
    return this.taskService.changeTags(id, dto, actor);
  }

  @Post('tasks/:id/move')
  move(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MoveTaskDto,
    @CurrentActor() actor: Actor
  ): Promise<TaskDetail> {
    return this.taskService.move(id, dto, actor);
  }

  @Post('tasks/:id/duplicate')
  duplicate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DuplicateTaskDto,
    @CurrentActor() actor: Actor
  ): Promise<TaskDetail> {
    return this.taskService.duplicate(id, dto, actor);
  }

  @Post('tasks/:id/archive')
  archive(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor
  ): Promise<TaskDetail> {
    return this.taskService.setArchived(id, true, actor);
  }

  @Post('tasks/:id/unarchive')
  unarchive(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor
  ): Promise<TaskDetail> {
    return this.taskService.setArchived(id, false, actor);
  }

  @Delete('tasks/:id')
  @HttpCode(204)
  delete(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.taskService.delete(id);
  }

  @Get('tasks/:id/activity')
  activity(@Param('id', ParseUUIDPipe) id: string): Promise<ActivityResponse[]> {
    return this.activityService.listForTask(id);
  }

  @Get('tasks/:id/comments')
  comments(@Param('id', ParseUUIDPipe) id: string): Promise<CommentResponse[]> {
    return this.commentService.list(id);
  }

  @Post('tasks/:id/comments')
  createComment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CommentDto,
    @CurrentActor() actor: Actor
  ): Promise<CommentResponse> {
    return this.commentService.create(id, dto.body, actor);
  }

  @Patch('comments/:id')
  updateComment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CommentDto,
    @CurrentActor() actor: Actor
  ): Promise<CommentResponse> {
    return this.commentService.update(id, dto.body, actor);
  }

  @Delete('comments/:id')
  @HttpCode(204)
  deleteComment(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor
  ): Promise<void> {
    return this.commentService.delete(id, actor);
  }
}
