import path from "path";
import os from "os";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname, "../../"),
  transpilePackages: ["@powerplay/core"],

  webpack: (config, { isServer }) => {
    if (isServer && process.platform === "win32") {
      for (const plugin of config.plugins ?? []) {
        if (
          (plugin as { traceIgnores?: string[] }).traceIgnores &&
          plugin.constructor?.name === "TraceEntryPointsPlugin"
        ) {
          const home = os.homedir().replace(/\\/g, "/");
          (plugin as { traceIgnores: string[] }).traceIgnores.push(
            `${home}/**`,
            `${home}/**/*`,
          );
        }
      }
    }
    return config;
  },
};

export default nextConfig;
