import { InputCardVisualiser, type InputCardUploadProps } from "./InputCardVisualiser";
import { CatModelVisualisation, CAT_MODEL_VIEWS, catModelFindings, catModelProvenance, parseCatModel, type CatModelData } from "./model/CatModelVisualisation";
import type { ProgrammeLayer, VisualiserSource } from "./types";

async function parse(source: VisualiserSource) {
  if (!source.file) throw new Error("The cat model workbook is not available for preview.");
  return parseCatModel(source.file);
}
export function CatModelInputCard({ slipLayers, onData, ...props }: InputCardUploadProps & {
  slipLayers?: ProgrammeLayer[];
  onData: (data: CatModelData | undefined) => void;
}) {
  return <InputCardVisualiser {...props} documentType="cat_model_outputs" parse={parse}
    views={CAT_MODEL_VIEWS} findings={data => catModelFindings(data, slipLayers)}
    provenance={catModelProvenance} onData={onData}
    renderCompact={data => <CatModelVisualisation data={data} compact slipLayers={slipLayers} />}
    renderView={(data, view) => <CatModelVisualisation data={data} view={view} slipLayers={slipLayers} />} />;
}
