import { describe, expect, it } from 'vitest';
import { safeCourseSlug, safeNextPath } from './safe-next';

describe('safeNextPath', () => {
  it('allows internal paths', () => {
    expect(safeNextPath('/account')).toBe('/account');
    expect(safeNextPath('/cursos/guia-vpo?x=1')).toBe('/cursos/guia-vpo?x=1');
    expect(safeNextPath('/pro#pagar')).toBe('/pro#pagar');
  });

  it('rejects open redirects and traversal', () => {
    expect(safeNextPath('https://evil.test')).toBe('/account');
    expect(safeNextPath('//evil.test')).toBe('/account');
    expect(safeNextPath('/\\evil.test')).toBe('/account');
    expect(safeNextPath('/promotions/../admin')).toBe('/account');
    expect(safeNextPath('/%2e%2e/admin')).toBe('/account');
    expect(safeNextPath('/account\nLocation: https://evil.test')).toBe(
      '/account',
    );
  });

  it('honors empty fallback', () => {
    expect(safeNextPath('//evil', '')).toBe('');
    expect(safeNextPath(null, '')).toBe('');
  });

  it('keeps the original encoding and tolerates literal percent', () => {
    expect(safeNextPath('/cursos/guia%26vpo')).toBe('/cursos/guia%26vpo');
    expect(safeNextPath('/account%')).toBe('/account%');
  });
});

describe('safeCourseSlug', () => {
  it('accepts normal slugs', () => {
    expect(safeCourseSlug('guia-vpo')).toBe('guia-vpo');
    expect(safeCourseSlug('Guide2026')).toBe('Guide2026');
  });

  it('rejects unsafe values', () => {
    expect(safeCourseSlug('../admin')).toBeNull();
    expect(safeCourseSlug('https://evil.test')).toBeNull();
    expect(safeCourseSlug('a/b')).toBeNull();
    expect(safeCourseSlug('')).toBeNull();
  });
});
