export const libraryChannel = "vellum-library";

export function notifyLibrary() {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(libraryChannel);
  channel.postMessage("refresh");
  channel.close();
}
