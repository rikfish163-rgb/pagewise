import vinext from "vinext";
import { defineConfig } from "vite";

export default defineConfig(async () => {
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    plugins: [
      vinext(),
      cloudflare({
        persistState: process.env.PAGEWISE_LOCAL_STATE_DIR
          ? { path: process.env.PAGEWISE_LOCAL_STATE_DIR }
          : true,
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
      }),
    ],
  };
});
