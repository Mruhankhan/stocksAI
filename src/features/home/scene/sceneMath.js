export const cameraFrames = [
  { at: 0, position: [0, 0.2, 8.8], target: [0, 0, 0] },
  { at: 0.22, position: [1.2, 0.4, 6.7], target: [0, 0, -2] },
  { at: 0.45, position: [-1.5, 1, 0.8], target: [0, 0, -9] },
  { at: 0.64, position: [1.1, 0.3, -7.4], target: [0, 0, -14] },
  { at: 0.82, position: [0, 0, -8.5], target: [0, 0, -14] },
  { at: 1, position: [0, 0.1, -7.1], target: [0, 0, -14] },
];

export function sampleCamera(progress) {
  const end = cameraFrames.length - 1;
  const index = Math.min(end - 1, Math.max(0, Math.floor(progress * end)));
  const local = Math.min(1, Math.max(0, progress * end - index));
  const eased = local * local * (3 - 2 * local);
  const current = cameraFrames[index];
  const next = cameraFrames[index + 1];
  return {
    position: current.position.map((value, axis) => value + (next.position[axis] - value) * eased),
    target: current.target.map((value, axis) => value + (next.target[axis] - value) * eased),
  };
}

export function smoothRange(value, start, end) {
  const normalized = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return normalized * normalized * (3 - 2 * normalized);
}

export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
