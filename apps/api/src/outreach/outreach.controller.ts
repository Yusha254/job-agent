import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { OutreachService } from './outreach.service';

@Controller('outreach')
export class OutreachController {
  constructor(private readonly outreach: OutreachService) {}

  @Post('targets')
  async createTarget(
    @Body()
    body: {
      name: string;
      websiteUrl?: string;
      storeUrl?: string;
      notes?: string;
    },
  ) {
    return this.outreach.createTarget(body);
  }

  @Get('targets')
  async listTargets(@Query('status') status?: string) {
    return this.outreach.listTargets(status);
  }

  @Get('targets/:id')
  async getTarget(@Param('id') id: string) {
    return this.outreach.getTarget(id);
  }

  @Patch('targets/:id')
  async updateTarget(
    @Param('id') id: string,
    @Body()
    body: Partial<{
      name: string;
      websiteUrl: string;
      storeUrl: string;
      notes: string;
      status: string;
    }>,
  ) {
    return this.outreach.updateTarget(id, body);
  }

  @Post('targets/:id/find-contacts')
  async findContacts(
    @Param('id') id: string,
    @Body() body: { htmlSnippet?: string },
  ) {
    return this.outreach.findContactsForTarget(id, body.htmlSnippet);
  }

  @Post('targets/:id/contacts')
  async addContact(
    @Param('id') id: string,
    @Body() body: { name: string; email: string; role?: string },
  ) {
    return this.outreach.addContactManually(id, body);
  }

  @Post('targets/:id/contacts/:contactId/select')
  async selectContact(
    @Param('id') id: string,
    @Param('contactId') contactId: string,
  ) {
    return this.outreach.selectContact(id, contactId);
  }

  @Post('targets/:id/polish-email')
  async polishEmail(
    @Param('id') id: string,
    @Body() body: { contactId?: string },
  ) {
    return this.outreach.polishEmail(id, body);
  }

  @Post('targets/:id/cv')
  async generateTargetedCv(@Param('id') id: string) {
    return this.outreach.generateTargetedCv(id);
  }

  @Post('targets/:id/send')
  async sendOutreach(
    @Param('id') id: string,
    @Body() body: { draftId: string },
  ) {
    return this.outreach.sendOutreach(id, body.draftId);
  }
}
