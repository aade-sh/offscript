// The topics editor page. It reads storage, and sends each edit to the background
// script, which applies it to the current topics. The page then shows the result.
import { ext } from "./lib/compat.js";
import { editorModel, renderEditor } from "./lib/editor.js";
import { loadData } from "./lib/store.js";

const app = document.getElementById("app");
const ARM_MS = 4000;
let message = { text: "", error: false };

async function show() {
  const data = await loadData(ext.storage.local);
  const focus = focusKey(document.activeElement);
  const y = scrollY;
  app.innerHTML = renderEditor(editorModel(data));
  scrollTo(0, y);
  restoreFocus(focus);
  say(message.text, message.error);
}

function say(text, error = false) {
  message = { text, error };
  const box = document.getElementById("msg");
  if (!box) return;
  box.textContent = text;
  box.classList.toggle("error", error);
}

// Re-drawing the page keeps your place: the same field of the same topic or channel.
function focusKey(element) {
  const owner = element && element.closest && element.closest("[data-topic], [data-channel]");
  return owner ? { owner: ownerSelector(owner), className: element.className } : null;
}

function ownerSelector(owner) {
  const [name, value] = owner.dataset.channel ? ["data-channel", owner.dataset.channel] : ["data-topic", owner.dataset.topic];
  return `[${name}="${CSS.escape(value)}"]`;
}

function restoreFocus(focus) {
  if (!focus || !focus.className) return;
  const element = document.querySelector(`${focus.owner} .${focus.className.split(" ")[0]}`);
  if (element) element.focus();
}

async function edit(change, done = "Saved.") {
  const result = await ext.runtime.sendMessage({ type: "editTopics", edit: change }).catch((error) => ({ error: String(error) }));
  if (result && result.error) {
    say(result.error, true);
    show(); // put back what the field showed before
  } else {
    say(done);
  }
}

const topicOf = (element) => element.closest("[data-topic]").dataset.topic;
const channelOf = (element) => element.closest("[data-channel]").dataset.channel;

app.addEventListener("change", (event) => {
  const field = event.target;
  if (field.matches("input.name")) edit({ type: "rename", topic: topicOf(field), name: field.value });
  else if (field.matches("input.fade")) edit({ type: "fade", topic: topicOf(field), days: field.value });
  else if (field.matches("select.to")) edit({ type: "move", channel: channelOf(field), topic: field.value });
});

// Delete asks twice: the first click arms the button for a few seconds.
function deleteTopic(button) {
  if (!button.classList.contains("armed")) {
    button.classList.add("armed");
    button.textContent = "Delete: sure?";
    setTimeout(() => {
      button.classList.remove("armed");
      button.textContent = "Delete";
    }, ARM_MS);
    return;
  }
  const topic = topicOf(button);
  edit({ type: "remove", topic }, `Deleted ${topic}. Its channels are in Unsorted.`);
}

const ACTIONS = {
  up: (button) => edit({ type: "shift", topic: topicOf(button), by: -1 }),
  down: (button) => edit({ type: "shift", topic: topicOf(button), by: 1 }),
  delete: deleteTopic,
};

app.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.classList.contains("suggest")) edit({ type: "move", channel: channelOf(button), topic: button.dataset.topic });
  else if (ACTIONS[button.dataset.act]) ACTIONS[button.dataset.act](button);
});

app.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = event.target.elements.name.value;
  edit({ type: "add", name }, `Added ${name.trim()}.`);
});

// A logo that does not load becomes the channel's first letter.
document.addEventListener("error", (event) => {
  const box = event.target.tagName === "IMG" && event.target.closest(".logo");
  if (box) box.textContent = box.dataset.letter || "";
}, true);

const SHOWN_KEYS = ["topics", "placements", "subscriptions", "logos"];
ext.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && SHOWN_KEYS.some((key) => key in changes)) show();
});

show();
