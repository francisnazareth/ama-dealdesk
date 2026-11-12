/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { handleSubmissionApi, startEmailIntakeWorker } from "./server/submission-api.mjs";
import { attachSubmissionWebSocketServer } from "./server/submission-websocket.mjs";

export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ""));
  return {
    define: {
      "import.meta.env.DEMO_MODE": JSON.stringify(process.env.DEMO_MODE ?? "false"),
    },
    plugins: [
      react(),
      {
        name: "atlas-submission-api",
        configureServer(server) {
          if (server.httpServer) attachSubmissionWebSocketServer(server.httpServer);
          const stopEmailWorker = startEmailIntakeWorker();
          server.httpServer?.once("close", stopEmailWorker);
          server.middlewares.use((request, response, next) => {
            const pathname = decodeURIComponent(
              new URL(request.url ?? "/", "http://localhost").pathname,
            );
            if (!pathname.startsWith("/api/")) {
              next();
              return;
            }
            void handleSubmissionApi(request, response, pathname)
              .then((handled) => {
                if (!handled) next();
              })
              .catch(next);
          });
        },
      },
    ],
    test: {
      environment: "jsdom",
    },
  };
});
