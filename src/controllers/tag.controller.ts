import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { CreateTagDto, MergeTagDto, UpdateTagDto } from '../dto/tag.dto.js';
import { TagService, type TagResponse } from '../services/tag.service.js';

@Controller()
export class TagController {
  constructor(private readonly tagService: TagService) {}

  @Get('projects/:projectId/tags')
  list(@Param('projectId', ParseUUIDPipe) projectId: string): Promise<TagResponse[]> {
    return this.tagService.list(projectId);
  }

  @Post('projects/:projectId/tags')
  create(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: CreateTagDto
  ): Promise<TagResponse> {
    return this.tagService.findOrCreate(projectId, dto);
  }

  @Patch('tags/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTagDto): Promise<TagResponse> {
    return this.tagService.update(id, dto);
  }

  @Delete('tags/:id')
  @HttpCode(204)
  delete(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.tagService.delete(id);
  }

  @Post('tags/:id/merge')
  merge(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MergeTagDto): Promise<TagResponse> {
    return this.tagService.merge(id, dto.targetTagId);
  }
}
