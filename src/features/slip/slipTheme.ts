import type { CSSProperties } from "react";

export const slipTheme = {
  ink: "#1B2433",
  muted: "#5B6878",
  line: "#D9DEE7",
  card: "#F7F9FC",
  page: "#F3F5F9",
  blue: "#2E5AAC",
  layers: ["#C9D6EE", "#A9BFE6", "#88A6DC", "#5F86CC"],
  accent: "#E07A1F",
  paleAccent: "#FFF7EF",
  hatch: "#FCE9D6",
  loss: "#B4232A",
  decrease: "#2F7D4F",
  retention: "#ECEFF3",
} as const;

export const slipThemeStyle = {
  "--slip-ink": slipTheme.ink,
  "--slip-muted": slipTheme.muted,
  "--slip-line": slipTheme.line,
  "--slip-card": slipTheme.card,
  "--slip-page": slipTheme.page,
  "--slip-blue": slipTheme.blue,
  "--slip-accent": slipTheme.accent,
  "--slip-pale-accent": slipTheme.paleAccent,
  "--slip-decrease": slipTheme.decrease,
  "--slip-loss": slipTheme.loss,
} as CSSProperties;
