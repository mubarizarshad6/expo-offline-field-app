import * as Crypto from 'expo-crypto';

/** RFC 4122 v4 UUID from the platform's secure random source. */
export function newId(): string {
  return Crypto.randomUUID();
}
