const { contextBridge, ipcRenderer } = require('electron');

const invoke = (ch) => (...args) => ipcRenderer.invoke(ch, ...args);
const on = (ch) => (cb) => {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(ch, fn);
  return () => ipcRenderer.removeListener(ch, fn);
};

contextBridge.exposeInMainWorld('kstrl', {
  info: invoke('app:info'),
  settings: { get: invoke('settings:get'), update: invoke('settings:update'), onChanged: on('settings:changed') },
  workspace: { pick: invoke('workspace:pick'), open: invoke('workspace:open'), current: invoke('workspace:current'), close: invoke('workspace:close'), onChanged: on('workspace:changed') },
  windows: { openIde: invoke('window:openIde'), idePending: invoke('window:idePending'), focusHome: invoke('window:focusHome') },
  git: {
    clone: invoke('git:clone'), status: invoke('git:status'), diff: invoke('git:diff'), stage: invoke('git:stage'), unstage: invoke('git:unstage'),
    discard: invoke('git:discard'), commit: invoke('git:commit'), push: invoke('git:push'), pull: invoke('git:pull'), init: invoke('git:init'), message: invoke('git:message'),
  },
  auth: { signup: invoke('auth:signup'), signin: invoke('auth:signin'), setUsername: invoke('auth:setUsername'), testAccount: invoke('auth:testAccount'), findLaunch: invoke('auth:findLaunch'), login: invoke('auth:login'), logout: invoke('auth:logout'), refresh: invoke('auth:refresh') },
  log: { error: invoke('log:error'), openFolder: invoke('log:openFolder') },
  skills: { list: invoke('skills:list') },
  chats: { load: invoke('chats:load'), save: invoke('chats:save') },
  fs: {
    readDir: invoke('fs:readDir'), readFile: invoke('fs:readFile'), writeFile: invoke('fs:writeFile'),
    create: invoke('fs:create'), delete: invoke('fs:delete'), rename: invoke('fs:rename'),
    walk: invoke('fs:walk'), search: invoke('fs:search'),
    onChanged: on('fs:changed'), onTree: on('fs:tree'),
  },
  shell: { reveal: invoke('shell:reveal'), openExternal: invoke('shell:openExternal') },
  kapi: { get: invoke('kapi:get'), create: invoke('kapi:create'), remove: invoke('kapi:delete'), checkout: invoke('kapi:checkout') },
  cli: { status: invoke('cli:status'), install: invoke('cli:install'), onStep: on('cli:step') },
  projects: { forget: invoke('projects:forget'), reveal: invoke('projects:reveal'), trash: invoke('projects:trash') },
  agent: {
    run: invoke('agent:run'), stop: invoke('agent:stop'), reset: invoke('agent:reset'),
    approve: invoke('agent:approve'), compact: invoke('agent:compact'), title: invoke('agent:title'), revert: invoke('agent:revert'), inlineEdit: invoke('agent:inlineEdit'),
    complete: invoke('agent:complete'), cancelComplete: invoke('agent:cancelComplete'),
    onEvent: on('agent:event'),
  },
  server: { test: invoke('server:test') },
  mcp: {
    catalog: invoke('mcp:catalog'), status: invoke('mcp:status'), add: invoke('mcp:add'), update: invoke('mcp:update'), remove: invoke('mcp:remove'),
    connect: invoke('mcp:connect'), signIn: invoke('mcp:signIn'), signOut: invoke('mcp:signOut'), gmailSetup: invoke('mcp:gmailSetup'), onChanged: on('mcp:changed'),
  },
  models: { refresh: invoke('models:refresh') },
  onCommand: on('app:command'),
  win: { minimize: invoke('win:minimize'), toggleMax: invoke('win:toggleMax'), close: invoke('win:close'), isMax: invoke('win:isMax'), onMaximized: on('win:maximized') },
  isFocused: () => document.hasFocus(),
  platform: process.platform,
  update: { state: invoke('update:state'), check: invoke('update:check'), install: invoke('update:install'), download: invoke('update:download'), onStatus: on('update:status') },
  term: {
    create: invoke('term:create'), write: invoke('term:write'), resize: invoke('term:resize'), kill: invoke('term:kill'),
    onData: on('term:data'), onExit: on('term:exit'),
  },
});
