import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "./i18n";

const isDrive = window.location.pathname === "/drive";
const demoEnabled = import.meta.env.DEMO_MODE === "true";
const Page = lazy(async () => {
  if (isDrive) return import("./drive/DrivePage");
  await import("./styles.css");
  return import("./App");
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {isDrive && !demoEnabled ? (
      <main><h1>Page not found</h1></main>
    ) : (
      <Suspense fallback={null}>
        <I18nProvider>
          <Page />
        </I18nProvider>
      </Suspense>
    )}
  </StrictMode>,
);
