import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";
import jsxA11y from "eslint-plugin-jsx-a11y";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals"),
  {
    // jsx-a11y plugin is already registered by next/core-web-vitals;
    // apply the recommended rule-set without re-registering the plugin.
    rules: jsxA11y.flatConfigs.recommended.rules,
  },
];

export default eslintConfig;
