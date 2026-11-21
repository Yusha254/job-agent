import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';

import { JobsController } from './jobs.controller';
import { AuthController } from './auth/auth.controller';
import { SystemController } from './system/system.controller';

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
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
  ],
})
export class AppModule { }
