// Calls into the app's main process. Nothing here touches the network.
// An error from the main process arrives with wording of its own in front ("Error invoking remote method ..."); only the
// message meant for the person is passed on.
export const api = (channel, ...args) => window.om.call(channel, ...args).catch((e) => {
  const text = String(e && e.message ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const err = new Error(text); err.code = e && e.code; throw err;
});
export const onEvent = (channel, fn) => window.om.on(channel, fn);
