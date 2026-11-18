import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useI18n } from "../i18n";
import { bindService } from "./bindService";

export function ResetDemoTreatyMenuItem({ reference, onReset }: {
  reference: string;
  onReset: () => void;
}) {
  const { t } = useI18n();
  const [canReset, setCanReset] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    void bindService.context(reference).then(context => {
      if (active) setCanReset(context.canReset);
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : "The demo reset controls could not be loaded.");
    });
    return () => { active = false; };
  }, [reference, attempt]);

  const reset = async () => {
    if (inFlight.current || !window.confirm("Reset pricing decisions to undecided, restore the original Legal referral and void pending quote approvals? Unsaved changes in this view will be discarded. Audit history and existing Outlook drafts are not deleted.")) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await bindService.reset(reference);
      onReset();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The demo treaty could not be reset.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return <>
    {canReset && <button type="button" role="menuitem" disabled={busy} onClick={() => void reset()}>
      <RefreshCw size={15} aria-hidden="true" /> {t(busy ? "Resetting demo treaty..." : "Reset demo treaty")}
    </button>}
    {error && <p className="inline-error" role="alert">{error}</p>}
    {!canReset && error && <button type="button" role="menuitem" onClick={() => {
      setError("");
      setAttempt(value => value + 1);
    }}>{t("Retry reset controls")}</button>}
  </>;
}
