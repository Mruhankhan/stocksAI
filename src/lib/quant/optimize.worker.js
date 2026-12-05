// Runs optimisation off the main thread so the terminal stays responsive.
// Cancellation: the page terminates this worker; nothing partial is reported
// as a finished result.
import { optimize, walkForward } from './optimize.js';

self.onmessage = event => {
  const { id, kind, payload } = event.data || {};
  let last = 0;
  const onProgress = fraction => {
    const now = Date.now();
    if (now - last > 120 || fraction >= 1) { last = now; self.postMessage({ id, type: 'progress', fraction }); }
  };
  try {
    const result = kind === 'walkForward' ? walkForward({ ...payload, onProgress }) : optimize({ ...payload, onProgress });
    self.postMessage({ id, type: 'done', result });
  } catch (error) {
    self.postMessage({ id, type: 'error', message: error.message || String(error) });
  }
};
