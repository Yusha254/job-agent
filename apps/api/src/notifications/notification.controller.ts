import { Controller, Get, Patch, Param, Post, Query } from '@nestjs/common';
import { NotificationService } from './notification.service';

@Controller('notifications')
export class NotificationController {
  constructor(private readonly notifications: NotificationService) {}

  @Get()
  list(@Query('unreadOnly') unreadOnly?: string, @Query('limit') limit?: string) {
    return this.notifications.list(unreadOnly === 'true', limit ? Number(limit) : 50);
  }

  @Patch(':id/read')
  markRead(@Param('id') id: string) {
    return this.notifications.markRead(id);
  }

  @Post('mark-all-read')
  markAllRead() {
    return this.notifications.markAllRead();
  }

  @Post('refresh-digest')
  refreshDigest() {
    return this.notifications.checkAlertsAndDigest();
  }
}
