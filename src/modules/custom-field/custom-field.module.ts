import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomFieldController } from '../../controllers/custom-field.controller.js';
import { CustomFieldDefinition } from '../../models/custom-field-definition.entity.js';
import { CustomFieldService } from '../../services/custom-field.service.js';
import { ProjectModule } from '../project/project.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([CustomFieldDefinition]), ProjectModule],
  controllers: [CustomFieldController],
  providers: [CustomFieldService],
  exports: [CustomFieldService],
})
export class CustomFieldModule {}
