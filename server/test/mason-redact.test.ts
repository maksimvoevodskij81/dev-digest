import { describe, it, expect } from 'vitest';
import { redactText, excerptHead } from '../src/platform/redact-text.js';
import { MasonCliError, MASON_ERROR_STATUS } from '../src/platform/mason-errors.js';
import { MasonErrorCode } from '../src/vendor/shared/contracts/mason.js';

// fake secrets only
const SECRETS: Array<[string, string]> = [
  ['github token', 'ghp_' + 'a1B2c3D4e5'.repeat(3)],
  ['anthropic key', 'sk-ant-api03-FAKEFAKEFAKE1234567890'],
  ['bearer', 'Bearer abc.def'],
  ['password pair', 'password=hunter2'],
  ['email', 'owner@example.com'],
  ['url credentials', 'https://user:pw@host/x'],
  ['access token', 'x-access-token:abc123'],
  ['basic', 'Basic dXNlcjpwdw=='],
  ['aws key', 'AKIA' + 'ABCDEFGHIJKLMNOP'],
  ['jwt', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpM'],
  ['slack token', 'xoxs-1234567890-abcdefghij'],
  ['slack bot token', 'xoxb-1234567890-abcdefghij'],
  ['plain sk key', 'sk-' + 'Ab1Cd2Ef3Gh4'],
  ['pem', '-----BEGIN RSA PRIVATE KEY-----\nMIIFAKEFAKE\n-----END RSA PRIVATE KEY-----'],
];

describe('redactText', () => {
  for (const [name, secret] of SECRETS) {
    it(`masks ${name}`, () => {
      const out = redactText(`before ${secret} after`, Infinity);
      // the secret does not survive redaction
      expect(out).not.toContain(secret);
      // the text around the secret is kept
      expect(out).toContain('before');
      expect(out).toContain('after');
    });
  }

  it('leaves task-board and a path with -sk- alone', () => {
    const text = 'task-board /repo/ask-something-long-name/risk-assessment-notes.md a-sk-abcdefghijkl';
    // words that merely contain "sk-" are not mangled
    expect(redactText(text, Infinity)).toBe(text);
  });

  it('masks the value of key/token/secret/password pairs', () => {
    const out = redactText('api_key: zzz999 token=qqq888 secret = www777', Infinity);
    // none of the pair values is left
    expect(out).not.toMatch(/zzz999|qqq888|www777/);
  });

  it('does not cut a long clean string when maxChars is Infinity', () => {
    const s = 'a'.repeat(10_000);
    // no limit means no cut
    expect(redactText(s, Infinity)).toBe(s);
  });

  it('keeps the last maxChars chars with a leading marker', () => {
    const s = 'x'.repeat(4987) + 'END-OF-STDERR';
    const out = redactText(s, 300);
    // a 5000 char input gives exactly maxChars chars, marker included
    expect(out.length).toBe(300);
    // the cut is marked at the start
    expect(out.startsWith('...')).toBe(true);
    // the tail is the part that is kept
    expect(out.endsWith('END-OF-STDERR')).toBe(true);
  });

  it('keeps input at exactly the limit untouched', () => {
    // exactly maxChars chars is not cut
    expect(redactText('b'.repeat(300), 300)).toBe('b'.repeat(300));
  });

  it('removes control chars but keeps newlines', () => {
    // control chars are dropped, the newline stays
    expect(redactText('a\u0000b\u001b[0mc\nd\u0007', Infinity)).toBe('ab[0mc\nd');
  });

  it('never throws on empty input or a zero limit', () => {
    // empty input gives empty output
    expect(redactText('', 10)).toBe('');
    // a zero limit gives an empty string
    expect(redactText('abc', 0)).toBe('');
  });
});

describe('excerptHead', () => {
  it('keeps the first maxChars chars and redacts', () => {
    const s = 'START ' + 'ghp_' + 'Z9y8X7w6V5'.repeat(3) + ' ' + 'y'.repeat(5000);
    const out = excerptHead(s, 300);
    // exactly maxChars chars, marker included
    expect(out.length).toBe(300);
    // the head is kept and the token is masked
    expect(out.startsWith('START [REDACTED]')).toBe(true);
    // the cut is marked at the end
    expect(out.endsWith('...')).toBe(true);
  });
});

describe('MasonCliError', () => {
  it('maps MASON_BUSY to 409 and keeps the code and details', () => {
    const e = new MasonCliError('MASON_BUSY', 'busy', { exitCode: 3 });
    // busy is a conflict
    expect(e.statusCode).toBe(409);
    // the stable code reaches the error body
    expect(e.code).toBe('MASON_BUSY');
    // only the allowed details are carried
    expect(e.details).toEqual({ exitCode: 3 });
  });

  it('has an HTTP error status for every code of the enum', () => {
    for (const code of MasonErrorCode.options) {
      // no code is left without a status
      expect(MASON_ERROR_STATUS[code]).toBeGreaterThanOrEqual(400);
    }
  });
});
