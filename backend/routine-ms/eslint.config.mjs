// Configuration ESLint plate (ESLint 9+) pour routine-ms.
// Les règles recommandées sont conservées ; seules deux règles sont assouplies
// pour le code historique : `any` (migration progressive) et variables inutilisées
// (avertissement, préfixe `_` autorisé). Aucune règle de sécurité n'est désactivée.
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", "coverage/**"] },
  ...tseslint.configs.recommended,
  {
    files: ["**/*.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
);
