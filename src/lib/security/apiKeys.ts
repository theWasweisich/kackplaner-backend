import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../../env.ts";

const KEY_PREFIX_TAG = "kp";

export interface GeneratedApiKey {
    keyPrefix: string;
    fullKey: string;
    keyHash: string;
}

export function hashApiKey(fullKey: string): string {
    return createHmac("sha256", env.API_KEY_PEPPER)
        .update(fullKey)
        .digest("hex");
}

export function generateApiKey(): GeneratedApiKey {
    const keyPrefix = `${KEY_PREFIX_TAG}_${randomBytes(6).toString('hex')}`;
    const secret = randomBytes(32).toString("base64url");
    const fullKey = `${keyPrefix}.${secret}`;

    return {
        keyPrefix,
        fullKey,
        keyHash: hashApiKey(fullKey),
    };
}

export function verifyApiKey(presentedKey: string, storedHash: string): boolean {
    return verifyHashedApiKey(hashApiKey(presentedKey), storedHash);
}

export function verifyHashedApiKey(presentedHash: string, storedHash: string): boolean {
    const presentedBuf = Buffer.from(presentedHash, "hex");
    const storedBuf = Buffer.from(storedHash, "hex");

    if (presentedBuf.length !== storedBuf.length) {
        return false;
    }

    return timingSafeEqual(presentedBuf, storedBuf);
}