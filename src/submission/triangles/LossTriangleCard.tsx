import { InputCardVisualiser, type InputCardUploadProps } from "../visualisation/InputCardVisualiser";
import type { VisualiserSource } from "../visualisation/types";
import { parseLossTriangles, triangleFindings } from "./parseLossTriangles";
import { TriangleExplorer } from "./TriangleExplorer";
import { TriangleHeatmap } from "./TriangleHeatmap";

const views = [
  { value: "heatmap", label: "Heatmap" },
  { value: "curves", label: "Development curves" },
  { value: "comparison", label: "Paid vs incurred" },
];
const parse = (source: VisualiserSource) => parseLossTriangles(source.file, source.lossHistory);

export function LossTriangleCard(props: InputCardUploadProps) {
  return <InputCardVisualiser {...props} documentType="loss_triangles" views={views} parse={parse}
    findings={triangleFindings}
    renderCompact={(data, maximise) => <TriangleHeatmap data={data} compact onSelect={year => maximise(year)} />}
    renderView={(data, view, initialEventYear) => <TriangleExplorer data={data} view={view} initialEventYear={initialEventYear} />} />;
}
