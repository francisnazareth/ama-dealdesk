import type { IncomingMessage, ServerResponse } from "node:http";

export function handleDriveApi(
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  validateSession: (serialized: string) => unknown,
): Promise<boolean>;
export function publishDriveMail(event: {
  submissionId: string; sender: { displayName: string; company: string }; subject: string; attachmentCount: number;
}): string;
