export type DriveGlyphName = "navigation" | "phone" | "music" | "mail" | "turn" | "microphone";

export function DriveGlyph({ name }: { name: DriveGlyphName }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {name === "navigation" && <path d="m16 3 11 25-11-6-11 6Z" fill="currentColor" stroke="none" />}
      {name === "phone" && <path d="m9 4 5 7-4 4c2 4 4 6 8 8l4-4 7 5c-1 5-4 6-7 5C11 25 6 20 3 10 2 7 4 4 9 4Z" />}
      {name === "music" && <><path d="M12 24V7l14-3v17M12 11l14-3" /><ellipse cx="8" cy="25" rx="4" ry="3" /><ellipse cx="22" cy="22" rx="4" ry="3" /></>}
      {name === "mail" && <><rect x="3" y="6" width="26" height="20" rx="3" /><path d="m4 8 12 10L28 8M4 24l8-8m16 8-8-8" /></>}
      {name === "turn" && <path d="M9 29V11h16m-7-7 7 7-7 7" strokeWidth="3" />}
      {name === "microphone" && <><rect x="11" y="3" width="10" height="17" rx="5" /><path d="M6 14v2a10 10 0 0 0 20 0v-2M16 26v4m-5 0h10" /></>}
    </svg>
  );
}
