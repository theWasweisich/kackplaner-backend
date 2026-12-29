type ScopeNode = {
    readonly [key: string]: string | ScopeNode;
};

const SCOPE_TREE = {
    auth: {
        verify: "Verify a users credentials",
        password: {
            update: "Update a users password on behalf of them"
        },
        revokeSessions: "revoke all active user sessions (increment token version)",
    },
    users: {
        read: "Get information about a user",
        create: "Create a new user",
        update: "Update the information for a user",
        password: {
            reset: "Forcefully set a new password for a user",
        },
        delete: "Delete a user"
    },
    groups: {
        read: "Get information about a group",
        write: "Create new groups",
    },
    events: {
        view: "View a users events",
        new: "Create new events",
        edit: "Edit a users events",
        delete: "Delete events of a user",
    },
    sensitive: {
        apiKeys: {
            list: "List all keys",
            create: "Create new API keys and assigning a role",
            revoke: "Revoke an API key",
        },
        role: {
            view: "View all roles",
            create: "Create a new API role",
            edit: "Edit an api role"
        }
    },
} as const satisfies Record<string, ScopeNode>;

type ScopeTree = typeof SCOPE_TREE;

type JoinKey<Prefix extends string, Key extends string> =
    Prefix extends "" ? Key: `${Prefix}:${Key}`;

type ScopeKeyMap<T extends ScopeNode, Prefix extends string = ""> = {
    readonly [K in keyof T & string]: T[K] extends string
        ? JoinKey<Prefix, K>
        : T[K] extends ScopeNode
            ? ScopeKeyMap<T[K], JoinKey<Prefix, K>>
            : never;
};

type ScopeKeys<T extends ScopeNode, Prefix extends string = ""> = {
    [K in keyof T & string]: T[K] extends string
        ? JoinKey<Prefix, K>
        : T[K] extends ScopeNode
            ? ScopeKeys<T[K], JoinKey<Prefix, K>>
            : never;
}[keyof T & string];

export type Scope = ScopeKeys<ScopeTree>;

export interface ScopeInfo {
    readonly key: Scope;
    readonly group: keyof ScopeTree;
    readonly description: string;
}

type RuntimeKeyMap = { [key: string]: string | RuntimeKeyMap };

const keysMap: RuntimeKeyMap = {};
const catalog: ScopeInfo[] = [];

function buildScopes(
    node: ScopeNode,
    target: RuntimeKeyMap,
    group: keyof ScopeTree,
    prefix: string,
): void {
    for (const [segment, value] of Object.entries(node)) {
        const key = `${prefix}:${segment}`;

        if (typeof value === "string") {
            target[segment] = key;
            catalog.push({
                key: key as Scope,
                group,
                description: value,
            });
        } else {
            const nested: RuntimeKeyMap = {};
            target[segment] = nested;
            buildScopes(value, nested, group, key);
        }
    }
}

for (const [group, node] of Object.entries(SCOPE_TREE)) {
    const groupTarget: RuntimeKeyMap = {};
    keysMap[group] = groupTarget;
    buildScopes(node, groupTarget, group as keyof ScopeTree, group);
}

export const SCOPE = keysMap as ScopeKeyMap<ScopeTree>;
export const SCOPE_CATALOG: readonly ScopeInfo[] = catalog;

const VALID_SCOPES = new Set<string>(catalog.map((entry) => entry.key));

export function isScope(value: unknown): value is Scope {
    return typeof value === "string" && VALID_SCOPES.has(value);
}