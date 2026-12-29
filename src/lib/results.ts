

export class Ok<T> {
    readonly ok = true as const;
    readonly value: T;

    constructor(value: T) {
        this.value = value;
    }
}

export class Err<E extends string> {
    readonly ok = false as const;
    readonly error: E;

    constructor(error: E) {
        this.error = error;
    }
}

export type Result<T, E extends string> = Ok<T> | Err<E>;

export const Result = {
    ok<T>(value: T): Ok<T> {
        return new Ok<T>(value);
    },
    empty(): Ok<void> {
        return new Ok(undefined);
    },
    err<E extends string>(error: E): Err<E> {
        return new Err<E>(error);
    },
} as const;