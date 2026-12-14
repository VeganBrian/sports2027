export function spinResult(misses, random = Math.random) {
  const symbol = () => Math.floor(random() * 3);
  if (misses >= 3 || random() < .32) {
    const value = symbol();
    return { values: [value, value, value], misses: 0, prize: value === 2 ? 1000 : 500 };
  }
  // Pick uniformly from the 24 outcomes without a triple.
  const outcomes = [];
  for (let a = 0; a < 3; a++) {
    for (let b = 0; b < 3; b++) {
      for (let c = 0; c < 3; c++) {
        if (a !== b || b !== c) outcomes.push([a, b, c]);
      }
    }
  }
  const values = outcomes[Math.floor(random() * outcomes.length)];
  return { values, misses: misses + 1, prize: new Set(values).size === 2 ? 100 : 0 };
}
