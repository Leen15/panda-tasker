import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  StreamableFile,
} from '@nestjs/common';
import type { Request } from 'express';
import { UploadAttachmentDto } from '../dto/attachment.dto.js';
import { AttachmentService, type AttachmentResponse } from '../services/attachment.service.js';
import { CurrentActor, type Actor } from '../utils/actor.js';

@Controller()
export class AttachmentController {
  constructor(private readonly attachments: AttachmentService) {}
  @Get('tasks/:id/attachments')
  list(@Param('id', ParseUUIDPipe) id: string): Promise<AttachmentResponse[]> {
    return this.attachments.list(id);
  }
  @Post('tasks/:id/attachments')
  async upload(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() dto: UploadAttachmentDto,
    @Req() request: Request,
    @CurrentActor() actor: Actor
  ): Promise<AttachmentResponse> {
    try {
      return await this.attachments.upload(
        id,
        dto,
        request.iterator({ destroyOnReturn: false }),
        actor
      );
    } finally {
      // Drain rejected uploads without destroying the socket before the JSON error is sent.
      request.resume();
    }
  }
  @Get('attachments/:id/download')
  @Header('X-Content-Type-Options', 'nosniff')
  async download(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('inline') inline?: string
  ): Promise<StreamableFile> {
    const { attachment, stream } = await this.attachments.download(id);
    // Only passive raster formats and PDF may be displayed inline; HTML and SVG stay downloads.
    const isInline =
      inline === 'true' &&
      [
        'image/png',
        'image/jpeg',
        'image/gif',
        'image/webp',
        'image/avif',
        'image/bmp',
        'application/pdf',
      ].includes(attachment.mimeType);
    return new StreamableFile(stream, {
      type: isInline ? attachment.mimeType : 'application/octet-stream',
      length: Number(attachment.sizeBytes),
      disposition: `${isInline ? 'inline' : 'attachment'}; filename="download"; filename*=UTF-8''${encodeURIComponent(attachment.originalName).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16)}`)}`,
    });
  }
  @Delete('attachments/:id')
  @HttpCode(204)
  delete(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor): Promise<void> {
    return this.attachments.delete(id, actor);
  }
}
