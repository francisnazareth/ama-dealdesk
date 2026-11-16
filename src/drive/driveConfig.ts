import organization from "../../appsettings/organization.json";

export const DRIVE_DURATION_SEC = 300;

export interface DriveMail {
  submissionId?: string;
  sender: string;
  subject: string;
  attachmentCount: number;
}

export const driveConfig = {
  mail: {
    sender: "Demo broker",
    subject: "Demo submission notification",
    attachmentCount: 0,
  } satisfies DriveMail,
  streets: ["Mythenquai", "General-Guisan-Quai", "Stockerstrasse", "Bleicherweg", "Talstrasse"],
  destination: `${organization.name} office`,
  track: "Instrumental music",
  station: "Local soundtrack",
  nowPlaying: "Now playing",
  assistant: "CAR ASSISTANT",
  mailLabel: "MAIL · NOW",
  readAloud: "Read aloud",
  attachments: "attachments",
  hint: "Press the voice button and say 'Open Atlas'",
  atlas: "Atlas",
  start: "Start drive",
  wakeUnavailable: "Say 'Open Atlas' unavailable. Press A",
  voiceToast: "Atlas will have this submission ready at your desk",
  audioError: "Audio unavailable. The email is shown below.",
  musicError: "Music unavailable. The driving demo is still ready.",
  feedError: "Live mail unavailable. Presenter controls remain ready.",
  sessionHint: "Sign in to Atlas first to receive live mail.",
  routeComplete: "You have arrived",
  voices: {
    carAssistant: { id: "car-assistant", language: "en-GB", preferred: /female|samantha|zira|hazel|susan|serena|jenny|aria/i },
    atlas: { id: "atlas", language: "en-US", preferred: /guy|david|daniel|george/i },
  },
};

export function mailCaption(mail: DriveMail): string {
  return `You have one new email from ${mail.sender}: ${mail.subject.replace(/:\s*/g, " ")}.`;
}

export function readDriveOptions(search: string) {
  const params = new URLSearchParams(search);
  const seconds = (name: string, fallback: number, minimum: number) => {
    const raw = params.get(name);
    if (raw === null || raw.trim() === "") return fallback;
    const value = Number(raw);
    return Number.isFinite(value) && value >= minimum ? value : fallback;
  };
  return {
    duration: seconds("duration", DRIVE_DURATION_SEC, 1),
    hints: params.get("hints") === "1",
    autostartMailAfter: seconds("autostartMailAfter", 0, 0),
    wakeAuto: params.get("wake") === "auto",
    submissionId: params.get("submissionId") || undefined,
  };
}

export function tripAt(progress: number, now: number) {
  const remaining = 1 - Math.min(1, Math.max(0, progress));
  const minutes = Math.ceil(18 * remaining);
  const km = remaining === 0 ? "0" : (Math.ceil(110 * remaining) / 10).toFixed(1);
  return { minutes, km, arrival: new Date(now + minutes * 60_000) };
}

export function localTime(date: Date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
