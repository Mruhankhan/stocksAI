const $ = selector => document.querySelector(selector);
export const feedbackMarkup = `    <div class="bt-toast" id="bt-toast" role="status" aria-live="polite" hidden></div>
    <dialog class="bt-dialog" id="bt-dialog"><form method="dialog"><p id="bt-dialog-text"></p><div class="bt-dialog-actions"><button value="cancel" class="bt-button">Cancel</button><button value="ok" class="bt-button bt-danger" id="bt-dialog-ok">Confirm</button></div></form></dialog>
`;
let toastTimer = null;
export function toast(message, kind = 'info') {
  const el = $('#bt-toast');
  el.textContent = message;
  el.dataset.kind = kind;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, kind === 'error' ? 7000 : 4000);
}

export function confirmDialog(text, okLabel = 'Confirm') {
  const dialog = $('#bt-dialog');
  $('#bt-dialog-text').textContent = text;
  $('#bt-dialog-ok').textContent = okLabel;
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
    dialog.showModal();
  });
}
