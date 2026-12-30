import { createScopeRegistry, type ScopeNode } from "./scopeTree.ts";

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
        edit: "Update groups and manage group permissions",
        delete: "Delete groups",
        members: {
            edit: "Add or remove users from groups"
        }
    },
    events: {
        view: "View a users events",
        new: "Create new events",
        overwrite: "Overwrite events",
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

const registry = createScopeRegistry(SCOPE_TREE);

export const SCOPE = registry.keys;
export const SCOPE_CATALOG = registry.catalog;
export type Scope = (typeof SCOPE_CATALOG)[number]["key"];
export const isScope = (value: unknown) => registry.isValid(value);
