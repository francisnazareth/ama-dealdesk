export interface ProgrammeLayer {
  name: string;
  limit: number;
  attachment: number;
  exhaustion: number;
}
export interface VisualiserSource {
  file?: Blob;
  lossHistory?: unknown;
  currentTerms?: unknown;
  priorTerms?: unknown;
  clauseLibrary?: unknown;
  submissionBrief?: unknown;
  geocodesCsv?: string;
}
export const INPUT_VISUALISER_FOOTER = "EUR millions, gross, indexed/modelled for 2027. Fictitious demo data.";
