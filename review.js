"use strict";

const review = document.getElementById("review");
const loading = document.getElementById("loading");
const done = document.getElementById("done");
const error = document.getElementById("error");
const question = document.getElementById("question");
const buttons = [...document.querySelectorAll("[data-vote]")];
const connectNote = document.getElementById("connect-note");
let currentQuestion = null;
let submitting = false;

function appendInline(element, text) {
  const tokens = /(\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60)/g;
  for (const part of text.split(tokens)) {
    if (!part) continue;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      const bold = document.createElement("strong");
      appendInline(bold, part.slice(2, -2));
      element.append(bold);
    } else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      const code = document.createElement("code");
      code.textContent = part.slice(1, -1);
      element.append(code);
    } else if (window.appendMathText) {
      window.appendMathText(element, part);
    } else {
      element.append(document.createTextNode(part));
    }
  }
}

function cells(line) {
  return line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
}

function showAnswer(container, markdown) {
  container.replaceChildren();
  const lines = markdown.split(/\r?\n/);
  let list = null;
  let pre = null;
  for (let index = 0; index < lines.length; index++) {
    const text = lines[index].trim();
    if (text.startsWith("```")) {
      list = null;
      if (pre) {
        pre = null;
      } else {
        const block = document.createElement("pre");
        pre = document.createElement("code");
        block.append(pre);
        container.append(block);
      }
      continue;
    }
    if (pre) {
      pre.append(document.createTextNode(lines[index] + "\n"));
      continue;
    }
    if (!text) {
      list = null;
      continue;
    }

    const next = lines[index + 1]?.trim();
    if (text.startsWith("|") && next?.startsWith("|") &&
        cells(next).every((cell) => /^:?-{2,}:?$/.test(cell))) {
      list = null;
      const wrap = document.createElement("div");
      wrap.className = "table-wrap";
      const table = document.createElement("table");
      const header = table.createTHead().insertRow();
      for (const value of cells(text)) {
        const th = document.createElement("th");
        th.scope = "col";
        appendInline(th, value);
        header.append(th);
      }
      const body = table.createTBody();
      index += 1;
      while (lines[index + 1]?.trim().startsWith("|")) {
        const row = body.insertRow();
        for (const value of cells(lines[++index])) appendInline(row.insertCell(), value);
      }
      wrap.append(table);
      container.append(wrap);
      continue;
    }

    const item = text.match(/^([-+*]|\d+\.)\s+(.+)$/);
    if (item) {
      const ordered = /^\d/.test(item[1]);
      const tag = ordered ? "OL" : "UL";
      if (!list || list.tagName !== tag) {
        list = document.createElement(tag);
        if (ordered) list.start = Number.parseInt(item[1], 10);
        container.append(list);
      }
      const li = document.createElement("li");
      appendInline(li, item[2]);
      list.append(li);
      continue;
    }

    list = null;
    if (/^[-*_]{3,}$/.test(text)) {
      container.append(document.createElement("hr"));
      continue;
    }
    const heading = text.match(/^#{1,6}\s+(.+)$/);
    const quote = text.match(/^>\s*(.+)$/);
    const block = document.createElement(heading ? "h4" : quote ? "blockquote" : "p");
    appendInline(block, (heading || quote)?.[1] ?? text);
    container.append(block);
  }
}

async function request(url, options) {
  const response = await fetch(url, options);
  const content = await response.json();
  if (!response.ok) throw new Error(content.error || "요청을 처리할 수 없습니다.");
  return content;
}

const transport = window.reviewTransport ?? {
  state: () => request("/api/state"),
  vote: (caseId, side) => request("/api/vote", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({case_id: caseId, side}),
  }),
};

function showError(message) {
  error.textContent = message;
  error.hidden = !message;
}

function showStorageState(waiting) {
  if (connectNote) connectNote.hidden = !waiting;
  for (const button of buttons) button.disabled = waiting || submitting;
}

function showElapsed(id, seconds) {
  const label = document.getElementById(id);
  if (!label) return;
  label.hidden = !Number.isFinite(seconds);
  label.textContent = label.hidden ? "" : `응답 완료 ${seconds.toFixed(1)}초`;
}

function showState(state) {
  loading.hidden = true;
  showError("");
  const progress = document.getElementById("progress");
  progress.max = state.total;
  progress.value = state.completed;
  document.getElementById("progress-group").hidden = false;
  document.getElementById("counter").textContent = state.question
    ? `${state.completed + 1} / ${state.total} 문항`
    : `${state.total} / ${state.total} 완료`;
  review.hidden = !state.question;
  done.hidden = Boolean(state.question);
  currentQuestion = state.question?.id ?? null;
  showStorageState(Boolean(state.waitingForStorage));
  if (state.question) {
    question.textContent = state.question.text;
    const reference = document.getElementById("reference");
    if (reference) {
      reference.hidden = !state.question.evidence;
      showAnswer(document.getElementById("reference-text"), state.question.evidence || "");
    }
    showAnswer(document.getElementById("answer-a"), state.question.A);
    showAnswer(document.getElementById("answer-b"), state.question.B);
    showElapsed("elapsed-a", state.question.elapsedA);
    showElapsed("elapsed-b", state.question.elapsedB);
    question.focus({preventScroll: true});
  } else {
    document.getElementById("done-count").textContent = state.preview
      ? `${state.total}개 문항을 미리 확인했습니다.`
      : `${state.total}개 선택이 저장되었습니다.`;
    document.getElementById("done-title").focus({preventScroll: true});
  }
  window.scrollTo(0, 0);
}

for (const button of buttons) {
  button.addEventListener("click", async () => {
    if (submitting || !currentQuestion) return;
    submitting = true;
    for (const item of buttons) item.disabled = true;
    try {
      showState(await transport.vote(currentQuestion, button.dataset.vote));
    } catch (problem) {
      showError(problem.message);
      error.scrollIntoView({block: "nearest"});
    } finally {
      submitting = false;
      for (const item of buttons) item.disabled = false;
    }
  });
}

const download = document.getElementById("download-votes");
if (download) {
  download.addEventListener("click", () => {
    try {
      transport.download();
    } catch (problem) {
      showError(problem.message);
    }
  });
}

transport.state().then(async (state) => {
  showState(state);
  if (!state.waitingForStorage) return;
  const synced = await transport.synchronize();
  if (state.completed === synced.completed) showStorageState(false);
  else showState(synced);
}).catch((problem) => {
  loading.hidden = true;
  if (connectNote) connectNote.hidden = true;
  showError(problem.message);
});

