import { WorkspaceOverviewService } from '../../services/workspace-overview.service.js';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProjectController } from '../../controllers/project.controller.js';
import { Project } from '../../models/project.entity.js';
import { ProjectService } from '../../services/project.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Project])],
  controllers: [ProjectController],
  providers: [ProjectService, WorkspaceOverviewService],
  exports: [ProjectService],
})
export class ProjectModule {}
