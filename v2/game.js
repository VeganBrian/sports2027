const misses = [
  [0, 1, 2], [0, 2, 1], [1, 0, 2],
  [1, 2, 0], [2, 0, 1], [2, 1, 0]
];

export function spinResult(completedSpins, random = Math.random) {
  if (completedSpins < 2) return { values: misses[Math.floor(random() * misses.length)], prize: 0 };
  const symbol = () => Math.floor(random() * 3);
  if (completedSpins === 2 || (completedSpins >= 3 && random() < .32)) {
    const value = symbol();
    return { values: [value, value, value], prize: value === 2 ? 1000 : 500 };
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
  return { values, prize: new Set(values).size === 2 ? 100 : 0 };
}
