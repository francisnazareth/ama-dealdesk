import { useCallback, useState } from "react";
import { InputCardVisualiser, type InputCardUploadProps } from "./InputCardVisualiser";
import { SlipCompact } from "../../features/slip/SlipCompact";
import { SlipComparison, SlipKeyTerms, SlipTowerModel } from "../../features/slip/SlipDialogViews";
import { deriveSlipDetails, displayDate } from "../../features/slip/slipDerived";
import { parseSlip, slipFindings, type SlipData } from "./parseSlip";
import type { VisualiserSource } from "./types";
import type { ExposureData } from "./exposure/parseExposureSchedule";
import type { Clock } from "../../../server/clock.mjs";
import { useNow } from "../../useNow";
export type { SlipData } from "./parseSlip";

const views = [{ value: "tower", label: "Tower + model" }, { value: "comparison", label: "Expiring vs proposed" }, { value: "terms", label: "Key terms" }];
export function SlipInputCard({ modelEp, modelAal, modelLosses, exposure, quoteDeadline, onData, getNow, ...props }: InputCardUploadProps & {
  modelEp?: { returnPeriod: number; oepBlended: number }[];
  modelAal?: number;
  modelLosses?: { name: string; elBlended: number; lossOnLine: number }[];
  exposure?: ExposureData;
  quoteDeadline?: string;
  getNow?: Clock;
  onData: (data: SlipData | undefined) => void;
}) {
  const now = useNow(getNow);
  const [source, setSource] = useState<VisualiserSource>();
  const parse = useCallback(async (value: VisualiserSource) => {
    const data = await parseSlip(value);
    setSource(value);
    return data;
  }, []);
  const details = deriveSlipDetails(source?.currentTerms, source?.priorTerms, source?.clauseLibrary, quoteDeadline, source?.submissionBrief);
  return <InputCardVisualiser {...props} documentType="broker_slip" waitForExtraction parse={parse}
    views={views} findings={slipFindings} onData={onData}
    provenance={() => <span className="slip-dialog-subtitle">{details.cedent ?? "Cedent not reported"} · {details.programme ?? "Programme not reported"} {displayDate(details.inception)} · UMR {details.umr ?? props.umr}</span>}
    viewFooter={view => view === "comparison" ? "Expiring premium = expiring limit × expiring ROL. Premium bridge uses parsed rate and limit changes."
      : view === "terms" ? "Source: extracted broker slip terms and confirmed quote deadline. Missing terms are labelled; clause status uses the programme's clause library, never illustrative matches."
      : "Source: extracted slip layers and uploaded cat model outputs. Hatched = new limit; red dashed = blended OEP; grey dashed = AAL."}
    renderCompact={data => <SlipCompact data={data} ep={modelEp} aal={modelAal} losses={modelLosses} />}
    renderView={(data, view) => view === "tower" ? <SlipTowerModel data={data} ep={modelEp} aal={modelAal} losses={modelLosses} />
      : view === "comparison" ? <SlipComparison data={data} /> : <SlipKeyTerms data={data} details={details} sites={exposure?.sites} today={now} />} />;
}
