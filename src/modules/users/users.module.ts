import { ActivityModule } from '../activity/activity.module.js';
import { AssigneeService } from '../../services/assignee.service.js';
import { Global, Module } from '@nestjs/common';
import { UserService } from '../../services/user.service.js';
import { AccessService } from '../../services/access.service.js';
import { UserController } from '../../controllers/user.controller.js';
@Global()
@Module({
  imports: [ActivityModule],
  providers: [UserService, AccessService, AssigneeService],
  controllers: [UserController],
  exports: [UserService, AccessService, AssigneeService],
})
export class UsersModule {}
