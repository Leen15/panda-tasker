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
import { CreateFieldDto, UpdateFieldDto } from '../dto/custom-field.dto.js';
import { CustomFieldService, type FieldResponse } from '../services/custom-field.service.js';

@Controller()
export class CustomFieldController {
  constructor(private readonly fieldService: CustomFieldService) {}

  @Get('projects/:projectId/fields')
  list(@Param('projectId', ParseUUIDPipe) projectId: string): Promise<FieldResponse[]> {
    return this.fieldService.list(projectId);
  }

  @Post('projects/:projectId/fields')
  create(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: CreateFieldDto
  ): Promise<FieldResponse> {
    return this.fieldService.create(projectId, dto);
  }

  @Patch('fields/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFieldDto
  ): Promise<FieldResponse> {
    return this.fieldService.update(id, dto);
  }

  @Post('fields/:id/archive')
  archive(@Param('id', ParseUUIDPipe) id: string): Promise<FieldResponse> {
    return this.fieldService.setArchived(id, true);
  }

  @Post('fields/:id/unarchive')
  unarchive(@Param('id', ParseUUIDPipe) id: string): Promise<FieldResponse> {
    return this.fieldService.setArchived(id, false);
  }

  @Delete('fields/:id')
  @HttpCode(204)
  delete(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.fieldService.delete(id);
  }
}
