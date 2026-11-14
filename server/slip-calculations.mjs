// Slip calculations use millions, as in the visualiser's parsed SlipData.
const amount = value => value.toLocaleString("en-GB", { maximumFractionDigits: 2 });
const rate = value => `${Number((value * 100).toFixed(1))}%`;
const layerName = name => name.replace(/Layer\s*/i, "L");
export const SHOWN_RETURN_PERIODS = [10, 25, 50, 100, 250];

export function layerTop(layer) {
  return layer.attachment + layer.limit;
}

export function addedLayerLimit(layer) {
  if (!layer.prior || layer.attachment !== layer.prior.attachment || layer.limit <= layer.prior.limit) return undefined;
  return { name: layer.name, from: layerTop(layer.prior), to: layerTop(layer), amount: layer.limit - layer.prior.limit };
}

export function locateLoss(layers, loss) {
  const layer = layers.find(layer => loss >= layer.attachment && loss < layerTop(layer));
  if (!layer) return loss < layers[0].attachment ? "below retention" : "above programme";
  const previous = layers.find(next => next.attachment > loss && next.attachment - loss <= 1);
  return previous ? `just below ${layerName(previous.name)}` : `in ${layerName(layer.name)}`;
}

export function layerModel(layer, points, loss) {
  const shown = points.filter(point => SHOWN_RETURN_PERIODS.includes(point.returnPeriod)).sort((a, b) => a.returnPeriod - b.returnPeriod);
  if (!shown.length) return undefined;
  const top = layerTop(layer);
  const inside = shown.filter(point => point.oepBlended >= layer.attachment && point.oepBlended < top);
  const lowest = shown[0], highest = shown[shown.length - 1];
  const status = lowest.oepBlended >= top ? "Working"
    : layer.attachment > highest.oepBlended ? "Remote"
    : lowest.oepBlended >= layer.attachment ? "Exposed" : "Mid";
  const below = [...shown].reverse().find(point => point.oepBlended < layer.attachment);
  const firstHit = shown.find(point => point.oepBlended >= layer.attachment);
  const exhausted = shown.find(point => point.oepBlended >= top);
  const beforeExhaustion = exhausted && [...shown].reverse().find(point => point.oepBlended < top);
  const headline = status === "Working" ? "Working layer"
    : status === "Remote" ? `Beyond 1-in-${highest.returnPeriod}`
    : below && firstHit ? `Attaches 1-in-${below.returnPeriod} to 1-in-${firstHit.returnPeriod}`
    : `Hit at 1-in-${lowest.returnPeriod}`;
  let sentence = status === "Working" ? `Fully used by a 1-in-${lowest.returnPeriod} event (${amount(lowest.oepBlended)}m).`
    : status === "Remote" ? `Not touched by any modelled return period shown; the highest shown is ${amount(highest.oepBlended)}m, below attachment ${amount(layer.attachment)}m.`
    : exhausted && beforeExhaustion ? `Exhausted between 1-in-${beforeExhaustion.returnPeriod} (${amount(beforeExhaustion.oepBlended)}m) and 1-in-${exhausted.returnPeriod} (${amount(exhausted.oepBlended)}m).`
    : `Hit by ${inside.map(point => `1-in-${point.returnPeriod} (${amount(point.oepBlended)}m)`).join(", ") || "none of the return periods shown"}.`;
  if (loss) sentence += ` Expected loss ${amount(loss.elBlended)}m · LoL ${rate(loss.lossOnLine)}.`;
  return { inside, status, headline, sentence };
}

export function reinstatementCount(wording) {
  const numeric = /^(\d+)\s*(?:@|full reinstatement)/i.exec(wording);
  if (numeric) return Number(numeric[1]);
  if (/^one full reinstatement/i.test(wording)) return 1;
  if (/^(none|nil|0|no reinstatements?)$/i.test(wording)) return 0;
  return undefined;
}

export function deriveSlip(data, model = {}) {
  const layers = data.layers.map(layer => {
    const expiringPremium = layer.prior ? layer.prior.limit * layer.prior.rate : undefined;
    const reinstatements = reinstatementCount(layer.reinstatements);
    return {
      ...layer, top: layerTop(layer),
      expiringPremium,
      premiumChange: expiringPremium !== undefined && expiringPremium > 0 ? layer.deposit / expiringPremium - 1 : undefined,
      rolPoints: layer.prior ? (layer.rate - layer.prior.rate) * 100 : undefined,
      added: addedLayerLimit(layer),
      changed: !!layer.prior && (layer.limit !== layer.prior.limit || layer.attachment !== layer.prior.attachment),
      maxAggregate: reinstatements === undefined ? undefined : layer.limit * (1 + reinstatements),
      model: layerModel(layer, model.ep ?? [], model.losses?.find(loss => loss.name === layer.name)),
    };
  });
  const limit = layers.reduce((sum, layer) => sum + layer.limit, 0);
  const deposit = layers.reduce((sum, layer) => sum + layer.deposit, 0);
  const top = Math.max(...layers.map(layer => layer.top));
  const hasPrior = layers.every(layer => layer.prior !== undefined);
  const expiringLimit = hasPrior ? layers.reduce((sum, layer) => sum + layer.prior.limit, 0) : undefined;
  const expiringDeposit = hasPrior ? layers.reduce((sum, layer) => sum + layer.expiringPremium, 0) : undefined;
  const rateEffects = hasPrior ? layers.map(layer => ({
    label: `${layerName(layer.name)} rate`, layer: layer.name, kind: "rate",
    value: layer.prior.limit * (layer.rate - layer.prior.rate),
  })) : [];
  const limitEffects = hasPrior ? layers.filter(layer => layer.limit !== layer.prior.limit).map(layer => ({
    label: `${layerName(layer.name)} ${layer.limit - layer.prior.limit > 0 ? "+" : ""}${amount(layer.limit - layer.prior.limit)}m`,
    layer: layer.name, kind: "limit", value: (layer.limit - layer.prior.limit) * layer.rate,
  })) : [];
  let running = expiringDeposit ?? 0;
  const bridge = [...rateEffects, ...limitEffects].map(step => {
    const from = running;
    running += step.value;
    return { ...step, from, to: running };
  });
  const changes = layers.filter(layer => layer.premiumChange !== undefined);
  const attention = [...changes].sort((a, b) => Number(b.changed) - Number(a.changed) || Math.abs(b.premiumChange) - Math.abs(a.premiumChange))[0];
  return {
    layers, limit, deposit, top, retention: data.retention, programmeRol: deposit / limit,
    expiringLimit, expiringDeposit,
    expiringProgrammeRol: expiringDeposit !== undefined && expiringLimit ? expiringDeposit / expiringLimit : undefined,
    premiumChange: expiringDeposit ? deposit / expiringDeposit - 1 : undefined,
    lowerRateCount: layers.filter(layer => layer.prior && layer.rate < layer.prior.rate).length,
    addedLimit: expiringLimit === undefined ? undefined : limit - expiringLimit,
    attention, bridge, bridgeResidual: hasPrior ? deposit - running : undefined,
    rateSavings: -rateEffects.reduce((sum, step) => sum + step.value, 0),
    limitEffect: limitEffects.reduce((sum, step) => sum + step.value, 0),
    maxAggregate: layers.every(layer => layer.maxAggregate !== undefined) ? layers.reduce((sum, layer) => sum + layer.maxAggregate, 0) : undefined,
    aalNote: model.aal === undefined ? "Load cat model outputs to show AAL and blended OEP."
      : `AAL ${amount(model.aal)} sits ${locateLoss(data.layers, model.aal)}.`,
    compactOep: model.ep?.filter(point => [100, 250].includes(point.returnPeriod)),
  };
}
