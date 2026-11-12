import { randomUUID } from "node:crypto";
import { WebSocketServer } from "ws";
import {
  subscribeToSubmissionEvents,
  validateSerializedSession,
} from "./submission-api.mjs";

export function attachSubmissionWebSocketServer(server) {
  const webSocketServer = new WebSocketServer({ noServer: true });
  server.on("upgrade", (request, socket, head) => {
    const pathname = decodeURIComponent(
      new URL(request.url ?? "/", "http://localhost").pathname,
    );
    const match = /^\/api\/submissions\/([^/]+)\/events$/.exec(pathname);
    const inbox = pathname === "/api/submissions/events";
    if (!match && !inbox) return;
    webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
      const authenticationTimeout = setTimeout(
        () => webSocket.close(4401, "Authentication required"),
        5000,
      );
      webSocket.once("message", (data) => {
        clearTimeout(authenticationTimeout);
        try {
          const message = JSON.parse(data.toString());
          const actor =
            message.type === "authenticate" &&
            typeof message.session === "string"
              ? validateSerializedSession(message.session)
              : null;
          if (!actor) {
            webSocket.close(4401, "Invalid Atlas session");
            return;
          }
          const submissionId = inbox ? `inbox-${actor.userId}` : match[1];
          const unsubscribe = subscribeToSubmissionEvents(submissionId, webSocket);
          webSocket.on("close", unsubscribe);
          webSocket.send(
            JSON.stringify({
              id: randomUUID(),
              type: "submission.connected",
              submissionId,
              timestamp: new Date().toISOString(),
            }),
          );
        } catch {
          webSocket.close(4400, "Invalid authentication message");
        }
      });
    });
  });
  return () => webSocketServer.close();
}
