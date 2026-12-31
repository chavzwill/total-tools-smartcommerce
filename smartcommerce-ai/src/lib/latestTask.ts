/** One active discovery task. Superseded requests cannot commit UI results. */
export function createLatestTask() {
  let generation = 0;
  return {
    begin() {
      const current = ++generation;
      return () => current === generation;
    },
    invalidate() { generation += 1; },
  };
}
