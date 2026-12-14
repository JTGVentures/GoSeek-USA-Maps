// Calls into the app's main process. Nothing here touches the network.
export const api = (channel, ...args) => window.om.call(channel, ...args);
export const onEvent = (channel, fn) => window.om.on(channel, fn);
