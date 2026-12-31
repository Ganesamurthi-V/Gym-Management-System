/**
 * Edit distance as column detection needs it: 0, 1, or 2 for "more than 1" (an adjacent swap too).
 * One pass over the text, because it runs for every alias against every cell of the header scan and a
 * full distance table there froze phones.
 */
export function oneEditDistance(a: string, b: string): 0 | 1 | 2 {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 1) return 2;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  // Past the first difference the rest must match: skip it in the longer text, or in both (substitution).
  const restA = a.length >= b.length ? i + 1 : i;
  const restB = b.length >= a.length ? i + 1 : i;
  return a.slice(restA) === b.slice(restB) ? 1 : 2;
}
