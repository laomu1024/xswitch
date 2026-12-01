/**
 * Disabled storage key
 */
export const DISABLED = 'disabled';
/**
 * pure JSON storage key
 */
export const JSON_CONFIG = 'config';
/**
 * JSON with comments storage key
 */
export const JSONC_CONFIG = 'config_for_shown';

export const EDITING_CONFIG_KEY = 'config_editing_key';
export const TAB_LIST = 'tab_list';
export const ACTIVE_KEYS = 'active_keys';
export const CLEAR_CACHE_ENABLED = 'clearCacheEnabled';
export const CORS_STORAGE = 'cors';
export const CORS_ENABLED_STORAGE_KEY = 'corsEnabled';
export const PROXY_STORAGE_KEY = 'proxy';
export const HEADER_STORAGE_KEY = 'headers';
export const MILLISECONDS_PER_WEEK = 1000 * 60 * 60 * 24 * 7;
export const RULE_NAME_MAX_LENGTH = 50;
export const LANGUAGE_JSON = 'json';
export const POPUP_HTML_PATH = 'XSwitch.html';
export const MONACO_VS_PATH = process.env.NODE_ENV === 'production'
  ? './lib/monaco-editor/min/vs'
  : '/lib/monaco-editor/min/vs';
export const HELP_URL = 'https://github.com/laomu1024/xswitch';
export const HELP_DOC_PATH = 'docs/help.html';
export const DEFAULT_FONT_FAMILY = 'Menlo, Monaco, "Courier New", monospace';
export const PLATFORM_MAC = 'Mac';
export const EMPTY_STRING = '';
export const ANYTHING = 'anyString';
export const FORMAT_DOCUMENT_CMD = 'editor.action.formatDocument';
export const KEY_CODE_S = 83;
export const SHOW_FOLDING_CONTROLS = 'always';
export const RULE_COMPLETIONS = [
  {
    label: 'rule: 完整示例',
    insertText: `{
  // 转发规则：命中一个 URL 并改写为另一个
  "proxy": [
    ["(.*)/daily-test/(.*).js", "http://127.0.0.1:3000/daily-test/$2.js"],
  ],
  // 需要开启 CORS 的链接
  "cors": ["cors.example.com"],
  // 只注入请求头，不改变请求地址
  "headers": [
    ["https://api.example.com(/.*)?", { "X-Env": "local" }],
  ]
}`,
    documentation: '完整 JSONC 配置示例：proxy / cors / headers',
  },
  {
    label: 'rule: proxy 转发',
    insertText: `["(.*)/daily-test/(.*).js", "http://127.0.0.1:3000/daily-test/$2.js"],`,
    documentation: 'proxy：用 $1 / $2 引用捕获组，把请求改写到本地',
  },
  {
    label: 'rule: cors 跨域',
    insertText: `"cors": ["cors.example.com"],`,
    documentation: 'cors：为匹配的 URL 注入 CORS 响应头',
  },
  {
    label: 'rule: headers 请求头',
    insertText: `"headers": [["https://api.example.com(/.*)?", { "X-Env": "local" }]],`,
    documentation: 'headers：只注入请求头，不改变请求地址',
  },
];

export const DEFAULT_DATA = `{
  // Use IntelliSense to learn about possible links.
  // Type \`rule\` to insert templates.
  // 输入 rule 选择配置模板
  "proxy": [
    [
      "https://unpkg.com/react@16.4.1/umd/react.production.min.js",
      "https://unpkg.com/react@16.4.1/umd/react.development.js"
    ],
    // \`Command/Ctrl + click\` to visit:
    // https://unpkg.com/react@16.4.1/umd/react.production.min.js
    // [
      // "(.*)/path1/path2/(.*)", // https://www.sample.com/path1/path2/index.js
      // "http://127.0.0.1:3000/$2", // http://127.0.0.1:3000/index.js
    // ],
  ],
  // urls that want CORS
  // "cors": [
    // "mocks.a.com",
    // "mocks.b.com"
  // ],
  // add request headers without changing the url
  // "headers": [
    // [
      // "https://api.example.com(/.*)?",
      // { "X-Debug": "1", "X-Env": "local" }
    // ]
  // ]
}
`;

export const DEFAULT_DUP_DATA = `{
  "proxy": [
    [
      "(.*)/path1/path2/(.*)", // https://www.sample.com/path1/path2/index.js
      "http://127.0.0.1:3000/$2", // http://127.0.0.1:3000/index.js
    ],
  ],
}
`;

// false: 使用chrome.storage.sync.get/set
// true:  使用chrome.storage.local.get/set
export const USE_CHROME_STORAGE_SYNC_FN = false;

/**
 * check if old config rules saving by chrome.storage.sync.set function have been migarated
 */
export const SYNC_STORAGE_DATA_HAS_BEEN_MIGARATED_TO_LOCAL = 'sync_storage_data_has_been_migarated_to_local';

export const BLUE_ICON_PATH = 'images/blue_128.png';
export const GREY_ICON_PATH = 'images/grey_128.png';
