import { el } from './dom.js';
import { icon } from './icons.js';

export function folderPicker({ value = '', placeholder = 'No folder selected', buttonLabel = 'Choose folder', onChoose }) {
  const pathText = el('span', { class: 'folder-picker-path', title: value || '' }, value || placeholder);
  const button = el('button', { class: 'btn btn-sm', type: 'button' }, icon('folder', 14), buttonLabel);
  button.addEventListener('click', () => onChoose?.());
  const element = el('div', { class: 'folder-picker' }, icon('folder', 16), pathText, button);
  return {
    element,
    setValue(next) {
      pathText.textContent = next || placeholder;
      pathText.title = next || '';
    },
    get value() {
      return pathText.title;
    }
  };
}

export function qualityBadge(quality) {
  const map = {
    high: ['High fidelity', 'success'],
    basic: ['Basic', 'info'],
    'layout-limited': ['Layout simplified', 'warning'],
    'text-only': ['Text only', 'warning']
  };
  const [label, variant] = map[quality] || [quality || 'Unknown', 'neutral'];
  return el('span', { class: `badge badge-${variant}` }, label);
}
