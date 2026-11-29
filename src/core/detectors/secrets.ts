import type { RuleDetector } from './types';

const group = 'secret' as const;

export const secretDetectors: RuleDetector[] = [
  {
    id: 'secret.private-key',
    type: 'PRIVATE_KEY',
    group,
    pattern:
      /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----[A-Za-z0-9+/=\s]+?-----END (?:[A-Z]+ )*PRIVATE KEY-----/g,
    reason: 'PEM private key block',
  },
  {
    id: 'secret.anthropic',
    type: 'API_KEY',
    group,
    pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g,
    reason: 'Anthropic API key format',
  },
  {
    id: 'secret.openai',
    type: 'API_KEY',
    group,
    pattern: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g,
    reason: 'OpenAI API key format',
  },
  {
    id: 'secret.google',
    type: 'API_KEY',
    group,
    pattern: /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g,
    reason: 'Google API key format',
  },
  {
    id: 'secret.aws-access-key',
    type: 'API_KEY',
    group,
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    reason: 'AWS access key ID format',
  },
  {
    id: 'secret.github',
    type: 'API_KEY',
    group,
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{50,255})\b/g,
    reason: 'GitHub token format',
  },
  {
    id: 'secret.slack',
    type: 'API_KEY',
    group,
    pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g,
    reason: 'Slack token format',
  },
  {
    id: 'secret.slack-webhook',
    type: 'API_KEY',
    group,
    pattern: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]{20,}/g,
    reason: 'Slack webhook URL',
  },
  {
    id: 'secret.stripe',
    type: 'API_KEY',
    group,
    pattern: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{20,}/g,
    reason: 'Stripe secret key format',
  },
  {
    id: 'secret.jwt',
    type: 'JWT',
    group,
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
    reason: 'JSON Web Token (header.payload.signature)',
  },
  {
    id: 'secret.connection-string',
    type: 'CONNECTION_STRING',
    group,
    pattern:
      /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqps?|mssql):\/\/[^\s:@/]+:[^\s@/]+@[^\s'"`]*[^\s'"`.,;:!?)]/g,
    reason: 'Database URL with an embedded password',
  },
  {
    id: 'secret.assignment',
    type: 'SECRET',
    group,
    pattern:
      /\b(?:password|passwd|pwd|secret|client[_-]?secret|api[_-]?key|access[_-]?token|auth[_-]?token|aws_secret_access_key)["']?\s*[:=]\s*["']?([^\s"',;]{6,})/gi,
    captureGroup: 1,
    reason: 'Value assigned to a password, secret or token field',
  },
];
