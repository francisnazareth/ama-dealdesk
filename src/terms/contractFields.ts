import definitions from "../../contracts/config/contract-fields.json";
import type { ContractFieldName, ContractPreviewData, ContractSection } from "./types";

export const contractSections: Record<ContractSection, string> = {
  letterhead: "Letterhead",
  schedule: "Article 1 - Schedule",
  premium: "Article 3 - Premium wording",
  loss: "Article 4 - Loss definitions",
  conditions: "Article 5 - Additional conditions and exclusions",
  security: "Article 7 - Security and subscription",
  law: "Article 8 - Law and jurisdiction",
  signing: "Signing schedule",
};

function isFieldName(key: string): key is ContractFieldName {
  return Object.hasOwn(definitions, key);
}

export const contractFieldDefinitions = Object.keys(definitions).filter(isFieldName)
  .map(id => ({ id, ...definitions[id] }));

export function contractFieldValues(data: ContractPreviewData): Record<ContractFieldName, string> {
  return {
    legalName: data.letterhead.legalName ?? "",
    address: data.letterhead.addressLines.join("\n"),
    logoPath: data.letterhead.logoPath ?? "",
    contractType: data.schedule.contractType ?? "",
    programmeName: data.schedule.programmeName ?? "",
    underwritingYear: data.schedule.underwritingYear?.toString() ?? "",
    reinsured: data.schedule.reinsured ?? "",
    inception: data.schedule.inception?.slice(0, 10) ?? "",
    expiry: data.schedule.expiry?.slice(0, 10) ?? "",
    basis: data.schedule.basis ?? "",
    territory: data.schedule.territory ?? "",
    perils: data.schedule.perils ?? "",
    interest: data.schedule.interest ?? "",
    instalments: data.premium.instalments ?? "",
    paymentTerms: data.premium.paymentTerms ?? "",
    adjustment: data.premium.adjustment ?? "",
    ultimateNetLoss: "", lossOccurrence: "", conditions: "", security: "",
    subscription: "", law: "", leadFollow: "", subscribers: "",
    ...data.draft.contractFields,
  };
}
