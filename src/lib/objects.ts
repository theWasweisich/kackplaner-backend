export type DefinedProps<T extends object> = {
    [K in keyof T]?: Exclude<T[K], undefined>;
};

export function compactDefined<T extends object>(input: T): DefinedProps<T> {
    const out: Partial<T> = {};
    for (const key of Object.keys(input) as (keyof T)[]) {
        if (input[key] !== undefined) {
            out[key] = input[key];
        }
    }
    return out as DefinedProps<T>;
}