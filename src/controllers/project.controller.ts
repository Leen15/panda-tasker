import {
  WorkspaceOverviewService,
  type WorkspaceOverview,
} from '../services/workspace-overview.service.js';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseBoolPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CreateProjectDto, MoveDto, UpdateProjectDto } from '../dto/project.dto.js';
import { ProjectService, type ProjectResponse } from '../services/project.service.js';

@Controller('projects')
export class ProjectController {
  constructor(
    private readonly projectService: ProjectService,
    private readonly overview: WorkspaceOverviewService
  ) {}

  @Get('overview')
  getOverview(): Promise<WorkspaceOverview> {
    return this.overview.get();
  }

  @Get()
  list(
    @Query('includeArchived', new ParseBoolPipe({ optional: true })) includeArchived?: boolean
  ): Promise<ProjectResponse[]> {
    return this.projectService.list(includeArchived);
  }

  @Post()
  create(@Body() dto: CreateProjectDto): Promise<ProjectResponse> {
    return this.projectService.create(dto);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string): Promise<ProjectResponse> {
    return this.projectService.get(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProjectDto
  ): Promise<ProjectResponse> {
    return this.projectService.update(id, dto);
  }

  @Post(':id/archive')
  archive(@Param('id', ParseUUIDPipe) id: string): Promise<ProjectResponse> {
    return this.projectService.setArchived(id, true);
  }

  @Post(':id/unarchive')
  unarchive(@Param('id', ParseUUIDPipe) id: string): Promise<ProjectResponse> {
    return this.projectService.setArchived(id, false);
  }

  @Post(':id/move')
  move(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MoveDto): Promise<ProjectResponse> {
    return this.projectService.move(id, dto.anchor);
  }
}
