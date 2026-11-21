export const QUEUES = {
  DISCOVERY: 'discovery',
  EXTRACT: 'extract',
  SCORE: 'score',
  DRAFT: 'draft',
  VERIFY: 'verify',
  RENDER: 'render',
  SEND: 'send',
  MAIL_SYNC: 'mail-sync',
  NOTIFY: 'notify',
  LEARNING: 'learning',
} as const;

export type QueueName = typeof QUEUES[keyof typeof QUEUES];
