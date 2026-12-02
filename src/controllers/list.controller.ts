import { MoveListDto } from '../dto/list.dto.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseBoolPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  CreateListDto,
  CreateStatusDto,
  DeleteStatusDto,
  UpdateColumnDto,
  UpdateListDto,
  UpdateStatusDto,
} from '../dto/list.dto.js';
import {
  ListService,
  type ColumnResponse,
  type ListResponse,
  type StatusResponse,
} from '../services/list.service.js';
import { CurrentActor, type Actor } from '../utils/actor.js';

@Controller()
export class ListController {
  constructor(private readonly listService: ListService) {}

  @Get('projects/:projectId/lists')
  listByProject(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query('includeArchived', new ParseBoolPipe({ optional: true })) includeArchived?: boolean
  ): Promise<ListResponse[]> {
    return this.listService.listByProject(projectId, includeArchived);
  }

  @Post('lists')
  create(@Body() dto: CreateListDto): Promise<ListResponse> {
    return this.listService.create(dto);
  }

  @Get('lists/:id')
  get(@Param('id', ParseUUIDPipe) id: string): Promise<ListResponse> {
    return this.listService.get(id);
  }

  @Patch('lists/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateListDto
  ): Promise<ListResponse> {
    return this.listService.update(id, dto);
  }

  @Post('lists/:id/archive')
  archive(@Param('id', ParseUUIDPipe) id: string): Promise<ListResponse> {
    return this.listService.setArchived(id, true);
  }

  @Post('lists/:id/unarchive')
  unarchive(@Param('id', ParseUUIDPipe) id: string): Promise<ListResponse> {
    return this.listService.setArchived(id, false);
  }

  @Post('lists/:id/move')
  move(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MoveListDto,
    @CurrentActor() actor: Actor
  ): Promise<ListResponse> {
    return this.listService.move(id, dto.anchor ?? {}, dto.projectId, actor);
  }

  @Post('lists/:id/statuses')
  createStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateStatusDto
  ): Promise<StatusResponse> {
    return this.listService.createStatus(id, dto);
  }

  @Patch('statuses/:id')
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStatusDto
  ): Promise<StatusResponse> {
    return this.listService.updateStatus(id, dto);
  }

  @Post('statuses/:id/delete')
  @HttpCode(204)
  deleteStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DeleteStatusDto,
    @CurrentActor() actor: Actor
  ): Promise<void> {
    return this.listService.deleteStatus(id, dto.replacementStatusId, actor);
  }

  @Delete('statuses/:id')
  @HttpCode(204)
  deleteUnusedStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: Actor
  ): Promise<void> {
    return this.listService.deleteStatus(id, undefined, actor);
  }

  @Patch('lists/:listId/columns/:columnId')
  updateColumn(
    @Param('listId', ParseUUIDPipe) listId: string,
    @Param('columnId', ParseUUIDPipe) columnId: string,
    @Body() dto: UpdateColumnDto
  ): Promise<ColumnResponse> {
    return this.listService.updateColumn(listId, columnId, dto);
  }
}
