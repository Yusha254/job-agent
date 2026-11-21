import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseStore } from '../database.store';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly store: DatabaseStore,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
  ) {}

  async onModuleInit() {
    await this.ensureAdminUser();
  }

  /**
   * Ensures the initial single admin user exists using environment credentials.
   */
  async ensureAdminUser() {
    try {
      const userCount = await this.store.user.count();
      if (userCount === 0) {
        const email = process.env.ADMIN_EMAIL ?? 'joshua@fieldnote.local';
        const rawPassword = process.env.ADMIN_PASSWORD ?? 'fieldnote_admin_pass';
        const passwordHash = await bcrypt.hash(rawPassword, 10);
        await this.store.user.create({
          data: {
            email,
            passwordHash,
          },
        });
        this.logger.log(`Initialized default single user account: ${email}`);
      }
    } catch (e) {
      this.logger.warn(`Could not ensure admin user (table might not exist yet): ${e}`);
    }
  }

  async login(password: string) {
    const user = await this.store.user.findFirst();
    if (!user) {
      throw new UnauthorizedException('No user configured. Restart app after migration.');
    }

    // Check lockout
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const waitMins = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
      throw new UnauthorizedException(`Account is locked. Try again in ${waitMins} minute(s).`);
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      const nextFailures = user.failedLogins + 1;
      let lockedUntil: Date | null = null;
      if (nextFailures >= 5) {
        lockedUntil = new Date(Date.now() + 15 * 60 * 1000); // 15 min lock
        this.logger.warn(`Account locked due to 5 consecutive failed login attempts.`);
      }
      await this.store.user.update({
        where: { id: user.id },
        data: { failedLogins: nextFailures, lockedUntil },
      });
      await this.audit.record({
        action: 'login_failed',
        entity: 'auth',
        entityId: user.id,
        details: { attempts: nextFailures },
      });
      throw new UnauthorizedException('Invalid password.');
    }

    // Reset failed logins on success
    await this.store.user.update({
      where: { id: user.id },
      data: { failedLogins: 0, lockedUntil: null },
    });

    // Create tokens
    const tokens = await this.generateTokens(user.id);

    await this.audit.record({
      action: 'login_success',
      entity: 'auth',
      entityId: user.id,
    });

    return tokens;
  }

  async refresh(refreshToken: string) {
    if (!refreshToken) {
      throw new BadRequestException('Refresh token is required.');
    }

    const tokenHash = createHash('sha256').update(refreshToken).digest('hex');
    const existing = await this.store.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!existing || existing.revokedAt || existing.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException('Invalid or expired refresh token.');
    }

    // Revoke old token (rotation)
    await this.store.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });

    // Issue new token pair
    return this.generateTokens(existing.userId);
  }

  async logout(refreshToken?: string) {
    if (refreshToken) {
      const tokenHash = createHash('sha256').update(refreshToken).digest('hex');
      await this.store.refreshToken.updateMany({
        where: { tokenHash },
        data: { revokedAt: new Date() },
      });
    }
    return { ok: true };
  }

  private async generateTokens(userId: string) {
    // 15-minute access token
    const accessToken = await this.jwt.signAsync(
      { sub: userId },
      { expiresIn: '15m' },
    );

    // 30-day cryptographically random refresh token
    const rawRefreshToken = randomBytes(40).toString('hex');
    const tokenHash = createHash('sha256').update(rawRefreshToken).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    await this.store.refreshToken.create({
      data: {
        tokenHash,
        userId,
        expiresAt,
      },
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      expiresIn: 900,
    };
  }
}
