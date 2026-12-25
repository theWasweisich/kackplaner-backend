import bcrypt from "bcrypt";
import {randomBytes} from "node:crypto";

const SALT_ROUNDS = 12;
const DUMMY_INPUT = randomBytes(32).toString("hex");
const BCRYPT_MAX_BYTES = 72;

let dummyHashPromise: Promise<string> | null = null;

export async function hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, SALT_ROUNDS);
}

export async function verifyPassword(provided: string, stored: string): Promise<boolean> {
    if (Buffer.byteLength(provided, "utf-8") > BCRYPT_MAX_BYTES) {
        return false;
    }

    return await bcrypt.compare(provided, stored);
}

export function getDummyPasswordHash(): Promise<string> {
    if (dummyHashPromise) return dummyHashPromise;

    dummyHashPromise = hashPassword(DUMMY_INPUT).catch(err => {
        dummyHashPromise = null;
        throw err;
    });
    return dummyHashPromise;
}

getDummyPasswordHash().catch(() => {});