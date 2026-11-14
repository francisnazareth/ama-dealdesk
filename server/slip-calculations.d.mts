import type { SlipData, SlipLayer } from "../src/submission/visualisation/parseSlip.js";

export interface OepPoint { returnPeriod: number; oepBlended: number }
export interface LayerLoss { name: string; elBlended: number; lossOnLine: number }
export type LayerStatus = "Working" | "Exposed" | "Mid" | "Remote";
export const SHOWN_RETURN_PERIODS: number[];
export function layerTop(layer: Pick<SlipLayer, "attachment" | "limit">): number;
export function addedLayerLimit(layer: SlipLayer): { name: string; from: number; to: number; amount: number } | undefined;
export function locateLoss(layers: SlipLayer[], loss: number): string;
export function layerModel(layer: SlipLayer, points: OepPoint[], loss?: LayerLoss): {
  inside: OepPoint[]; status: LayerStatus; headline: string; sentence: string;
} | undefined;
export function reinstatementCount(wording: string): number | undefined;

export interface DerivedLayer extends SlipLayer {
  top: number;
  expiringPremium: number | undefined;
  premiumChange: number | undefined;
  rolPoints: number | undefined;
  added: ReturnType<typeof addedLayerLimit>;
  changed: boolean;
  maxAggregate: number | undefined;
  model: ReturnType<typeof layerModel>;
}
export interface SlipDerived {
  layers: DerivedLayer[];
  limit: number;
  deposit: number;
  top: number;
  retention: number;
  programmeRol: number;
  expiringLimit: number | undefined;
  expiringDeposit: number | undefined;
  expiringProgrammeRol: number | undefined;
  premiumChange: number | undefined;
  lowerRateCount: number;
  addedLimit: number | undefined;
  attention: DerivedLayer;
  bridge: { label: string; layer: string; kind: "rate" | "limit"; value: number; from: number; to: number }[];
  bridgeResidual: number | undefined;
  rateSavings: number;
  limitEffect: number;
  maxAggregate: number | undefined;
  aalNote: string;
  compactOep: OepPoint[] | undefined;
}
export function deriveSlip(data: SlipData, model?: { ep?: OepPoint[]; aal?: number; losses?: LayerLoss[] }): SlipDerived;
