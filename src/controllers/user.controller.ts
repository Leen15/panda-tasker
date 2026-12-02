import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Put } from '@nestjs/common';
import { MembershipsDto, UpdateUserDto } from '../dto/user.dto.js';
import { UserService } from '../services/user.service.js';
@Controller()
export class UserController {
  constructor(private readonly users: UserService) {}
  @Get('users') list() {
    return this.users.list();
  }
  @Patch('users/:id') update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUserDto) {
    return this.users.update(id, dto);
  }
  @Put('users/:id/memberships') memberships(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MembershipsDto
  ) {
    return this.users.setMemberships(id, dto.projectIds);
  }
  @Get('projects/:id/members') members(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.members(id);
  }
}
