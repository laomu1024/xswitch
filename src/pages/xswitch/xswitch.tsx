import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Switch, Checkbox, Input, Dropdown, Modal, Button, message } from 'antd';
import type { InputRef } from 'antd';
import type { MenuProps } from 'antd';
import {
  EditTwoTone,
  PushpinFilled,
  QuestionCircleOutlined,
  CodeTwoTone,
  MoreOutlined,
  ExportOutlined,
  ImportOutlined,
  EllipsisOutlined,
  CheckOutlined,
} from '@ant-design/icons';
import type { CheckboxChangeEvent } from 'antd/es/checkbox';

import './xswitch.less';

import {
  ANYTHING,
  FORMAT_DOCUMENT_CMD,
  KEY_CODE_S,
  KEY_DOWN,
  LANGUAGE_JSON,
  MONACO_CONTRIBUTION_PATH,
  MONACO_VS_PATH,
  PLATFORM_MAC,
  RULE,
  RULE_COMPLETION,
  POPUP_HTML_PATH,
  HELP_URL,
  DEFAULT_DUP_DATA,
  RULE_NAME_MAX_LENGTH,
} from '../../constants';
import { Enabled } from '../../enums';
import {
  getConfig,
  saveConfig,
  setChecked as setCheckedStorage,
  getChecked,
  openLink,
  getEditingConfigKey,
  setEditingConfigKey,
  setConfigItems,
  setConfigItemPinned,
  getConfigItems,
  getConfigErrors,
  removeUnusedItems,
  exportAllConfigs,
  importConfigs,
  detectImportConflicts,
  getOptions,
  setOptions,
} from '../../chrome-storage';
import type { ExportConfigData } from '../../chrome-storage';
import { getEditorConfig } from '../../editor-config';
import { getDisplayItems } from '../../config-display';
import { createGroupId } from '../../xswitch-api';

interface ConfigItem {
  id: string;
  name: string;
  active: boolean;
  pinnedAt?: number;
}

let editor: any;

export default function XSwitch() {
  const [checked, setChecked] = useState(true);
  const [clearCacheEnabled, setClearCacheEnabled] = useState(true);
  const [corsEnabled, setCorsEnabled] = useState(true);
  const [editingKey, setEditingKey] = useState('0');
  const [draggingKey, setDraggingKey] = useState('');
  const [dragoverKey, setDragoverKey] = useState('');
  const [dragoverPosition, setDragoverPosition] = useState<'top' | 'bottom'>(
    'bottom'
  );
  const [newItem, setNewItem] = useState('');
  const [items, setItems] = useState<ConfigItem[]>([]);
  const [configErrors, setConfigErrors] = useState<Record<string, string>>({});
  const [renamingKey, setRenamingKey] = useState('');
  const [renameValue, setRenameValue] = useState('');
  const renameInputRef = useRef<InputRef>(null);

  const tabsRef = useRef<HTMLUListElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [importPending, setImportPending] = useState<{
    data: ExportConfigData;
    conflicts: string[];
  } | null>(null);
  const editingKeyRef = useRef(editingKey);
  editingKeyRef.current = editingKey;

  const setEditorValue = useCallback((value: string) => {
    editor?.setValue(value);
  }, []);

  const configErrorTimerRef = useRef<number | undefined>(undefined);
  const refreshConfigErrors = useCallback((delay = 0) => {
    clearTimeout(configErrorTimerRef.current);
    configErrorTimerRef.current = window.setTimeout(async () => {
      setConfigErrors(await getConfigErrors());
    }, delay);
  }, []);

  const setEditingKeyHandler = useCallback(
    async (id: string) => {
      setEditingKey(id);
      const config = await getConfig(id);
      setEditorValue((config as string) || DEFAULT_DUP_DATA);
      setEditingConfigKey(id);
    },
    [setEditorValue]
  );

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const enabled = (await getChecked()) !== Enabled.NO;
      const opts = await getOptions();
      if (!cancelled) {
        setChecked(enabled);
        setClearCacheEnabled(opts.clearCacheEnabled !== Enabled.NO);
        setCorsEnabled(opts.corsEnabled !== Enabled.NO);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const toggleClearCache = () => {
    const next = !clearCacheEnabled;
    setClearCacheEnabled(next);
    setOptions({ clearCacheEnabled: next, corsEnabled });
  };

  const toggleCors = () => {
    const next = !corsEnabled;
    setCorsEnabled(next);
    setOptions({ clearCacheEnabled, corsEnabled: next });
  };

  useEffect(() => {
    let cancelled = false;
    let monacoReady = true;

    (async () => {
      const editingConfigKey = await getEditingConfigKey();
      const config = await getConfig(editingConfigKey);
      const [configItems, errors] = await Promise.all([
        getConfigItems(),
        getConfigErrors(),
      ]);
      await removeUnusedItems();

      if (cancelled) {
        return;
      }

      setEditingKey(editingConfigKey);
      setItems(Array.from(configItems as ConfigItem[]));
      setConfigErrors(errors);

      window.require.config({ paths: { vs: MONACO_VS_PATH } });
      window.require([MONACO_CONTRIBUTION_PATH], () => {
        if (cancelled || !shellRef.current) {
          return;
        }

        editor = window.monaco.editor.create(
          shellRef.current,
          getEditorConfig(config as string)
        );

        if (editingConfigKey) {
          saveConfig(editor.getValue(), editingConfigKey).then(() =>
            refreshConfigErrors()
          );
        }

        window.monaco.languages.registerCompletionItemProvider(LANGUAGE_JSON, {
          provideCompletionItems: () => {
            const textArr: { label: string; kind: number }[] = [];
            chrome.extension
              .getBackgroundPage()
              ?._forward.urls.forEach((item: string) => {
                if (item) {
                  textArr.push({
                    label: item,
                    kind: window.monaco.languages.CompletionItemKind.Text,
                  });
                }
              });

            const extraItems = [
              {
                label: RULE,
                kind: window.monaco.languages.CompletionItemKind.Method,
                insertText: {
                  value: RULE_COMPLETION,
                },
              },
            ];
            return [...textArr, ...extraItems];
          },
        });

        editor.onDidChangeModelContent(() => {
          if (editingKeyRef.current) {
            saveConfig(editor!.getValue(), editingKeyRef.current);
            refreshConfigErrors(300);
          }
        });

        editor.onDidScrollChange(() => {
          if (monacoReady) {
            editor!.trigger(ANYTHING, FORMAT_DOCUMENT_CMD);
            monacoReady = false;
          }
        });
      });
    })();

    const preventSave = (e: KeyboardEvent) => {
      const controlKeyDown = navigator.platform.match(PLATFORM_MAC)
        ? e.metaKey
        : e.ctrlKey;
      if (e.keyCode === KEY_CODE_S && controlKeyDown) {
        e.preventDefault();
      }
    };

    document.addEventListener(KEY_DOWN, preventSave, false);

    return () => {
      cancelled = true;
      clearTimeout(configErrorTimerRef.current);
      document.removeEventListener(KEY_DOWN, preventSave, false);
      editor?.dispose();
      editor = undefined;
    };
  }, [setEditorValue, refreshConfigErrors]);

  const toggleButton = (value: boolean) => {
    setChecked(value);
    setCheckedStorage(value);
  };

  const openNewTab = () => {
    openLink(POPUP_HTML_PATH, true);
  };

  const openReadme = () => {
    openLink(HELP_URL);
  };

  const handleExport = async () => {
    try {
      const data = await exportAllConfigs();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const ts = new Date()
        .toISOString()
        .replace(/[:.]/g, '-')
        .replace('T', '_')
        .replace('Z', '');
      a.href = url;
      a.download = `xswitch-config-${ts}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      message.success(`Exported ${data.items.length} rule(s).`);
    } catch (e: any) {
      message.error(`Export failed: ${e?.message || e}`);
    }
  };

  const triggerImport = () => {
    importInputRef.current?.click();
  };

  const performImport = async (
    data: ExportConfigData,
    mode: 'overwrite' | 'rename'
  ) => {
    try {
      const { items: nextItems, updated, added, renamed } = await importConfigs(
        data,
        mode
      );
      setItems(Array.from(nextItems as ConfigItem[]));
      setConfigErrors(await getConfigErrors());
      // 刷新当前编辑项内容
      const currentKey = editingKeyRef.current;
      const config = await getConfig(currentKey);
      setEditorValue((config as string) || DEFAULT_DUP_DATA);
      const parts: string[] = [];
      if (added) parts.push(`${added} added`);
      if (updated) parts.push(`${updated} overwritten`);
      if (renamed) parts.push(`${renamed} renamed`);
      message.success(`Imported: ${parts.join(', ') || 'no change'}.`);
    } catch (err: any) {
      message.error(`Import failed: ${err?.message || err}`);
    }
  };

  const handleImportFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    // 重置 value，以便同名文件可重复选择
    e.target.value = '';
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      const data = JSON.parse(text) as ExportConfigData;
      if (!data || !Array.isArray(data.items)) {
        message.error('Invalid config file format.');
        return;
      }
      const conflicts = await detectImportConflicts(data);
      if (conflicts.length === 0) {
        await performImport(data, 'overwrite');
      } else {
        // 弹窗让用户决定如何处理重名
        setImportPending({ data, conflicts });
      }
    } catch (err: any) {
      message.error(`Import failed: ${err?.message || err}`);
    }
  };

  const handleConflictChoice = async (mode: 'overwrite' | 'rename') => {
    if (!importPending) return;
    const { data } = importPending;
    setImportPending(null);
    await performImport(data, mode);
  };

  const dragStart = (ev: React.DragEvent<HTMLLIElement>) => {
    ev.dataTransfer.setData('application/my-app', ev.currentTarget.id);
    ev.dataTransfer.effectAllowed = 'move';
    setDraggingKey(ev.currentTarget.id);
  };

  const dragOver = (ev: React.DragEvent<HTMLLIElement>) => {
    ev.preventDefault();
    const li = (ev.target as HTMLElement).closest('li');
    if (li?.id) {
      const rect = li.getBoundingClientRect();
      const isTop = ev.clientY - rect.top < rect.height / 2;
      setDragoverKey(li.id);
      setDragoverPosition(isTop ? 'top' : 'bottom');
    }
    ev.dataTransfer.dropEffect = 'move';
  };

  const dragEnd = () => {
    setDraggingKey('');
    setDragoverKey('');
  };

  const drop = (ev: React.DragEvent<HTMLLIElement>) => {
    ev.preventDefault();
    const srcId = ev.dataTransfer.getData('application/my-app');
    const targetLi = (ev.target as HTMLElement).closest('li');
    const targetId = targetLi?.id;
    let position: 'top' | 'bottom' = dragoverPosition;
    if (targetLi) {
      const rect = targetLi.getBoundingClientRect();
      position = ev.clientY - rect.top < rect.height / 2 ? 'top' : 'bottom';
    }
    setDraggingKey('');
    setDragoverKey('');
    if (srcId && targetId) {
      reorderItem(srcId, targetId, position);
    }
  };

  const reorderItem = (
    srcItemId: string,
    destItemId: string,
    position: 'top' | 'bottom'
  ) => {
    if (srcItemId === destItemId) {
      return;
    }
    const srcIdx = items.findIndex((i) => i.id === srcItemId);
    if (srcIdx < 0 || items.findIndex((i) => i.id === destItemId) < 0) {
      return;
    }
    const next = [...items];
    const [moved] = next.splice(srcIdx, 1);
    let insertIdx = next.findIndex((i) => i.id === destItemId);
    if (insertIdx < 0) {
      return;
    }
    if (position === 'bottom') {
      insertIdx += 1;
    }
    next.splice(insertIdx, 0, moved);
    setItems(next);
    setConfigItems(next);
  };

  const onTabClick = async (item: ConfigItem) => {
    await setEditingKeyHandler(item.id);
  };

  const setActive = (item: ConfigItem, e: CheckboxChangeEvent) => {
    const next = items.map((i) =>
      i.id === item.id ? { ...i, active: e.target.checked } : i
    );
    setItems(next);
    setConfigItems(next);
  };

  const add = async () => {
    if (newItem.trim() === '') {
      message.error('Rule name should not be an empty string!');
      return;
    }
    const id = String(Date.now());
    const next = [
      ...items,
      {
        id,
        name: newItem,
        active: true,
      },
    ];
    setItems(next);
    setConfigItems(next);
    setEditingKey(id);
    setEditingConfigKey(id);
    await setEditingKeyHandler(id);
    setTimeout(() => {
      if (tabsRef.current) {
        tabsRef.current.scrollTop = tabsRef.current.scrollHeight;
      }
    }, 0);
    setNewItem('');
  };

  const remove = async (item: ConfigItem, ev?: React.MouseEvent) => {
    ev?.stopPropagation();
    const i = items.findIndex((it) => it.id === item.id);
    if (i < 0) {
      return;
    }
    const next = items.filter((it) => it.id !== item.id);
    setItems(next);
    await setConfigItems(next);
    removeUnusedItems();
    if (!next.length) {
      setEditingKey('');
      setEditingConfigKey('');
      setEditorValue('');
    } else if (item.id === editingKey) {
      await setEditingKeyHandler(next[Math.min(i, next.length - 1)].id);
    }
  };

  const startRename = (item: ConfigItem) => {
    setRenamingKey(item.id);
    setRenameValue(item.name);
    setTimeout(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }, 0);
  };

  const cancelRename = () => {
    setRenamingKey('');
    setRenameValue('');
  };

  const commitRename = (item: ConfigItem) => {
    const trimmed = renameValue.trim();
    if (trimmed === '') {
      message.error('Rule name should not be an empty string!');
      return;
    }
    if (trimmed === item.name) {
      cancelRename();
      return;
    }
    const next = items.map((i) =>
      i.id === item.id ? { ...i, name: trimmed } : i
    );
    setItems(next);
    setConfigItems(next);
    cancelRename();
  };

  const copyRule = async (item: ConfigItem) => {
    const sourceIndex = items.findIndex((i) => i.id === item.id);
    if (sourceIndex < 0) return;
    const config = item.id === editingKeyRef.current && editor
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
    setItems(next);
    await saveConfig(config, id);
    await setConfigItems(next);
    setConfigErrors(await getConfigErrors());
  };

  const confirmDelete = (item: ConfigItem) => {
    Modal.confirm({
      title: 'Are you sure to delete?',
      content: item.name,
      okText: 'Delete',
      okButtonProps: { danger: true },
      cancelText: 'Cancel',
      onOk: () => remove(item),
    });
  };

  const getMenuItems = (item: ConfigItem): MenuProps['items'] => [
    {
      key: 'rename',
      label: 'Rename',
      onClick: ({ domEvent }) => {
        domEvent.stopPropagation();
        startRename(item);
      },
    },
    {
      key: 'copy',
      label: 'Copy',
      onClick: async ({ domEvent }) => {
        domEvent.stopPropagation();
        await copyRule(item);
      },
    },
    {
      key: 'delete',
      label: 'Delete',
      danger: true,
      onClick: ({ domEvent }) => {
        domEvent.stopPropagation();
        confirmDelete(item);
      },
    },
    {
      key: 'pin',
      label: item.pinnedAt ? 'Unpin' : 'Pin to top',
      onClick: async ({ domEvent }) => {
        domEvent.stopPropagation();
        setItems(await setConfigItemPinned(item.id, !item.pinnedAt));
        if (tabsRef.current) tabsRef.current.scrollTop = 0;
      },
    },
  ];

  return (
    <>
      <div className="xswitch-wrapper">
        <div className="xswitch-left-area">
          <ul className="xswitch-tabs" ref={tabsRef}>
            {!items.some((item) => item.name.toLocaleLowerCase().includes(newItem.trim().toLocaleLowerCase())) && (
              <li className="search-empty" role="status">No matches. Press Enter to add a rule.</li>
            )}
            {getDisplayItems(items).filter((item) => item.name.toLocaleLowerCase().includes(newItem.trim().toLocaleLowerCase())).map((item) => (
              <li
                key={item.id}
                id={item.id}
                className={[
                  item.id === editingKey ? 'editing' : '',
                  item.id === draggingKey ? 'dragging' : '',
                  item.id === dragoverKey && item.id !== draggingKey
                    ? `dragover-${dragoverPosition}`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                draggable
                onClick={() => onTabClick(item)}
                onDragStart={dragStart}
                onDragOver={dragOver}
                onDragEnd={dragEnd}
                onDrop={drop}
              >
                <Checkbox
                  checked={item.active}
                  onChange={(e) => setActive(item, e)}
                  onClick={(e) => e.stopPropagation()}
                />
                {item.id === renamingKey ? (
                  <Input
                    ref={renameInputRef}
                    size="small"
                    className="rename-input"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onPressEnter={() => commitRename(item)}
                    onBlur={() => commitRename(item)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        cancelRename();
                      }
                    }}
                  />
                ) : (
                  <span className="label">&nbsp;{item.name}</span>
                )}
                {configErrors[item.id] && (
                  <span
                    className="config-error"
                    role="img"
                    aria-label={configErrors[item.id]}
                    title={configErrors[item.id]}
                  >
                    !
                  </span>
                )}
                {!!item.pinnedAt && <PushpinFilled className="pin-icon" title="Pinned" aria-label="Pinned" />}
                {item.id !== renamingKey && (
                  <Dropdown
                    menu={{ items: getMenuItems(item) }}
                    trigger={['click']}
                    placement="bottomRight"
                  >
                    <MoreOutlined
                      className="more-icon"
                      onClick={(e) => e.stopPropagation()}
                    />
                  </Dropdown>
                )}
              </li>
            ))}
          </ul>
          <div className="xswitch-new-item-container">
            <Input
              size="small"
              autoComplete="off"
              placeholder="Search or add"
              className="new-item"
              value={newItem}
              onChange={(e) => {
                setNewItem(e.target.value);
                if (tabsRef.current) tabsRef.current.scrollTop = 0;
              }}
              onPressEnter={(e) => { if (!e.nativeEvent.isComposing) add(); }}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && !e.nativeEvent.isComposing) setNewItem('');
              }}
            />
            <EditTwoTone className="confirm-button" onClick={add} />
          </div>
        </div>
        <div className="xswitch-container" ref={shellRef} />
      </div>
      <div className="toolbar-area">
        <Switch
          checked={checked}
          onChange={toggleButton}
          className="xswitch-toggle"
          title={checked ? 'Disable proxy' : 'Enable proxy'}
        />
        <a
          className="new-tab-control"
          title="Open in new tab"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            openNewTab();
          }}
        >
          <CodeTwoTone style={{ fontSize: 22 }} />
        </a>
        <Dropdown
          menu={{
            items: [
              {
                key: 'clearCache',
                icon: clearCacheEnabled ? (
                  <CheckOutlined />
                ) : (
                  <span style={{ display: 'inline-block', width: 14 }} />
                ),
                label: 'Enable Clear Cache',
                onClick: ({ domEvent }) => {
                  domEvent.preventDefault();
                  toggleClearCache();
                },
              },
              {
                key: 'cors',
                icon: corsEnabled ? (
                  <CheckOutlined />
                ) : (
                  <span style={{ display: 'inline-block', width: 14 }} />
                ),
                label: 'Enable CORS',
                onClick: ({ domEvent }) => {
                  domEvent.preventDefault();
                  toggleCors();
                },
              },
              { type: 'divider' as const },
              {
                key: 'export',
                icon: <ExportOutlined />,
                label: 'Export config',
                onClick: () => handleExport(),
              },
              {
                key: 'import',
                icon: <ImportOutlined />,
                label: 'Import config',
                onClick: () => triggerImport(),
              },
              { type: 'divider' as const },
              {
                key: 'help',
                icon: <QuestionCircleOutlined />,
                label: 'Help / Docs',
                onClick: () => openReadme(),
              },
            ],
          }}
          trigger={['hover', 'click']}
          placement="bottomRight"
        >
          <a
            className="toolbar-action toolbar-more"
            title="More actions"
            href="#"
            onClick={(e) => e.preventDefault()}
          >
            <EllipsisOutlined style={{ fontSize: 22 }} />
          </a>
        </Dropdown>
        <input
          ref={importInputRef}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={handleImportFile}
        />
      </div>
      <Modal
        open={!!importPending}
        title="Duplicate names detected"
        onCancel={() => setImportPending(null)}
        maskClosable={false}
        footer={[
          <Button key="cancel" onClick={() => setImportPending(null)}>
            Cancel
          </Button>,
          <Button
            key="rename"
            onClick={() => handleConflictChoice('rename')}
          >
            Rename & Import
          </Button>,
          <Button
            key="overwrite"
            type="primary"
            danger
            onClick={() => handleConflictChoice('overwrite')}
          >
            Overwrite
          </Button>,
        ]}
      >
        <p>
          The following {importPending?.conflicts.length || 0} name(s) already
          exist:
        </p>
        <ul style={{ maxHeight: 200, overflow: 'auto', paddingLeft: 20 }}>
          {importPending?.conflicts.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
        <p style={{ marginTop: 12 }}>
          <strong>Overwrite</strong>: replace existing rules with imported
          content.
          <br />
          <strong>Rename &amp; Import</strong>: append a timestamp suffix to
          duplicates and add as new rules.
        </p>
      </Modal>
    </>
  );
}
