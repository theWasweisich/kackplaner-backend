import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig([
    globalIgnores(["dist/**", "node_modules/**", "drizzle/**", "coverage/**"]),

    js.configs.recommended,
    ...tseslint.configs.recommendedTypeChecked,

    {
        files: ["**/*.{ts,mts,cts}"],
        languageOptions: {
            parserOptions: {
                projectService: true,
                tsconfigRootDir: import.meta.dirname,
            },
        },
        rules: {
            "@typescript-eslint/no-unused-vars": [
                "error",
                { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
            ],
            // Matches Node 26 native type stripping (prevents runtime errors on type-only imports)
            "@typescript-eslint/consistent-type-imports": [
                "error",
                { prefer: "type-imports", fixStyle: "inline-type-imports" },
            ],
            // Avoids false positives on Express handlers writing `return res.json(...)`
            "@typescript-eslint/no-misused-promises": [
                "error",
                { checksVoidReturn: { arguments: false } },
            ],
            "no-console": "warn",
        },
    },

    {
        // Startup env validation and CLI scripts legitimately write to stdout/stderr
        files: ["src/env.ts", "scripts/**/*.ts"],
        rules: {
            "no-console": "off",
        },
    },

    {
        // Skip type-aware rules on config files and plain JS/MJS files outside tsconfig.json
        files: ["*.config.{ts,mts,mjs,js}", "**/*.{js,mjs,cjs}"],
        extends: [tseslint.configs.disableTypeChecked],
    },
]);