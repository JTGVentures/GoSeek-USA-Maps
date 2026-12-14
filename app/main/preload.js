// The only bridge between the map window and the rest of the app.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const CALLS = [
  'app:info', 'settings:all', 'settings:set', 'theme:set',
  'collections:list', 'collections:save', 'collections:delete',
  'places:list', 'places:save', 'places:delete',
  'photos:list', 'photos:add', 'photos:thumb', 'photos:delete',
  'routes:list', 'routes:save', 'routes:delete', 'routes:compute', 'routes:ready',
  'data:info', 'data:choose', 'data:move', 'guide:open', 'guide:toDesktop',
  'packs:list', 'packs:read', 'packs:regions', 'packs:remove', 'packs:import',
  'download:state', 'download:prepare', 'download:begin', 'download:stop', 'download:dismiss',
  'search:query', 'search:address', 'search:reverse',
  'packs:checkUpdates', 'packs:updateAll', 'app:restart', 'zip:state', 'zip:download', 'zip:cancel', 'zip:remove', 'location:status', 'location:setup', 'location:unlock', 'location:lock', 'location:change', 'location:recover', 'location:remove', 'location:use', 'location:get', 'window:print', 'file:saveText', 'file:savePdf', 'capture:grab', 'capture:savePng', 'capture:drop', 'file:openText', 'backup:run', 'shell:openDataFolder', 'clipboard:write',
];
const EVENTS = ['download:state', 'packs:changed', 'theme:changed', 'location:state', 'location:gps', 'zip:state'];

contextBridge.exposeInMainWorld('om', {
  call: (channel, ...args) => {
    if (!CALLS.includes(channel)) return Promise.reject(new Error('Unknown call ' + channel));
    return ipcRenderer.invoke(channel, ...args);
  },
  on: (channel, handler) => {
    if (!EVENTS.includes(channel)) return () => {};
    const fn = (_e, payload) => handler(payload);
    ipcRenderer.on(channel, fn);
    return () => ipcRenderer.removeListener(channel, fn);
  },
});
