import {
  isBlockedIpAddress,
  parseHttpsPublicHostname,
} from '../safe-remote-url';

describe('safe-remote-url', () => {
  it('blocks private and metadata IPv4 ranges', () => {
    expect(isBlockedIpAddress('127.0.0.1')).toBe(true);
    expect(isBlockedIpAddress('10.0.0.5')).toBe(true);
    expect(isBlockedIpAddress('192.168.1.10')).toBe(true);
    expect(isBlockedIpAddress('169.254.169.254')).toBe(true);
    expect(isBlockedIpAddress('8.8.8.8')).toBe(false);
  });

  it('rejects literal IP hosts and non-https URLs', () => {
    expect(
      parseHttpsPublicHostname('https://169.254.169.254/latest'),
    ).toBeNull();
    expect(parseHttpsPublicHostname('https://127.0.0.1/a.png')).toBeNull();
    expect(parseHttpsPublicHostname('http://cdn.example.com/a.png')).toBeNull();
    expect(
      parseHttpsPublicHostname('https://cdn.openai.com/a.png')?.hostname,
    ).toBe('cdn.openai.com');
  });
});
