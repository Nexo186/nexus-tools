import { el } from './dom.js';

export function createProgress({ label = 'Working', value = 0, total = 0 } = {}) {
  const bar = el('div', { class: 'progress-bar' });
  const headLabel = el('span', {}, label);
  const headValue = el('span', {}, total ? `${value} / ${total}` : '');
  const element = el('div', { class: 'progress', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': String(total || 100), 'aria-valuenow': String(value) },
    el('div', { class: 'progress-head' }, headLabel, headValue),
    el('div', { class: 'progress-track' }, bar)
  );
  const update = (nextValue, nextTotal = total, nextLabel = null) => {
    const safeTotal = Math.max(0, Number(nextTotal) || 0);
    const safeValue = Math.max(0, Math.min(safeTotal || 100, Number(nextValue) || 0));
    const percent = safeTotal ? (safeValue / safeTotal) * 100 : 0;
    bar.style.width = `${percent}%`;
    element.setAttribute('aria-valuenow', String(safeValue));
    element.setAttribute('aria-valuemax', String(safeTotal || 100));
    headValue.textContent = safeTotal ? `${safeValue} / ${safeTotal}` : '';
    if (nextLabel) headLabel.textContent = nextLabel;
  };
  update(value, total);
  return { element, update };
}
