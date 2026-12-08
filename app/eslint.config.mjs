import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

// Boundary rules: only the AgentClient facade talks to the
// network, renderers stay pure, and nobody edits or bypasses generated contract types.
export default tseslint.config(
  { ignores: ["out/**", "dist/**", "src/generated/**", "node_modules/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: { console: "readonly", process: "readonly" } },
  },
  {
    files: ["src/renderer/**/*.{ts,tsx}"],
    ignores: ["src/renderer/services/**"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "fetch", message: "Use services/AgentClient: it is the only code that talks to the agent." },
        { name: "WebSocket", message: "Use services/AgentClient: it is the only code that talks to the agent." },
      ],
    },
  },
  {
    files: ["src/renderer/renderers/**/*.{ts,tsx}", "src/renderer/primitives/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["**/services/**", "**/state/**"], message: "Renderers are pure: props in, SVG out." },
          ],
        },
      ],
    },
  },
);
