import { User } from './user.entity.js';
import { ProjectMember } from './project-member.entity.js';
import { TaskAssignee } from './task-assignee.entity.js';
import { ImportReference } from './import-reference.entity.js';
import { CustomFieldDefinition } from './custom-field-definition.entity.js';
import { CustomFieldValue } from './custom-field-value.entity.js';
import { ListColumn } from './list-column.entity.js';
import { ListStatus } from './list-status.entity.js';
import { ProjectTag } from './project-tag.entity.js';
import { Project } from './project.entity.js';
import { ProjectCode } from './project-code.entity.js';
import { TaskCode } from './task-code.entity.js';
import { TaskActivity } from './task-activity.entity.js';
import { TaskAttachment } from './task-attachment.entity.js';
import { TaskComment } from './task-comment.entity.js';
import { TaskList } from './task-list.entity.js';
import { TaskTag } from './task-tag.entity.js';
import { Task } from './task.entity.js';

import { NotificationDelivery } from './notification-delivery.entity.js';
import { SystemSetting } from './system-setting.entity.js';

export const ENTITIES = [
  NotificationDelivery,
  SystemSetting,
  User,
  ProjectMember,
  TaskAssignee,
  ImportReference,
  Project,
  ProjectCode,
  TaskCode,
  TaskList,
  ListStatus,
  ProjectTag,
  Task,
  TaskTag,
  CustomFieldDefinition,
  CustomFieldValue,
  ListColumn,
  TaskComment,
  TaskAttachment,
  TaskActivity,
];
