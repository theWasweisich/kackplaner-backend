export type ScopeNode = {
    readonly [key: string]: string | ScopeNode;
}

type JoinKey<Prefix extends string, Key extends string> =
    Prefix extends "" ? Key : `${Prefix}:${Key}`;

type ScopeKeyMap<T extends ScopeNode, Prefix extends string = ""> = {
    readonly [K in keyof T & string]: T[K] extends string
        ? JoinKey<Prefix, K>
        : T[K] extends ScopeNode
            ? ScopeKeyMap<T[K], JoinKey<Prefix, K>>
            : never;
}

export type ScopeKeys<T extends ScopeNode, Prefix extends string = ""> = {
    [K in keyof T & string]: T[K] extends string
        ? JoinKey<Prefix, K>
        : T[K] extends ScopeNode
            ? ScopeKeys<T[K], JoinKey<Prefix, K>>
            : never;
}[keyof T & string];

export interface ScopeInfo<S extends string = string, G extends string = string> {
    readonly key: S;
    readonly group: G;
    readonly description: string;
}

type RuntimeKeyMap = { [key: string]: string | RuntimeKeyMap };

function buildEntries<S extends string, G extends string>(
    node: ScopeNode,
    target: RuntimeKeyMap,
    catalog: ScopeInfo<S, G>[],
    group: G,
    prefix: string,
): void {
    for (const [segment, value] of Object.entries(node)) {
        const key = `${prefix}:${segment}`;
        if (typeof value === "string") {
            target[segment] = key;
            catalog.push({ key: key as S, group, description: value });
        } else {
            const nested: RuntimeKeyMap = {};
            target[segment] = nested;
            buildEntries(value, nested, catalog, group, key);
        }
    }
}

export function createScopeRegistry<T extends Record<string, ScopeNode>>(tree: T) {
    type Key = ScopeKeys<T>;
    type Group = keyof T & string;

    const keysMap: RuntimeKeyMap = {};
    const catalog: ScopeInfo<Key, Group>[] = [];

    for (const [group, node] of Object.entries(tree)) {
        const groupTarget: RuntimeKeyMap = {};
        keysMap[group] = groupTarget;
        buildEntries(node, groupTarget, catalog, group as Group, group);
    }

    const valid = new Set<string>(catalog.map((entry) => entry.key));

    return {
        keys: keysMap as unknown as ScopeKeyMap<T>,
        catalog: catalog as readonly ScopeInfo<Key, Group>[],
        isValid(value: unknown): value is Key {
            return typeof value === "string" && valid.has(value);
        },
    };
}