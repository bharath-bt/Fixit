export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string | number | null,
  parent?: HTMLElement | null,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null && text !== '') {
    node.textContent = String(text);
  }
  if (className) node.className = className;
  if (parent) parent.appendChild(node);
  return node;
}

export function actionBtn(
  text: string,
  onClick: (ev: MouseEvent) => void,
  parent?: HTMLElement | null,
  className?: string,
): HTMLButtonElement {
  const b = el('button', text, parent, className);
  b.type = 'button';
  b.onclick = onClick;
  return b;
}

export function labeledInput(
  parent: HTMLElement,
  opts: {
    id: string;
    label: string;
    type?: string;
    value?: string;
    placeholder?: string;
    min?: string;
    max?: string;
    step?: string;
    required?: boolean;
    onInput?: (value: string) => void;
  },
): HTMLInputElement | HTMLTextAreaElement {
  const wrap = el('div', '', parent, 'field');
  const lbl = el('label', opts.label, wrap);
  lbl.htmlFor = opts.id;
  const isArea = opts.type === 'textarea';
  const input = document.createElement(isArea ? 'textarea' : 'input') as
    | HTMLInputElement
    | HTMLTextAreaElement;
  input.id = opts.id;
  if (!isArea && opts.type) (input as HTMLInputElement).type = opts.type;
  if (opts.placeholder) input.placeholder = opts.placeholder;
  if (opts.value !== undefined) input.value = opts.value;
  if (!isArea && opts.min !== undefined) (input as HTMLInputElement).min = opts.min;
  if (!isArea && opts.max !== undefined) (input as HTMLInputElement).max = opts.max;
  if (!isArea && opts.step !== undefined) (input as HTMLInputElement).step = opts.step;
  if (opts.required) input.required = true;
  if (isArea) (input as HTMLTextAreaElement).rows = 3;
  if (opts.onInput) {
    input.addEventListener('input', () => opts.onInput?.(input.value));
  }
  wrap.appendChild(input);
  return input;
}

export function labeledSelect(
  parent: HTMLElement,
  opts: {
    id: string;
    label: string;
    options: Array<{ value: string; label: string }>;
    value: string;
    onChange: (value: string) => void;
  },
): HTMLSelectElement {
  const wrap = el('div', '', parent, 'field');
  const lbl = el('label', opts.label, wrap);
  lbl.htmlFor = opts.id;
  const sel = el('select', '', wrap);
  sel.id = opts.id;
  opts.options.forEach((o) => {
    const opt = el('option', o.label, sel);
    opt.value = o.value;
    if (o.value === opts.value) opt.selected = true;
  });
  sel.onchange = () => opts.onChange(sel.value);
  return sel;
}

export function banner(parent: HTMLElement, text: string, kind: 'info' | 'error' | 'ok' = 'info'): HTMLElement {
  const b = el('div', text, parent, `notice notice-${kind}`);
  b.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  return b;
}

export function badge(parent: HTMLElement, text: string, kind = 'neutral'): HTMLElement {
  return el('span', text, parent, `badge badge-${kind}`);
}

export function loadingState(parent: HTMLElement, label = 'Loading…'): HTMLElement {
  const box = el('div', '', parent, 'state-box');
  box.setAttribute('role', 'status');
  el('span', label, box, 'muted');
  return box;
}

export function emptyState(parent: HTMLElement, title: string, detail: string, cta?: { label: string; onClick: () => void }): HTMLElement {
  const box = el('div', '', parent, 'state-box');
  el('b', title, box);
  el('p', detail, box);
  if (cta) {
    actionBtn(cta.label, cta.onClick, box, 'main');
  }
  return box;
}

export function showModal(
  title: string,
  buildBody: (body: HTMLElement, close: () => void) => void,
  opts?: { wide?: boolean },
): HTMLDialogElement {
  const dlg = document.createElement('dialog');
  dlg.className = opts?.wide ? 'modal modal-wide' : 'modal';
  dlg.setAttribute('aria-label', title);

  const head = el('div', '', dlg, 'modal-head');
  el('h3', title, head);
  const close = () => {
    dlg.close();
    dlg.remove();
  };
  const closeBtn = actionBtn('×', close, head, 'icon-btn');
  closeBtn.setAttribute('aria-label', 'Close dialog');

  const body = el('div', '', dlg, 'modal-body');
  buildBody(body, close);

  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) close();
  });
  dlg.addEventListener('cancel', () => dlg.remove());

  document.body.appendChild(dlg);
  dlg.showModal();
  return dlg;
}

export function kvRow(parent: HTMLElement, label: string, value: string): HTMLElement {
  const row = el('div', '', parent, 'kv-row');
  el('span', label, row, 'muted');
  el('strong', value, row);
  return row;
}

export function showToast(message: string, tone: 'ok' | 'info' | 'warn' = 'info'): void {
  let stack = document.getElementById('toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'toast-stack';
    stack.className = 'toast-stack';
    stack.setAttribute('aria-live', 'polite');
    stack.setAttribute('aria-atomic', 'false');
    document.body.appendChild(stack);
  }
  const item = document.createElement('div');
  item.className = `toast-item toast-${tone}`;
  item.setAttribute('role', 'status');
  item.textContent = message;
  stack.appendChild(item);

  window.setTimeout(() => {
    item.classList.add('toast-out');
    window.setTimeout(() => item.remove(), 220);
  }, 3400);
}

const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export function isSafeImageDataUrl(url: string | undefined | null): boolean {
  if (!url || typeof url !== 'string') return false;
  return SAFE_IMAGE_DATA_URL_RE.test(url.trim());
}

