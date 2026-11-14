import { loadVoiceContext, recordVoiceEvent, endVoiceSession, subscribeToSubmissionEvents,
  validateSerializedSession } from "./submission-api.mjs";
import { getSearchService } from "./search-service.mjs";
import { attachVoiceWebSocketServer } from "./voice-relay.mjs";

export function attachAtlasVoiceWebSocketServer(server) {
  return attachVoiceWebSocketServer(server, {
    loadContext: loadVoiceContext, recordEvent: recordVoiceEvent, endSession: endVoiceSession,
    validateSession: validateSerializedSession,
    subscribe: (submissionId, handler) => subscribeToSubmissionEvents(submissionId, {
      readyState: 1, send: value => handler(JSON.parse(value)),
    }),
    searchSubmission: (...args) => getSearchService().SearchSubmission(...args),
  });
}
