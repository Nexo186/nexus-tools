import * as converter from './tools/converter.js';
import * as pdf from './tools/pdf.js';
import * as image from './tools/image.js';
import * as renamer from './tools/renamer.js';
import * as json from './tools/json.js';
import * as text from './tools/text.js';
import * as system from './tools/system.js';

const modules = [converter, pdf, image, renamer, json, text, system];

export const TOOLS = modules.map((module) => ({ ...module.meta, render: module.render }));

export const CATEGORIES = [
  {
    id: 'file-tools',
    name: 'File Tools',
    icon: 'folder',
    description: 'Convert, batch-process and rename files without touching the originals.'
  },
  {
    id: 'pdf-tools',
    name: 'PDF Tools',
    icon: 'pdf',
    description: 'Work with pages, metadata and text in PDF documents.'
  },
  {
    id: 'image-tools',
    name: 'Image Tools',
    icon: 'image',
    description: 'Convert and edit images in batches with explicit quality controls.'
  },
  {
    id: 'text-tools',
    name: 'Text Tools',
    icon: 'text',
    description: 'Clean, transform and count text entirely on this device.'
  },
  {
    id: 'developer-tools',
    name: 'Developer Tools',
    icon: 'code',
    description: 'Structured data helpers for JSON and other developer workflows.'
  },
  {
    id: 'system-utilities',
    name: 'System Utilities',
    icon: 'system',
    description: 'Inspect the local runtime, dependencies and privacy posture.'
  }
];

export function getTool(id) {
  return TOOLS.find((tool) => tool.id === id) || null;
}

export function getCategory(id) {
  return CATEGORIES.find((category) => category.id === id) || null;
}

export function getToolsByCategory(categoryId) {
  return TOOLS.filter((tool) => tool.categoryId === categoryId);
}

export function searchTools(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return TOOLS;
  return TOOLS.filter((tool) =>
    [tool.title, tool.description, tool.category, tool.id].some((value) => String(value).toLowerCase().includes(q))
  );
}
