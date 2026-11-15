import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../../server/auth.ts';

describe('password hashing (SEC-05)', () => {
  it('stores a salted hash, never the plain password', () => {
    const a = hashPassword('driver1234');
    const b = hashPassword('driver1234');
    expect(a).not.toContain('driver1234');
    expect(a).not.toBe(b); // different salts
    expect(verifyPassword('driver1234', a)).toBe(true);
    expect(verifyPassword('wrong', a)).toBe(false);
  });
});
