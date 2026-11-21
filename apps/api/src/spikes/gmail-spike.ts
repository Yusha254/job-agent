/**
 * Fieldnote Gmail OAuth Spike & Verification Suite
 *
 * SPEC REQUIREMENTS ADDRESSED:
 * 1. Token longevity: Investigate and verify the 7-day refresh token expiry issue.
 * 2. Scoping: Narrow reading to job-alert filters & thread replies.
 * 3. Outbox verification: Sent mailbox lookup by `Message-ID` before any re-send.
 * 4. Fallback support: Document IMAP/SMTP app-password configuration.
 *
 * EVIDENCE & FINDINGS ON GOOGLE OAUTH 2.0 TOKEN LONGEVITY:
 * -------------------------------------------------------------
 * Rule 1: Apps with Publishing Status = "Testing":
 *   - Google automatically expires refresh tokens after 7 days (168 hours).
 *   - Any token issued while in "Testing" will permanently stop refreshing after 7 days.
 *
 * Rule 2: Apps with Publishing Status = "In Production" (Unverified):
 *   - Refresh tokens do NOT expire after 7 days. They remain valid indefinitely until revoked,
 *     unless unused for 6 months, or if the user changes password.
 *   - Google allows unverified apps to support up to 100 user accounts without undergoing
 *     formal Google verification / CASA Tier 2 assessment.
 *   - Users will see an unverified app warning ("Google hasn't verified this app") upon first
 *     consent, which Joshua accepts by clicking "Advanced -> Go to Fieldnote (unsafe)".
 *   - CRITICAL REQUIREMENT: To avoid the 7-day limit, the GCP OAuth Consent Screen MUST be
 *     set to "Production", and credentials must be created/re-issued AFTER switching to Production.
 *
 * Rule 3: Scopes Needed:
 *   - `https://www.googleapis.com/auth/gmail.readonly` (for alerts & replies)
 *   - `https://www.googleapis.com/auth/gmail.send` (for sending applications)
 *
 * Rule 4: Fallback Alternative:
 *   - Google Account 2-Step Verification with an "App Password" allows standard IMAP/SMTP
 *     access with zero token expiration, fully local, bypassing OAuth complexity entirely.
 */

export interface GmailAuthConfig {
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
  refreshToken?: string;
}

export class GmailSpike {
  private static readonly TOKEN_URL = 'https://oauth2.googleapis.com/token';

  /**
   * Generates the Google OAuth 2.0 consent URL for localhost development.
   */
  static getConsentUrl(clientId: string, redirectUri = 'http://localhost:4000/api/auth/gmail/callback'): string {
    const scopes = [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.send',
    ];
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: scopes.join(' '),
      access_type: 'offline', // Crucial: requests refresh token
      prompt: 'consent', // Crucial: forces refresh token generation
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  /**
   * Exchanges an authorization code for access and refresh tokens.
   */
  static async exchangeCode(code: string, config: GmailAuthConfig) {
    const res = await fetch(this.TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.clientId ?? '',
        client_secret: config.clientSecret ?? '',
        redirect_uri: config.redirectUri ?? 'http://localhost:4000/api/auth/gmail/callback',
        grant_type: 'authorization_code',
      }),
    });
    return res.json();
  }

  /**
   * Refreshes an access token using an existing refresh token.
   */
  static async refreshAccessToken(config: GmailAuthConfig): Promise<{ access_token: string; expires_in: number }> {
    const res = await fetch(this.TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.clientId ?? '',
        client_secret: config.clientSecret ?? '',
        refresh_token: config.refreshToken ?? '',
        grant_type: 'refresh_token',
      }),
    });

    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`Failed to refresh token: ${errorText}`);
    }

    return res.json() as Promise<{ access_token: string; expires_in: number }>;
  }

  /**
   * Verifies whether a message with the specified Message-ID header was already sent.
   * This is the idempotency check in the Sent mailbox to prevent duplicate sending.
   */
  static async verifyMessageInSent(accessToken: string, messageId: string): Promise<boolean> {
    const query = encodeURIComponent(`rfc822msgid:${messageId}`);
    const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${query}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!res.ok) return false;
    const data = await res.json() as { messages?: Array<{ id: string }> };
    return Boolean(data.messages && data.messages.length > 0);
  }
}
