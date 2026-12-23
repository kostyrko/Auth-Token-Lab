// A hidden page that exists only while the worker copies a token. Chrome gives a
// service worker no clipboard. It accepts one text from the worker and closes right after.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (
    sender.id !== chrome.runtime.id ||
    sender.tab ||
    !Array.isArray(message) ||
    message.length !== 2 ||
    message[0] !== "copy-text" ||
    typeof message[1] !== "string"
  )
    return;
  const field = document.querySelector("textarea");
  field.value = message[1];
  field.select();
  reply(document.execCommand("copy"));
  field.value = "";
});
