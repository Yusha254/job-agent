import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  ServiceUnavailableException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { QuickCaptureService } from './quick-capture.service';
import { WatchlistService } from './watchlist.service';
import { DiscoveryFunnelService } from './discovery-funnel.service';
import { GmailAlertService } from './parsers/gmail-alert.service';
import { DatabaseStore } from '../database.store';
import { PolicyService } from '../outbox/policy.service';
import type { UploadedDocument } from '../document-reader';

const uploadInterceptor = () => FileInterceptor('file', {
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const supported = /\.(pdf|docx|txt|md|rtf|png|jpe?g|webp)$/i.test(file.originalname);
    cb(supported ? null : new BadRequestException('Unsupported file format.'), supported);
  },
});

@Controller('discovery')
export class DiscoveryController {
  constructor(
    private readonly quickCapture: QuickCaptureService,
    private readonly watchlist: WatchlistService,
    private readonly funnel: DiscoveryFunnelService,
    private readonly gmailAlerts: GmailAlertService,
    private readonly store: DatabaseStore,
    private readonly policy: PolicyService,
  ) {}

  private async assertDiscoveryAllowed() {
    const policy = await this.policy.get();
    if (policy.killSwitch) {
      throw new ServiceUnavailableException('Kill switch is active. Discovery is paused.');
    }
  }

  @Post('quick-capture')
  @UseInterceptors(uploadInterceptor())
  capture(
    @Body() body: { url?: string; applyUrl?: string; text?: string; autoProcess?: string },
    @UploadedFile() file?: UploadedDocument,
  ) {
    return this.quickCapture.capture({
      url: body.url,
      applyUrl: body.applyUrl,
      text: body.text,
      file,
      autoProcess: body.autoProcess !== 'false',
    });
  }

  @Get('watchlist')
  listWatchlist() {
    return this.store.watchlistEntry.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  @Post('watchlist')
  addWatchlist(@Body() body: { name: string; url: string; atsType?: string }) {
    if (!body.name?.trim() || !body.url?.trim()) {
      throw new BadRequestException('Name and URL are required.');
    }
    return this.store.watchlistEntry.create({
      data: {
        name: body.name.trim(),
        url: body.url.trim(),
        atsType: body.atsType || this.watchlist.detectAtsType(body.url),
      },
    });
  }

  @Patch('watchlist/:id')
  updateWatchlist(@Param('id') id: string, @Body() body: { name?: string; url?: string; active?: boolean }) {
    return this.store.watchlistEntry.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.url !== undefined ? { url: body.url.trim() } : {}),
        ...(body.active !== undefined ? { active: body.active } : {}),
      },
    });
  }

  @Delete('watchlist/:id')
  deleteWatchlist(@Param('id') id: string) {
    return this.store.watchlistEntry.delete({ where: { id } });
  }

  @Post('watchlist/scan')
  async scanWatchlist() {
    await this.assertDiscoveryAllowed();
    const candidates = await this.watchlist.scanAll();
    const result = await this.funnel.ingestCandidates(candidates);
    return {
      candidatesFound: candidates.length,
      ...result,
    };
  }

  @Get('yield')
  getYield() {
    return this.funnel.getYieldStats();
  }

  @Post('gmail/ingest')
  async ingestEmail(@Body() email: { id: string; sender: string; subject: string; date?: string; html?: string; text?: string; snippet?: string; labels?: string[] }) {
    await this.assertDiscoveryAllowed();
    if (!email.sender || (!email.html && !email.text && !email.snippet)) {
      throw new BadRequestException('Email sender and content are required.');
    }
    const candidates = await this.gmailAlerts.parseEmail(email);
    const result = await this.funnel.ingestCandidates(candidates);
    return {
      candidatesExtracted: candidates.length,
      ...result,
    };
  }
}
