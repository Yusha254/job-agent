import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';

import { JobsController } from './jobs.controller';
import { AuthController } from './auth/auth.controller';
import { SystemController } from './system/system.controller';
import { DiscoveryController } from './discovery/discovery.controller';
import { NotificationController } from './notifications/notification.controller';

import { JobPipelineService } from './job-pipeline.service';
import { ProfileService } from './profile.service';
import { SettingsService } from './settings.service';
import { DatabaseStore } from './database.store';
import { ModelClient } from './model-client';
import { DocumentReader } from './document-reader';
import { LlmGateway } from './llm/llm-gateway.service';
import { RedactionService } from './redaction/redaction.service';
import { AuditService } from './audit/audit.service';
import { AuthService } from './auth/auth.service';
import { AuthGuard } from './auth/auth.guard';
import { SystemService } from './system/system.service';
import { ReconcilerService } from './queue/reconciler.service';
import { StructuredLogger } from './common/logger.service';

import { UrlResolverService } from './discovery/url-resolver.service';
import { DiscoveryFunnelService } from './discovery/discovery-funnel.service';
import { LinkedInAlertParser } from './discovery/parsers/linkedin-alert.parser';
import { GlassdoorAlertParser } from './discovery/parsers/glassdoor-alert.parser';
import { IndeedAlertParser } from './discovery/parsers/indeed-alert.parser';
import { GmailAlertService } from './parsers/../discovery/parsers/gmail-alert.service';
import { WatchlistService } from './discovery/watchlist.service';
import { QuickCaptureService } from './discovery/quick-capture.service';
import { NotificationService } from './notifications/notification.service';
import { CvGeneratorService } from './packages/cv-generator.service';
import { VerifierService } from './packages/verifier.service';
import { OutboxController } from './outbox/outbox.controller';
import { OutboxService } from './outbox/outbox.service';
import { PolicyService } from './outbox/policy.service';
import { GmailTransportService } from './outbox/gmail-transport.service';
import { MailSyncService } from './replies/mail-sync.service';
import { ReplyClassifierService } from './replies/reply-classifier.service';
import { InterviewBriefService } from './replies/interview-brief.service';
import { RepliesController } from './replies/replies.controller';
import { OutreachController } from './outreach/outreach.controller';
import { OutreachService } from './outreach/outreach.service';
import { ContactFinderService } from './outreach/contact-finder.service';
import { LearningController } from './learning/learning.controller';
import { LearningService } from './learning/learning.service';

@Module({
  imports: [
    JwtModule.register({
      global: true,
      secret: process.env.JWT_SECRET ?? 'dev-jwt-secret-fieldnote-min-32-chars',
      signOptions: { expiresIn: '15m' },
    }),
    ScheduleModule.forRoot(),
  ],
  controllers: [
    JobsController,
    AuthController,
    SystemController,
    DiscoveryController,
    NotificationController,
    OutboxController,
    RepliesController,
    OutreachController,
    LearningController,
  ],
  providers: [
    JobPipelineService,
    ProfileService,
    SettingsService,
    DatabaseStore,
    LlmGateway,
    ModelClient,
    DocumentReader,
    RedactionService,
    AuditService,
    AuthService,
    SystemService,
    ReconcilerService,
    StructuredLogger,
    UrlResolverService,
    DiscoveryFunnelService,
    LinkedInAlertParser,
    GlassdoorAlertParser,
    IndeedAlertParser,
    GmailAlertService,
    WatchlistService,
    QuickCaptureService,
    NotificationService,
    CvGeneratorService,
    VerifierService,
    OutboxService,
    PolicyService,
    GmailTransportService,
    MailSyncService,
    ReplyClassifierService,
    InterviewBriefService,
    ContactFinderService,
    OutreachService,
    LearningService,
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
  ],
})
export class AppModule { }
