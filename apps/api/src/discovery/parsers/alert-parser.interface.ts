import { DiscoveryCandidate } from '../discovery.types';

export interface EmailMessage {
  id: string;
  sender: string;
  subject: string;
  date?: string;
  snippet?: string;
  html?: string;
  text?: string;
  labels?: string[];
}

export interface AlertEmailParser {
  readonly senderDomain: string;
  canParse(email: EmailMessage): boolean;
  parse(email: EmailMessage): DiscoveryCandidate[];
}
