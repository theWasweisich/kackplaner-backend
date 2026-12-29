import {createScopeRegistry, type ScopeNode} from "./scopeTree.ts";

const USER_PERMISSION_TREE = {
    users: {
        list: "List users",
        view: "View another user's profile",
        create: "Create new users",
        edit: "Update or disable another user",
        password: {
            reset: "Forcefully reset another user's password",
        },
        delete: "Delete users",
    },
    events: {
        view: {
            any: "View events belonging to other users",
        },
        edit: {
            any: "Edit events belonging to other users",
        },
        delete: {
            any: "Delete events belonging to other users",
        },
    },
    groups: {
        read: "List groups and inspect memberships",
        manage: "Create, edit, or delete groups and change permissions/members",
    },
} as const satisfies Record<string, ScopeNode>;

const registry = createScopeRegistry(USER_PERMISSION_TREE);

export const USER_PERMISSION = registry.keys;
export const USER_PERMISSION_CATALOG = registry.catalog;
export const isUserPermission = (value: unknown) => registry.isValid(value);
export type UserPermission = (typeof USER_PERMISSION_CATALOG)[number]["key"];