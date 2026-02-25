export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "scope-enum": [
      2,
      "always",
      ["core", "cli", "web", "ci", "docs", "deps"],
    ],
    "scope-empty": [1, "never"],
    "subject-case": [2, "always", "lower-case"],
  },
};
