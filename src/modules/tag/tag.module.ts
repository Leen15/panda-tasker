import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TagController } from '../../controllers/tag.controller.js';
import { ProjectTag } from '../../models/project-tag.entity.js';
import { TagService } from '../../services/tag.service.js';
import { ProjectModule } from '../project/project.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([ProjectTag]), ProjectModule],
  controllers: [TagController],
  providers: [TagService],
  exports: [TagService],
})
export class TagModule {}
