import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/main.ts"],
  format: ["esm", "cjs"],
  target: "node26",
  platform: "node",
  dts: true,
  sourcemap: true,
  clean: true,
});
