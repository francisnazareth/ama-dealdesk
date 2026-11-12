import { InputCardVisualiser, type InputCardUploadProps } from "./InputCardVisualiser";
import { ExposureVisualisation, EXPOSURE_VIEWS, exposureFindings, parseExposureSchedule } from "./exposure/ExposureVisualisation";
import type { VisualiserSource } from "./types";
import type { ExposureData } from "./exposure/parseExposureSchedule";

async function parse(source: VisualiserSource) {
  if (!source.file) throw new Error("The exposure workbook is not available for preview.");
  return parseExposureSchedule(source.file, source.geocodesCsv);
}
export function ExposureInputCard(props: InputCardUploadProps & { onData?: (data: ExposureData | undefined) => void }) {
  return <InputCardVisualiser {...props} documentType="exposure_schedule" parse={parse}
    views={EXPOSURE_VIEWS} findings={exposureFindings}
    renderCompact={data => <ExposureVisualisation data={data} compact />}
    renderView={(data, view) => <ExposureVisualisation data={data} view={view} />} />;
}
