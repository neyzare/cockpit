import js from "@eslint/js";
import tseslint from "typescript-eslint";
import security from "eslint-plugin-security";
import globals from "globals";

export default tseslint.config(
  {
    ignores: ["**/node_modules/**", "**/dist/**", "**/.next/**", "**/generated/**", "**/coverage/**", "**/*.d.ts"],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  security.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      "@typescript-eslint/no-extraneous-class": ["error", { allowWithDecorator: true }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "@typescript-eslint/consistent-type-imports": "error",
      // Faux positifs massifs sur les accès indexés typés
      "security/detect-object-injection": "off",
      "no-restricted-syntax": [
        "error",
        { selector: "MemberExpression[property.name='$queryRawUnsafe']", message: "Interdit : utiliser $queryRaw balisé." },
        { selector: "MemberExpression[property.name='$executeRawUnsafe']", message: "Interdit : utiliser $executeRaw balisé." }
      ]
    },
  },
  {
    files: ["**/*.test.ts", "**/*.test.tsx", "**/test/**", "**/tests/**"],
    rules: { "@typescript-eslint/no-non-null-assertion": "off" },
  },
);
