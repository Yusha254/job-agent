import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';

export interface GmailSendInput {
  messageId: string;
  to: string;
  subject: string;
  body: string;
}

export interface GmailSentMessage {
  gmailMessageId: string;
  threadId: string;
}

export interface GmailThreadMessage {
  gmailMessageId: string;
  gmailThreadId: string;
  inReplyTo?: string;
  fromAddress: string;
  subject: string;
  snippet: string;
  bodyText: string;
  receivedAt: Date;
}

type CachedToken = { token: string; expiresAt: number };

/**
 * Minimal Gmail API transport using environment-managed OAuth credentials.
 *
 * Supported configurations:
 * - GMAIL_ACCESS_TOKEN for a short-lived access token, or
 * - GMAIL_CLIENT_ID + GMAIL_CLIENT_SECRET + GMAIL_REFRESH_TOKEN for refresh.
 *
 * Token persistence/encryption at rest is intentionally not duplicated here:
 * production secrets live in Railway variables; local development uses .env.
 */
@Injectable()
export class GmailTransportService {
  private readonly logger = new Logger(GmailTransportService.name);
  private cachedToken: CachedToken | null = null;

  configured(): boolean {
    return Boolean(
      process.env.GMAIL_ACCESS_TOKEN ||
        (process.env.GMAIL_CLIENT_ID &&
          process.env.GMAIL_CLIENT_SECRET &&
          process.env.GMAIL_REFRESH_TOKEN),
    );
  }

  async sendEmail(input: GmailSendInput): Promise<GmailSentMessage> {
    const token = await this.accessToken();
    const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw: this.buildRawMessage(input) }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Gmail send failed (${response.status}): ${detail.slice(0, 500)}`);
    }

    const data = (await response.json()) as { id?: string; threadId?: string };
    if (!data.id || !data.threadId) {
      throw new Error('Gmail send response did not include message and thread ids.');
    }
    return { gmailMessageId: data.id, threadId: data.threadId };
  }

  /**
   * Find an already-sent message by its RFC 2822 Message-ID header.
   * Used before any retry so a crash cannot cause a duplicate send.
   */
  async findSentByMessageId(messageId: string): Promise<GmailSentMessage | null> {
    const token = await this.accessToken();
    const query = `rfc822msgid:${messageId.replace(/[<>]/g, '')}`;
    const url = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
    url.searchParams.set('q', query);
    url.searchParams.set('maxResults', '1');
    url.searchParams.set('includeSpamTrash', 'false');

    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Gmail Sent search failed (${response.status}): ${detail.slice(0, 500)}`);
    }

    const data = (await response.json()) as {
      messages?: Array<{ id?: string; threadId?: string }>;
    };
    const found = data.messages?.[0];
    return found?.id && found.threadId
      ? { gmailMessageId: found.id, threadId: found.threadId }
      : null;
  }

  /**
   * Read a Gmail thread and return its messages in a shape MailSyncService can ingest.
   */
  async getThreadMessages(threadId: string): Promise<GmailThreadMessage[]> {
    const token = await this.accessToken();
    const url = new URL(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}`);
    url.searchParams.set('format', 'full');

    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Gmail thread fetch failed (${response.status}): ${detail.slice(0, 500)}`);
    }

    const data = (await response.json()) as {
      messages?: Array<{
        id?: string;
        threadId?: string;
        snippet?: string;
        internalDate?: string;
        payload?: GmailPayload;
      }>;
    };

    return (data.messages ?? []).flatMap((message) => {
      if (!message.id) return [];
      const headers = this.headersOf(message.payload);
      const from = headers.get('from') ?? '';
      const bodyText = this.bodyOf(message.payload) || message.snippet || '';
      return [{
        gmailMessageId: message.id,
        gmailThreadId: message.threadId ?? threadId,
        inReplyTo: headers.get('in-reply-to'),
        fromAddress: this.extractAddress(from),
        subject: headers.get('subject') ?? '',
        snippet: message.snippet ?? '',
        bodyText,
        receivedAt: new Date(Number(message.internalDate ?? Date.now())),
      }];
    });
  }

  private async accessToken(): Promise<string> {
    if (this.cachedToken && this.cachedToken.expiresAt > Date.now() + 30_000) {
      return this.cachedToken.token;
    }

    const directToken = process.env.GMAIL_ACCESS_TOKEN?.trim();
    if (directToken) {
      this.cachedToken = { token: directToken, expiresAt: Date.now() + 5 * 60_000 };
      return directToken;
    }

    const clientId = process.env.GMAIL_CLIENT_ID;
    const clientSecret = process.env.GMAIL_CLIENT_SECRET;
    const refreshToken = process.env.GMAIL_REFRESH_TOKEN;
    if (!clientId || !clientSecret || !refreshToken) {
      throw new ServiceUnavailableException(
        'Gmail is not configured. Set GMAIL_ACCESS_TOKEN or GMAIL_CLIENT_ID/GMAIL_CLIENT_SECRET/GMAIL_REFRESH_TOKEN.',
      );
    }

    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      this.logger.error(`Gmail token refresh failed (${response.status}): ${detail.slice(0, 500)}`);
      throw new Error(`Gmail token refresh failed (${response.status}). Re-authorize Gmail.`);
    }

    const data = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) throw new Error('Gmail token refresh did not return an access token.');

    this.cachedToken = {
      token: data.access_token,
      expiresAt: Date.now() + Math.max(60, Number(data.expires_in ?? 3600) - 60) * 1000,
    };
    return this.cachedToken.token;
  }

  private buildRawMessage(input: GmailSendInput): string {
    const safeTo = input.to.replace(/[\r\n]/g, '').trim();
    const subject = /^[\x20-\x7E]*$/.test(input.subject)
      ? input.subject.replace(/[\r\n]/g, ' ').trim()
      : `=?UTF-8?B?${Buffer.from(input.subject, 'utf8').toString('base64')}?=`;
    const body = Buffer.from(input.body, 'utf8')
      .toString('base64')
      .replace(/(.{76})/g, '$1\r\n');
    const headers = [
      `To: ${safeTo}`,
      `Subject: ${subject}`,
      `Message-ID: ${input.messageId}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
    ];
    return Buffer.from(`${headers.join('\r\n')}\r\n\r\n${body}`, 'utf8').toString('base64url');
  }

  private headersOf(payload?: GmailPayload): Map<string, string> {
    const map = new Map<string, string>();
    for (const header of payload?.headers ?? []) {
      if (header.name) map.set(header.name.toLowerCase(), header.value ?? '');
    }
    return map;
  }

  private bodyOf(payload?: GmailPayload): string {
    if (!payload) return '';
    if (payload.mimeType === 'text/plain' && payload.body?.data) {
      return this.decodeBody(payload.body.data);
    }
    for (const part of payload.parts ?? []) {
      const body = this.bodyOf(part);
      if (body) return body;
    }
    if (payload.body?.data) return this.decodeBody(payload.body.data);
    return '';
  }

  private decodeBody(data: string): string {
    return Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  }

  private extractAddress(value: string): string {
    const angle = value.match(/<([^>]+)>/);
    return (angle?.[1] ?? value).trim().toLowerCase();
  }
}

interface GmailPayload {
  mimeType?: string;
  headers?: Array<{ name?: string; value?: string }>;
  body?: { data?: string };
  parts?: GmailPayload[];
}
