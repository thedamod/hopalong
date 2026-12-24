import { defineConfig, globalIgnores } from "eslint/config";
import webVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";

export default defineConfig([
  ...webVitals,
  ...nextTypeScript,
  globalIgnores(["context/**", ".next/**", "out/**", "next-env.d.ts"]),
]);
