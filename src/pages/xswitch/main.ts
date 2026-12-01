/**
 * XSwitch Popup - 原生 JS 实现（无 React/Antd 依赖）
 *
 * 性能优化：
 * 1. 移除 React 19 + Antd 6（原 bundle 612KB → 预计 <30KB）
 * 2. Monaco Editor 延迟加载（首屏不阻塞）
 * 3. 初始化状态使用单次 Storage 快照，错误校验后置
 * 4. saveConfig 增加防抖（300ms），已有配置打开时不再原样保存
 */
import {
  MONACO_VS_PATH,
  LANGUAGE_JSON,
  FORMAT_DOCUMENT_CMD,
  ANYTHING,
  POPUP_HTML_PATH,
  HELP_DOC_PATH,
  HELP_URL,
  DEFAULT_DATA,
  DEFAULT_DUP_DATA,
  PLATFORM_MAC,
  KEY_CODE_S,
  RULE_COMPLETIONS,
  RULE_NAME_MAX_LENGTH,
} from '../../constants';
import { Enabled } from '../../enums';
import {
  getConfig,
  saveConfig,
  setChecked as setCheckedStorage,
  openLink,
  setEditingConfigKey,
  setConfigItems,
  setConfigItemPinned,
  getConfigItems,
  getConfigErrors,
  getPopupSnapshot,
  removeUnusedItems,
  exportAllConfigs,
  importConfigs,
  detectImportConflicts,
  setOptions,
} from '../../chrome-storage';
import type { ExportConfigData } from '../../chrome-storage';
import { getEditorConfig } from '../../editor-config';
import { getDisplayItems } from '../../config-display';
import { createGroupId, installXSwitchApi } from '../../xswitch-api';

import './xswitch.css';

// 构建时由 rspack DefinePlugin 从 manifest.json 注入
declare const __XS_VERSION__: string;

// Ant Design PushpinFilled 图标路径（内联，避免引入图标运行时依赖）
const PIN_PATH_D =
  'M878.3 392.1L631.9 145.7c-6.5-6.5-15-9.7-23.5-9.7s-17 3.2-23.5 9.7L423.8 306.9c-12.2-1.4-24.5-2-36.8-2-73.2 0-146.4 24.1-206.5 72.3-15.4 12.3-16.6 35.4-2.7 49.4l181.7 181.7-215.4 215.2a15.8 15.8 0 00-4.6 9.8l-3.4 37.2c-.9 9.4 6.6 17.4 15.9 17.4.5 0 1 0 1.5-.1l37.2-3.4c3.7-.3 7.2-2 9.8-4.6l215.4-215.4 181.7 181.7c6.5 6.5 15 9.7 23.5 9.7 9.7 0 19.3-4.2 25.9-12.4 56.3-70.3 79.7-158.3 70.2-243.4l161.1-161.1c12.9-12.8 12.9-33.8 0-46.8z';

// ---- 状态 ----
interface ConfigItem {
  id: string;
  name: string;
  active: boolean;
  pinnedAt?: number;
}

let items: ConfigItem[] = [];
let configErrors: Record<string, string> = {};
let editingKey = '0';
let checked = true;
let clearCacheEnabled = true;
let corsEnabled = true;
let editor: any = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

// ---- DOM 引用 ----
let tabsEl: HTMLUListElement;
let editorContainer: HTMLDivElement;
let toggleEl: HTMLButtonElement;
let newInput: HTMLInputElement;

// ---- 工具函数 ----
function $(sel: string, parent: Element | Document = document): Element | null {
  return parent.querySelector(sel);
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string>,
  text?: string
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    Object.entries(attrs).forEach(([k, v]) => {
      if (k === 'className') el.className = v;
      else el.setAttribute(k, v);
    });
  }
  if (text) el.textContent = text;
  return el;
}

// ---- 防抖保存 ----
function debouncedSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (editor && editingKey) {
      saveConfig(editor.getValue(), editingKey).then(refreshConfigErrors);
    }
  }, 300);
}

async function refreshConfigErrors() {
  configErrors = await getConfigErrors();
  if (!tabsEl.querySelector('.rename-input')) renderTabs();
}

// ---- 渲染规则列表 ----
function renderTabs() {
  tabsEl.innerHTML = '';
  const query = newInput.value.trim().toLocaleLowerCase();
  const visibleItems = getDisplayItems(items).filter((item) => item.name.toLocaleLowerCase().includes(query));
  if (!visibleItems.length) {
    const empty = createEl('li', { className: 'search-empty', role: 'status' }, 'No matches. Press Enter to add a rule.');
    tabsEl.appendChild(empty);
  }
  visibleItems.forEach((item) => {
    const li = createEl('li');
    li.id = item.id;
    li.draggable = true;
    if (item.id === editingKey) li.classList.add('editing');

    // checkbox
    const cb = createEl('input', { type: 'checkbox', className: 'tab-checkbox' }) as HTMLInputElement;
    cb.checked = item.active;
    cb.addEventListener('change', () => {
      const next = items.map((i) =>
        i.id === item.id ? { ...i, active: cb.checked } : i
      );
      items = next;
      setConfigItems(next);
    });
    cb.addEventListener('click', (e) => e.stopPropagation());
    li.appendChild(cb);

    // label
    const label = createEl('span', { className: 'label' }, `\u00a0${item.name}`);
    li.appendChild(label);

    const configError = configErrors[item.id];
    if (configError) {
      const errorBadge = createEl('span', {
        className: 'config-error',
        title: configError,
        role: 'img',
        'aria-label': configError,
      });
      errorBadge.textContent = '!';
      li.appendChild(errorBadge);
    }

    if (item.pinnedAt) {
      const pin = createEl('span', { className: 'pin-icon', title: 'Pinned', 'aria-label': 'Pinned' });
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '64 64 896 896');
      svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', PIN_PATH_D);
      svg.appendChild(path);
      pin.appendChild(svg);
      li.appendChild(pin);
    }

    // more icon
    const more = createEl('span', { className: 'more-icon' }, '⋯');
    more.addEventListener('click', (e) => {
      e.stopPropagation();
      showItemMenu(item, more);
    });
    li.appendChild(more);

    // 点击切换
    li.addEventListener('click', () => switchTab(item.id));

    // 拖拽
    li.addEventListener('dragstart', (ev) => {
      (ev as DragEvent).dataTransfer!.setData('text/plain', item.id);
      (ev as DragEvent).dataTransfer!.effectAllowed = 'move';
      li.classList.add('dragging');
    });
    li.addEventListener('dragend', () => {
      li.classList.remove('dragging');
      clearDragIndicators();
    });
    li.addEventListener('dragover', (ev) => {
      ev.preventDefault();
      clearDragIndicators();
      const rect = li.getBoundingClientRect();
      const isTop = (ev as DragEvent).clientY - rect.top < rect.height / 2;
      li.classList.add(isTop ? 'dragover-top' : 'dragover-bottom');
    });
    li.addEventListener('drop', (ev) => {
      ev.preventDefault();
      clearDragIndicators();
      const srcId = (ev as DragEvent).dataTransfer!.getData('text/plain');
      const rect = li.getBoundingClientRect();
      const position: 'top' | 'bottom' =
        (ev as DragEvent).clientY - rect.top < rect.height / 2 ? 'top' : 'bottom';
      reorderItem(srcId, item.id, position);
    });

    tabsEl.appendChild(li);
  });
}

function clearDragIndicators() {
  tabsEl.querySelectorAll('.dragover-top,.dragover-bottom').forEach((el) => {
    el.classList.remove('dragover-top', 'dragover-bottom');
  });
}

function reorderItem(srcId: string, destId: string, position: 'top' | 'bottom') {
  if (srcId === destId) return;
  const srcIdx = items.findIndex((i) => i.id === srcId);
  if (srcIdx < 0 || items.findIndex((i) => i.id === destId) < 0) return;
  const next = [...items];
  const [moved] = next.splice(srcIdx, 1);
  let insertIdx = next.findIndex((i) => i.id === destId);
  if (position === 'bottom') insertIdx += 1;
  next.splice(insertIdx, 0, moved);
  items = next;
  setConfigItems(next);
  renderTabs();
}

// ---- 右键菜单（重命名/复制/删除）----
function showItemMenu(item: ConfigItem, anchor: Element) {
  removeExistingMenu();
  const menu = createEl('div', { className: 'xs-dropdown-menu' });
  const rect = anchor.getBoundingClientRect();
  menu.style.top = `${rect.bottom + 2}px`;
  menu.style.left = `${rect.left - 60}px`;

  const renameBtn = createEl('div', { className: 'xs-menu-item' }, 'Rename');
  renameBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    removeExistingMenu();
    startRename(item);
  });

  const copyBtn = createEl('div', { className: 'xs-menu-item' }, 'Copy');
  copyBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    removeExistingMenu();
    await copyRule(item);
  });

  const deleteBtn = createEl('div', { className: 'xs-menu-item xs-menu-danger' }, 'Delete');
  deleteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    removeExistingMenu();
    confirmDelete(item);
  });

  menu.appendChild(renameBtn);
  menu.appendChild(copyBtn);
  menu.appendChild(deleteBtn);
  const pinBtn = createEl('div', { className: 'xs-menu-item' }, item.pinnedAt ? 'Unpin' : 'Pin to top');
  pinBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    removeExistingMenu();
    items = await setConfigItemPinned(item.id, !item.pinnedAt);
    renderTabs();
    tabsEl.scrollTop = 0;
  });
  menu.appendChild(pinBtn);
  document.body.appendChild(menu);

  setTimeout(() => {
    document.addEventListener('click', removeExistingMenu, { once: true });
  }, 0);
}

async function copyRule(item: ConfigItem) {
  const sourceIndex = items.findIndex((i) => i.id === item.id);
  if (sourceIndex < 0) return;
  const config = item.id === editingKey && editor
    ? editor.getValue()
    : await getConfig(item.id);
  const id = createGroupId(items);
  const copySuffix = '[copy]';
  const copied = {
    id,
    name: `${item.name.slice(0, RULE_NAME_MAX_LENGTH - copySuffix.length)}${copySuffix}`,
    active: item.active,
  };
  const next = [...items];
  next.splice(sourceIndex + 1, 0, copied);
  items = next;
  await saveConfig(config, id);
  await setConfigItems(next);
  configErrors = await getConfigErrors();
  renderTabs();
}

function removeExistingMenu() {
  document.querySelectorAll('.xs-dropdown-menu').forEach((el) => el.remove());
}

function startRename(item: ConfigItem) {
  const li = tabsEl.querySelector(`li[id="${item.id}"]`);
  if (!li) return;
  const label = li.querySelector('.label');
  if (!label) return;

  const input = createEl('input', { className: 'rename-input', type: 'text' }) as HTMLInputElement;
  input.value = item.name;
  label.replaceWith(input);
  input.focus();
  input.select();

  const commit = () => {
    const trimmed = input.value.trim();
    if (trimmed && trimmed !== item.name) {
      items = items.map((i) => (i.id === item.id ? { ...i, name: trimmed } : i));
      setConfigItems(items);
    }
    renderTabs();
  };

  input.addEventListener('blur', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') commit();
    if (e.key === 'Escape') renderTabs();
    e.stopPropagation();
  });
  input.addEventListener('click', (e) => e.stopPropagation());
}

function confirmDelete(item: ConfigItem) {
  if (!confirm(`Are you sure to delete "${item.name}"?`)) return;
  const idx = items.findIndex((i) => i.id === item.id);
  if (idx < 0) return;
  items = items.filter((i) => i.id !== item.id);
  setConfigItems(items);
  removeUnusedItems();
  if (!items.length) {
    editingKey = '';
    setEditingConfigKey('');
    if (editor) editor.setValue('');
    renderTabs();
  } else if (item.id === editingKey) {
    switchTab(items[Math.min(idx, items.length - 1)].id);
  } else {
    renderTabs();
  }
}

// ---- 切换规则组 ----
async function switchTab(id: string) {
  editingKey = id;
  setEditingConfigKey(id);
  const config = await getConfig(id);
  if (editor) {
    editor.setValue((config as string) || DEFAULT_DUP_DATA);
  }
  renderTabs();
}

// ---- 添加规则组 ----
async function addRule() {
  const name = newInput.value.trim();
  if (!name) return;
  const id = String(Date.now());
  items = [...items, { id, name, active: true }];
  setConfigItems(items);
  newInput.value = '';
  editingKey = id;
  setEditingConfigKey(id);
  const config = await getConfig(id);
  if (editor) {
    editor.setValue((config as string) || DEFAULT_DUP_DATA);
  }
  renderTabs();
  // 滚动到底部
  tabsEl.scrollTop = tabsEl.scrollHeight;
}

// ---- 工具栏 ----
function renderToolbar(container: HTMLElement) {
  const toolbar = createEl('div', { className: 'toolbar-area' });

  // 开关
  toggleEl = createEl('button', {
    className: `xs-switch${checked ? ' xs-switch-checked' : ''}`,
    role: 'switch',
    'aria-checked': String(checked),
    title: checked ? 'Disable proxy' : 'Enable proxy',
  });
  const knob = createEl('span', { className: 'xs-switch-knob' });
  toggleEl.appendChild(knob);
  toggleEl.addEventListener('click', () => {
    checked = !checked;
    setCheckedStorage(checked);
    toggleEl.classList.toggle('xs-switch-checked', checked);
    toggleEl.setAttribute('aria-checked', String(checked));
    toggleEl.title = checked ? 'Disable proxy' : 'Enable proxy';
  });
  toolbar.appendChild(toggleEl);

  // 新窗口打开
  const newTabButton = createEl('button', {
    className: 'toolbar-action toolbar-newtab',
    title: 'Open in new tab',
    type: 'button',
  }, 'New tab');
  newTabButton.addEventListener('click', () => {
    openLink(POPUP_HTML_PATH, true);
  });
  toolbar.appendChild(newTabButton);

  // 帮助文档入口
  const docsButton = createEl('button', {
    className: 'toolbar-action toolbar-docs',
    title: '帮助文档与规则示例',
    type: 'button',
  }, 'Docs');
  docsButton.addEventListener('click', () => {
    openLink(HELP_DOC_PATH, true);
  });
  toolbar.appendChild(docsButton);

  // GitHub 项目主页入口
  const githubButton = createEl('button', {
    className: 'toolbar-action toolbar-github',
    title: 'GitHub 项目主页',
    type: 'button',
  }, 'GitHub');
  githubButton.addEventListener('click', () => {
    // HELP_URL 是完整外链，不能走 isInner（会被 chrome.runtime.getURL 拼成扩展内部地址）
    openLink(HELP_URL);
  });
  toolbar.appendChild(githubButton);

  // 更多菜单
  const moreButton = createEl('button', {
    className: 'toolbar-action toolbar-more',
    title: 'More actions',
    type: 'button',
    'aria-haspopup': 'menu',
  }, 'More');
  moreButton.addEventListener('click', (e) => {
    e.stopPropagation();
    showMoreMenu(moreButton);
  });
  toolbar.appendChild(moreButton);

  // 隐藏的文件输入
  const fileInput = createEl('input', {
    type: 'file',
    accept: 'application/json,.json',
    className: 'import-file-input',
  }) as HTMLInputElement;
  fileInput.style.display = 'none';
  fileInput.addEventListener('change', handleImportFile);
  toolbar.appendChild(fileInput);

  container.appendChild(toolbar);
}

function showMoreMenu(anchor: Element) {
  removeExistingMenu();
  const menu = createEl('div', { className: 'xs-dropdown-menu xs-dropdown-right' });
  const rect = anchor.getBoundingClientRect();
  menu.style.top = `${rect.bottom + 4}px`;
  menu.style.right = `${window.innerWidth - rect.right}px`;

  const menuItems: Array<{ label: string; checked?: boolean; danger?: boolean; onClick: () => void }> = [
    {
      label: 'Enable Clear Cache',
      checked: clearCacheEnabled,
      onClick: () => {
        clearCacheEnabled = !clearCacheEnabled;
        setOptions({ clearCacheEnabled, corsEnabled });
        removeExistingMenu();
      },
    },
    {
      label: 'Enable CORS',
      checked: corsEnabled,
      onClick: () => {
        corsEnabled = !corsEnabled;
        setOptions({ clearCacheEnabled, corsEnabled });
        removeExistingMenu();
      },
    },
    { label: '---', onClick: () => {} },
    { label: 'Export config', onClick: () => { removeExistingMenu(); handleExport(); } },
    {
      label: 'Import config',
      onClick: () => {
        removeExistingMenu();
        (document.querySelector('.import-file-input') as HTMLInputElement)?.click();
      },
    },
  ];

  menuItems.forEach(({ label, checked: isChecked, danger, onClick }) => {
    if (label === '---') {
      menu.appendChild(createEl('div', { className: 'xs-menu-divider' }));
      return;
    }
    const item = createEl('div', { className: `xs-menu-item${danger ? ' xs-menu-danger' : ''}` });
    if (isChecked !== undefined) {
      item.textContent = `${isChecked ? '✓ ' : '\u00a0\u00a0'}${label}`;
    } else {
      item.textContent = label;
    }
    item.addEventListener('click', onClick);
    menu.appendChild(item);
  });

  document.body.appendChild(menu);
  setTimeout(() => {
    document.addEventListener('click', removeExistingMenu, { once: true });
  }, 0);
}

// ---- 导出/导入 ----
async function handleExport() {
  try {
    const data = await exportAllConfigs();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = createEl('a') as HTMLAnchorElement;
    const ts = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '');
    a.href = url;
    a.download = `xswitch-config-${ts}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Exported ${data.items.length} rule(s).`);
  } catch (e: any) {
    showToast(`Export failed: ${e?.message || e}`, true);
  }
}

async function handleImportFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text) as ExportConfigData;
    if (!data || !Array.isArray(data.items)) {
      showToast('Invalid config file format.', true);
      return;
    }
    const conflicts = await detectImportConflicts(data);
    if (conflicts.length === 0) {
      await performImport(data, 'overwrite');
    } else {
      showConflictModal(data, conflicts);
    }
  } catch (err: any) {
    showToast(`Import failed: ${err?.message || err}`, true);
  }
}

async function performImport(data: ExportConfigData, mode: 'overwrite' | 'rename') {
  try {
    const { items: nextItems, updated, added, renamed } = await importConfigs(data, mode);
    items = Array.from(nextItems as ConfigItem[]);
    configErrors = await getConfigErrors();
    const config = await getConfig(editingKey);
    if (editor) editor.setValue((config as string) || DEFAULT_DUP_DATA);
    renderTabs();
    const parts: string[] = [];
    if (added) parts.push(`${added} added`);
    if (updated) parts.push(`${updated} overwritten`);
    if (renamed) parts.push(`${renamed} renamed`);
    showToast(`Imported: ${parts.join(', ') || 'no change'}.`);
  } catch (err: any) {
    showToast(`Import failed: ${err?.message || err}`, true);
  }
}

function showConflictModal(data: ExportConfigData, conflicts: string[]) {
  const overlay = createEl('div', { className: 'xs-modal-overlay' });
  const modal = createEl('div', { className: 'xs-modal' });
  modal.innerHTML = `
    <h3>Duplicate names detected</h3>
    <p>The following ${conflicts.length} name(s) already exist:</p>
    <ul class="xs-conflict-list">${conflicts.map((n) => `<li>${n}</li>`).join('')}</ul>
    <p><strong>Overwrite</strong>: replace existing rules. <strong>Rename &amp; Import</strong>: append timestamp suffix.</p>
    <div class="xs-modal-actions">
      <button class="xs-btn" data-action="cancel">Cancel</button>
      <button class="xs-btn" data-action="rename">Rename &amp; Import</button>
      <button class="xs-btn xs-btn-danger" data-action="overwrite">Overwrite</button>
    </div>
  `;
  overlay.appendChild(modal);
  document.body.appendChild(overlay);

  modal.addEventListener('click', async (e) => {
    const action = (e.target as HTMLElement).dataset.action;
    if (!action) return;
    overlay.remove();
    if (action === 'cancel') return;
    await performImport(data, action as 'overwrite' | 'rename');
  });
}

// ---- Toast 提示 ----
function showToast(msg: string, isError = false) {
  const toast = createEl('div', { className: `xs-toast${isError ? ' xs-toast-error' : ''}` }, msg);
  document.body.appendChild(toast);
  setTimeout(() => toast.classList.add('xs-toast-visible'), 10);
  setTimeout(() => {
    toast.classList.remove('xs-toast-visible');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// ---- Monaco Editor 延迟加载 ----
// 注意：MV3 的 CSP 禁止 eval()，Monaco AMD loader (require/define) 内部依赖 eval，
// 因此不能使用 loader.js + require() 方式加载。
// 改用动态 <script> 标签直接加载（浏览器正常执行脚本，不受 CSP 限制）。
function loadMonacoEditor(config: string) {
  const vsPath = MONACO_VS_PATH;

  // 动态注入 Monaco CSS（不阻塞首屏）
  const cssLink = document.createElement('link');
  cssLink.rel = 'stylesheet';
  cssLink.href = `${vsPath}/editor/editor.main.css`;
  document.head.appendChild(cssLink);

  // 辅助函数：动态加载脚本（返回 Promise）
  function loadScript(src: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`Failed to load: ${src}`));
      document.head.appendChild(script);
    });
  }

  // 顺序加载：loader.js(提供 define/require) → 配置路径 → nls → editor.main → json contribution → 初始化
  // 注意：所有脚本通过 <script> 标签加载（浏览器直接执行，CSP 合规），
  // 不使用 require() 动态加载 JS 模块（其内部 eval 被 CSP 拦截）。
  // 但 AMD 的 CSS 插件通过 <link> 标签加载样式，不涉及 eval，CSP 合规。
  loadScript(`${vsPath}/loader.js`)
    .then(() => {
      // 配置 AMD 路径映射，让 CSS 插件能找到样式文件
      (window as any).require.config({ paths: { vs: vsPath } });
      return loadScript(`${vsPath}/editor/editor.main.nls.js`);
    })
    .then(() => loadScript(`${vsPath}/editor/editor.main.js`))
    .then(() => loadScript(`${vsPath}/language/json/monaco.contribution.js`))
    .then(() => initEditor(config))
    .catch((err) => {
      console.error('[XSwitch] Monaco Editor load failed:', err);
      editorContainer.innerHTML = '<div class="editor-loading" style="color:red">Editor load failed. Check console.</div>';
    });
}

function initEditor(config: string) {
  const monaco = (window as any).monaco;
  // 清除 "Loading editor..." 占位符，否则 Monaco 编辑器会被挤到可视区域外
  editorContainer.innerHTML = '';
  editor = monaco.editor.create(editorContainer, getEditorConfig(config));

  // 输入 rule 选择模板：完整示例 / proxy / cors / headers
  monaco.languages.registerCompletionItemProvider(LANGUAGE_JSON, {
    provideCompletionItems: () => RULE_COMPLETIONS.map((item, index) => ({
      label: item.label,
      kind: monaco.languages.CompletionItemKind.Snippet,
      insertText: item.insertText,
      documentation: item.documentation,
      sortText: `0${index}`,
    })),
  });

  // 内容变化 → 防抖保存
  editor.onDidChangeModelContent(() => {
    debouncedSave();
  });

  // 首次滚动时格式化
  let formatted = false;
  editor.onDidScrollChange(() => {
    if (!formatted) {
      editor.trigger(ANYTHING, FORMAT_DOCUMENT_CMD);
      formatted = true;
    }
  });
}

// ---- 初始化 ----
async function init() {
  // 构建 DOM 骨架
  const root = document.getElementById('root')!;
  const header = createEl('header', { className: 'xswitch-header' });
  const title = createEl('div', { className: 'xswitch-title' }, 'XSwitch-v3');
  title.appendChild(createEl('span', { className: 'xswitch-version' }, `v${__XS_VERSION__}`));
  header.appendChild(title);
  root.appendChild(header);

  const wrapper = createEl('div', { className: 'xswitch-wrapper' });
  const leftArea = createEl('div', { className: 'xswitch-left-area' });
  tabsEl = createEl('ul', { className: 'xswitch-tabs' }) as HTMLUListElement;
  const newItemContainer = createEl('div', { className: 'xswitch-new-item-container' });
  newInput = createEl('input', {
    className: 'new-item',
    placeholder: 'Search or add',
    type: 'text',
    autocomplete: 'off',
  }) as HTMLInputElement;
  newInput.addEventListener('input', () => {
    renderTabs();
    tabsEl.scrollTop = 0;
  });
  newInput.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter') addRule();
    if (e.key === 'Escape') {
      newInput.value = '';
      renderTabs();
    }
  });
  const addBtn = createEl('button', { className: 'confirm-button', title: 'Add rule' }, '✎');
  addBtn.addEventListener('click', addRule);
  newItemContainer.appendChild(newInput);
  newItemContainer.appendChild(addBtn);
  leftArea.appendChild(tabsEl);
  leftArea.appendChild(newItemContainer);

  editorContainer = createEl('div', { className: 'xswitch-container' }) as HTMLDivElement;
  // 编辑器加载占位
  editorContainer.innerHTML = '<div class="editor-loading">Loading editor...</div>';

  wrapper.appendChild(leftArea);
  wrapper.appendChild(editorContainer);
  root.appendChild(wrapper);

  renderToolbar(header);

  // 暴露 window.xswitch，方便控制台或自动化脚本读写配置
  installXSwitchApi({
    onConfigChange: async (id) => {
      configErrors = await getConfigErrors();
      if (id === editingKey) {
        const next = await getConfig(editingKey);
        if (editor && typeof next === 'string' && next !== editor.getValue()) {
          editor.setValue(next);
        }
      }
      renderTabs();
    },
    onGroupsChange: async (removedId) => {
      const previousIndex = removedId
        ? items.findIndex((item) => item.id === removedId)
        : -1;
      items = Array.from(await getConfigItems()) as ConfigItem[];
      if (removedId && removedId === editingKey) {
        if (items.length) {
          const nextIndex = Math.min(Math.max(previousIndex, 0), items.length - 1);
          await switchTab(items[nextIndex].id);
        } else {
          editingKey = '';
          setEditingConfigKey('');
          if (editor) editor.setValue('');
          renderTabs();
        }
        return;
      }
      renderTabs();
    },
    onStateChange: (state) => {
      checked = state.enabled;
      clearCacheEnabled = state.clearCacheEnabled;
      corsEnabled = state.corsEnabled;
      toggleEl.classList.toggle('xs-switch-checked', checked);
      toggleEl.setAttribute('aria-checked', String(checked));
      toggleEl.title = checked ? 'Disable proxy' : 'Enable proxy';
    },
  });

  const snapshot = await getPopupSnapshot();
  editingKey = snapshot.editingConfigKey;
  items = Array.from(snapshot.configItems as ConfigItem[]);
  checked = snapshot.enabledState !== Enabled.NO;
  clearCacheEnabled = snapshot.options.clearCacheEnabled !== Enabled.NO;
  corsEnabled = snapshot.options.corsEnabled !== Enabled.NO;

  // 更新开关状态
  toggleEl.classList.toggle('xs-switch-checked', checked);
  toggleEl.setAttribute('aria-checked', String(checked));

  renderTabs();

  // 首帧后再执行重任务；隐藏弹窗不触发 rAF 时用定时器兜底
  let deferredStarted = false;
  const startDeferredWork = () => {
    if (deferredStarted) return;
    deferredStarted = true;
    const currentConfig = (snapshot.currentConfig as string) || DEFAULT_DATA;
    loadMonacoEditor(currentConfig);
    if (editingKey && !Object.prototype.hasOwnProperty.call(snapshot.configs, editingKey)) {
      saveConfig(currentConfig, editingKey).then(refreshConfigErrors);
    } else {
      getConfigErrors(snapshot.configs).then((errors) => {
        configErrors = errors;
        if (!tabsEl.querySelector('.rename-input')) renderTabs();
      });
    }
  };
  requestAnimationFrame(() => setTimeout(startDeferredWork, 0));
  setTimeout(startDeferredWork, 100);

  // 阻止 Ctrl/Cmd+S
  document.addEventListener('keydown', (e) => {
    const controlKeyDown = navigator.platform.match(PLATFORM_MAC) ? e.metaKey : e.ctrlKey;
    if (e.keyCode === KEY_CODE_S && controlKeyDown) {
      e.preventDefault();
    }
  });
}

// 启动
init();
