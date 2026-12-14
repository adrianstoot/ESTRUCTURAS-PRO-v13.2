// Lower bounds for nominal products in RD 470/2021, tables 83.1.d and 83.2.2.d.
// Product qualification and material certificates remain outside this lookup.
const rows = new Map([
  ['S235', [[235, 360], [215, 360]]],
  ['S275', [[275, 430], [255, 410]]],
  ['S355', [[355, 490], [335, 470]]],
  ['S450', [[450, 550], [410, 530]]],
  ['S460 M', [[460, 540], [430, 530]]],
]);

export function nominalSteelStrength(grade, thicknessMm) {
  const label = String(grade || '').toUpperCase().replace(/\s+/g, '');
  const key = label === 'S460M' ? 'S460 M' : /^(S235|S275|S355|S450)(JR|J0|J2|K2)$/.exec(label)?.[1];
  if (!rows.has(key) || !Number.isFinite(thicknessMm) || thicknessMm <= 0 || thicknessMm > 80) return null;
  const [fy, fu] = rows.get(key)[thicknessMm <= 40 ? 0 : 1];
  return { key, fy, fu, clause: key === 'S460 M' ? '83.2.2.d' : '83.1.d' };
}
