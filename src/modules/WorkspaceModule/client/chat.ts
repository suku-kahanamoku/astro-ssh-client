import { mountComposer } from "./composer";
import { activityRow, mountTools, text, record } from "./chat-tools";
import { mountPromptOptions } from "./prompt-options";
import { cancelVoiceInput, mountVoiceInput } from "./voice-input";
import MarkdownIt from "markdown-it";
import type {
  ChatMessage,
  PromptSettings,
  QueuedPromptRow,
  Session,
} from "../contracts";
import { api, element, node, showError } from "./api";

const md = new MarkdownIt({ html: false, linkify: true });
md.renderer.rules.image = (tokens, i) =>
  md.utils.escapeHtml(tokens[i]?.content ?? "Obrázek");
const time = new Intl.DateTimeFormat("cs-CZ", {
  hour: "2-digit",
  minute: "2-digit",
});
function copyButton(value: string) {
  const button = node("button", "Kopírovat");
  button.type = "button";
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(value);
      button.textContent = "Zkopírováno";
    } catch {
      button.textContent = "Kopírování selhalo";
    }
    window.setTimeout(() => (button.textContent = "Kopírovat"), 1800);
  };
  return button;
}
function linkifyMarkdown(markdown: string) {
  const section = node("div");
  section.innerHTML = md.render(markdown);
  for (const a of section.querySelectorAll("a")) {
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
  for (const pre of section.querySelectorAll("pre")) {
    const copy = copyButton(pre.textContent ?? "");
    copy.className = "copy-code";
    pre.before(copy);
  }
  return section;
}
function details(label: string, value: unknown) {
  const out = node("details");
  out.append(
    node("summary", label),
    node(
      "pre",
      typeof value === "string" ? value : JSON.stringify(value, null, 2),
    ),
  );
  return out;
}
function messageRows(
  message: ChatMessage,
  insert: (value: string) => void,
  show: (turn?: string) => Promise<void>,
  archived: boolean,
) {
  const info = message.info,
    article = node("article", undefined, "workspace-message");
  article.dataset.role = info.role;
  article.dataset.messageId = info.id;
  const label = node("div", undefined, "workspace-message-label");
  label.append(
    node(
      "span",
      info.role === "user"
        ? "Ty"
        : info.modelID
          ? `Codex · ${info.modelID}`
          : "Codex",
    ),
  );
  if (info.time?.created)
    label.append(node("time", time.format(info.time.created)));
  article.append(label);
  for (const part of message.parts) {
    const content = text(part.text);
    if (part.type === "text") {
      if (content)
        article.append(
          info.role === "user"
            ? node("p", content, "workspace-prompt-text")
            : linkifyMarkdown(content),
        );
      continue;
    }
    if (part.type === "reasoning") {
      article.append(details("Uvažování", content));
      continue;
    }
    if (part.type === "tool") {
      article.append(activityRow(part));
      continue;
    }
    if (part.type === "step-start" || part.type === "step-finish") {
      article.append(
        details(
          part.type === "step-start" ? "Začátek kroku" : "Dokončený krok",
          part,
        ),
      );
      continue;
    }
    article.append(
      details(
        text(part.type) === "file"
          ? `Příloha · ${text(part.filename) || text(part.mime)}`
          : text(part.type) || "Detail",
        part,
      ),
    );
  }
  const content = messageText(message);
  const actions = node("div", undefined, "message-actions");
  if (content) {
    actions.append(copyButton(content));
    if (!archived) {
      const user = info.role === "user";
      const reuse = node("button", user ? "Použít znovu" : "Citovat");
      reuse.type = "button";
      // Preserve a selected excerpt when the quote button takes focus.
      reuse.onmousedown = (event) => event.preventDefault();
      reuse.onclick = () => {
        const selection = window.getSelection();
        const excerpt =
          selection &&
          article.contains(selection.anchorNode) &&
          article.contains(selection.focusNode)
            ? selection.toString().trim()
            : "";
        insert(
          user ? content : (excerpt || content).replace(/^/gm, "> ") + "\n\n",
        );
      };
      actions.append(reuse);
    }
  }
  if (!archived && info.role === "assistant") {
    const tool = node("button", "Průběh");
    tool.type = "button";
    tool.onclick = () => void show(info.id);
    actions.append(tool);
  }
  article.append(actions);
  const rows: HTMLElement[] = message.parts.length ? [article] : [];
  if (info.error) {
    const error = node("aside", undefined, "workspace-action");
    error.dataset.messageId = info.id;
    if (
      document.getElementById("openai-start") &&
      /401|unauthorized|sign in|not authenticated|authentication required/i.test(
        text(record(record(info.error).data).message),
      )
    ) {
      const login = node("button", "Obnovit přihlášení k ChatGPT", "link");
      login.type = "button";
      login.onclick = () => {
        element("openai-start").click();
        element("openai").scrollIntoView({ block: "center" });
      };
      error.append(node("p", "Přihlášení k OpenAI vypršelo."), login);
    }
    error.append(details("Chyba Codex", info.error));
    rows.push(error);
  }
  return rows;
}

function messageText(message: ChatMessage) {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => text(part.text))
    .join("\n\n");
}
interface Detail {
  session: Session;
  promptSettings?: PromptSettings;
  messages: ChatMessage[];
  archived?: boolean;
  status: { type: string; message?: string };
  activeTurnId?: string;
  queue: QueuedPromptRow[];
  permissions: Record<string, unknown>[];
  questions: Record<string, unknown>[];
  todos: unknown;
}
type Watch = (update: () => Promise<void>) => () => Promise<void>;
export function mountChat(id: string, project: string, observe: Watch) {
  const query = "?project=" + encodeURIComponent(project),
    base = "sessions/" + encodeURIComponent(id);
  const action = (route: string, payload: unknown) =>
    api(base + "/" + route + query, payload);
  const log = element("chat-log"),
    prompt = element<HTMLTextAreaElement>("prompt");
  const abort = element<HTMLButtonElement>("abort-session");
  const form = element<HTMLFormElement>("prompt-form");
  const promptOptions = mountPromptOptions(true);
  const submit = element<HTMLButtonElement>("send-prompt");
  const queue = element<HTMLButtonElement>("queue-prompt");
  const steer = element<HTMLButtonElement>("steer-prompt");
  const syncVoice = mountVoiceInput(prompt);
  let lastPrompt = "";
  const composer = mountComposer(prompt, project + ":" + id, () => lastPrompt);
  const tools = mountTools(project, base + "/activity" + query);
  const jump = element("jump-latest");
  const nearBottom = () =>
    log.scrollHeight - log.scrollTop - log.clientHeight < 100;
  log.addEventListener("scroll", () => (jump.hidden = nearBottom()));
  jump.onclick = () => (log.scrollTop = log.scrollHeight);
  const cache = new Map<string, { signature: string; rows: HTMLElement[] }>();
  let loaded = false,
    active = false,
    sending = false;
  let activeTurnId: string | undefined;
  let pendingPrompts = 0;
  const submitted = new URLSearchParams(location.search).get("submitted");
  let queuedUntil = submitted === "yes" ? Date.now() + 5000 : 0;
  if (submitted) {
    const clean = new URL(location.href);
    clean.searchParams.delete("submitted");
    history.replaceState(null, "", clean.href);
    if (submitted === "unconfirmed")
      showError(
        "prompt-error",
        new Error(
          "Doručení prvního promptu se nepotvrdilo. Relace zůstala zachovaná; před opakováním zkontroluj její historii.",
        ),
      );
  }
  function sync() {
    prompt.disabled = !loaded;
    syncVoice();
    const hasDraft = Boolean(prompt.value.trim());
    const canQueue = active || pendingPrompts > 0;
    submit.hidden = canQueue && hasDraft;
    submit.disabled = !loaded || canQueue || sending || !hasDraft;
    queue.hidden = !canQueue || !hasDraft;
    steer.hidden = !active || !hasDraft;
    queue.disabled = !loaded || sending;
    steer.disabled = !loaded || sending || !activeTurnId;
    abort.hidden = !active;
  }
  prompt.addEventListener("input", sync);
  function operations(data: Detail) {
    const area = element("session-actions");
    const nodes: HTMLElement[] = [];
    function button(
      label: string,
      run: () => Promise<unknown>,
      classes = "btn btn-sm btn-outline",
    ) {
      const b = node("button", label, classes);
      b.type = "button";
      b.addEventListener("click", async () => {
        b.disabled = true;
        showError("prompt-error");
        try {
          await run();
          await refresh();
        } catch (e) {
          showError("prompt-error", e);
        } finally {
          b.disabled = false;
        }
      });
      return b;
    }
    if (data.queue?.length) {
      const box = node("section", undefined, "workspace-action");
      box.append(node("strong", "Fronta · " + data.queue.length));
      for (const entry of data.queue) {
        const row = node("div", undefined, "workspace-form-actions");
        row.append(node("span", entry.preview, "workspace-queued-prompt"));
        if (entry.status === "sending") row.append(node("span", "Odesílá se…"));
        else {
          if (entry.status === "unconfirmed")
            row.append(
              node("span", "Doručení se nepotvrdilo. Zkontroluj historii."),
            );
          row.append(
            button("Odebrat", () => action("cancel-queued", { id: entry.id })),
          );
        }
        box.append(row);
      }
      nodes.push(box);
    }
    for (const permission of data.permissions) {
      const box = node("section", undefined, "workspace-action");
      box.append(
        node("strong", `Schválení požadavku · ${text(permission.permission)}`),
      );
      if (permission.patterns)
        box.append(details("Rozsah požadavku", permission.patterns));
      for (const [reply, label] of [
        ["once", "Povolit jednou"],
        ["always", "Povolit vždy v relaci"],
        ["reject", "Zamítnout"],
      ])
        if (reply !== "always" || permission.canRemember !== false)
          box.append(
            button(label, () =>
              action("permission", { requestId: permission.id, reply }),
            ),
          );
      nodes.push(box);
    }
    const questionArea = element("session-questions");
    const previous = new Map(
      Array.from(questionArea.children, (child) => [
        child.getAttribute("data-id"),
        child,
      ]),
    );
    for (const question of data.questions) {
      const key = text(question.id);
      if (previous.has(key)) {
        previous.delete(key);
        continue;
      }
      const box = node("section", undefined, "workspace-action");
      box.dataset.id = key;
      box.append(node("strong", "Codex čeká na odpověď"));
      const fields: Array<() => string[]> = [];
      const questions = Array.isArray(question.questions)
        ? question.questions.map(record)
        : [];
      for (const [index, q] of questions.entries()) {
        const field = node("fieldset");
        field.append(node("legend", text(q.question) || text(q.header)));
        const inputs: HTMLInputElement[] = [];
        for (const opt of Array.isArray(q.options)
          ? q.options.map(record)
          : []) {
          const label = node("label");
          const input = node("input");
          input.type = q.multiple === true ? "checkbox" : "radio";
          input.name = `answer-${String(question.id)}-${index}`;
          input.value = text(opt.label);
          label.append(
            input,
            document.createTextNode(
              text(opt.label) +
                (opt.description ? " — " + text(opt.description) : ""),
            ),
          );
          field.append(label);
          inputs.push(input);
        }
        let other: HTMLInputElement | undefined;
        if (q.custom !== false) {
          const label = node("label", "Vlastní odpověď");
          other = node("input", undefined, "input input-sm");
          other.id = `answer-${String(question.id)}-${index}-custom`;
          label.htmlFor = other.id;
          other.maxLength = 4000;
          field.append(label, other);
          mountVoiceInput(other);
        }
        fields.push(() => {
          const custom = other?.value.trim();
          const selected = inputs.filter((x) => x.checked).map((x) => x.value);
          return custom
            ? q.multiple === true
              ? [...selected, custom]
              : [custom]
            : selected;
        });
        box.append(field);
      }
      box.append(
        button("Odeslat odpovědi", () => {
          cancelVoiceInput(box);
          return action("question", {
            requestId: question.id,
            answers: fields.map((f) => f()),
          });
        }),
        button("Odmítnout", () =>
          action("question", { requestId: question.id, reject: true }),
        ),
      );
      questionArea.append(box);
    }
    for (const child of previous.values()) {
      cancelVoiceInput(child as HTMLElement);
      child.remove();
    }
    area.replaceChildren(...nodes);
  }
  let actionSnapshot = "";
  const refresh = observe(async () => {
    const data = await api<Detail>(base + query);
    if (data.promptSettings) promptOptions.sync(data.promptSettings);
    loaded = !data.archived;
    form.hidden = Boolean(data.archived);
    const working = data.status.type === "busy" || data.status.type === "retry";
    if (
      working ||
      (submitted === "yes" &&
        data.messages.some((m) => m.info.role === "assistant"))
    )
      queuedUntil = 0;
    active = working || Date.now() < queuedUntil;
    activeTurnId = data.activeTurnId;
    pendingPrompts = data.queue?.length ?? 0;
    sync();
    element("workspace-title").textContent =
      data.session.title || "Relace bez názvu";
    element("workspace-description").textContent =
      (data.archived ? "Archiv · pouze ke čtení · " : "") +
      data.session.directory;
    const badge = element("session-status");
    badge.className = `badge ${active ? "badge-info" : "badge-outline"}`;
    const state =
      data.status.type === "retry"
        ? "Opakuje se"
        : active
          ? working
            ? "Běží"
            : "Čeká na spuštění"
          : "Neaktivní";
    if (badge.textContent !== state) {
      badge.replaceChildren();
      if (active) {
        const spinner = node(
          "span",
          undefined,
          "loading loading-spinner loading-xs",
        );
        spinner.setAttribute("aria-hidden", "true");
        badge.append(spinner);
      }
      badge.append(document.createTextNode(state));
    }
    const last = data.messages.at(-1);
    tools.update(
      data.todos,
      working,
      working &&
        last?.info.role === "assistant" &&
        (!data.activeTurnId || last.info.id === data.activeTurnId)
        ? last.parts
        : [],
    );
    const previous = data.messages.findLast((m) => m.info.role === "user");
    lastPrompt = previous ? messageText(previous) : "";
    const follow = nearBottom() || !cache.size;
    const keep = new Set<string>();
    let cursor = log.firstChild;
    for (const message of data.messages) {
      const key = message.info.role + ":" + message.info.id;
      keep.add(key);
      const signature = JSON.stringify(message);
      let entry = cache.get(key);
      if (entry?.signature !== signature) {
        const rows = messageRows(
          message,
          composer.insert,
          tools.show,
          Boolean(data.archived),
        );
        const opened = Array.from(
          entry?.rows[0]?.querySelectorAll("details") ?? [],
          (item) => item.open,
        );
        rows[0]
          ?.querySelectorAll("details")
          .forEach((item, index) => (item.open = opened[index] ?? false));
        entry = { signature, rows };
        cache.set(key, entry);
      }
      for (const row of entry.rows) {
        if (row === cursor) cursor = row.nextSibling;
        else log.insertBefore(row, cursor);
      }
    }
    while (cursor) {
      const next = cursor.nextSibling;
      cursor.remove();
      cursor = next;
    }
    for (const key of cache.keys()) if (!keep.has(key)) cache.delete(key);
    if (!data.messages.length)
      log.append(node("p", "Relace zatím neobsahuje zprávy."));
    if (follow) log.scrollTop = log.scrollHeight;
    jump.hidden = nearBottom();
    const actions = JSON.stringify([
      data.permissions,
      data.questions,
      data.queue,
    ]);
    if (actions !== actionSnapshot) {
      operations(data);
      actionSnapshot = actions;
    }
  });
  async function send(mode: "prompt" | "queue" | "steer") {
    const draft = prompt.value;
    if (
      !loaded ||
      sending ||
      !draft.trim() ||
      (mode === "prompt" && (active || pendingPrompts > 0))
    )
      return;
    const expectedTurnId = activeTurnId;
    if (mode === "steer" && (!active || !expectedTurnId)) return;
    cancelVoiceInput(form);
    sending = true;
    sync();
    showError("prompt-error");
    try {
      const options = promptOptions.get();
      if (mode === "steer")
        await action(mode, { prompt: draft, expectedTurnId });
      else {
        await action(mode, { prompt: draft, ...options });
        promptOptions.submitted(options);
      }
      if (prompt.value === draft) composer.clear();
      if (mode === "prompt") {
        active = true;
        queuedUntil = Date.now() + 5000;
      }
      await refresh();
    } catch (err) {
      showError("prompt-error", err);
      await refresh();
    } finally {
      sending = false;
      sync();
    }
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void send("prompt");
  });
  queue.addEventListener("click", () => void send("queue"));
  steer.addEventListener("click", () => void send("steer"));
  abort.addEventListener("click", async () => {
    abort.disabled = true;
    showError("prompt-error");
    try {
      await action("abort", {});
      queuedUntil = 0;
      await refresh();
    } catch (e) {
      showError("prompt-error", e);
    } finally {
      abort.disabled = false;
    }
  });
}
