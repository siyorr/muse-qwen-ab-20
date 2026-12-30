"use strict";

(() => {
  let contest;
  let reviewer;
  let completed = 0;
  let remote;
  let resume;
  let progressKey;
  let storageReady = false;
  const preview = ["localhost", "127.0.0.1"].includes(location.hostname)
    && new URLSearchParams(location.search).has("preview");

  function token() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)),
      (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function screen() {
    const item = contest.questions[completed];
    const state = {completed, total: contest.questions.length, preview,
      waitingForStorage: !preview && !storageReady};
    if (item) {
      const slot = Number.parseInt(reviewer[Math.floor(completed / 2)], 16) % 2;
      const a = Number(completed % 2 !== slot);
      const b = 1 - a;
      state.question = {
        id: item.id, text: item.question, evidence: item.evidence,
        A: item.answers[a], B: item.answers[b],
        elapsedA: item.elapsed_s?.[a], elapsedB: item.elapsed_s?.[b],
      };
    }
    return state;
  }

  function connect(url) {
    const channel = token();
    const bridge = document.createElement("iframe");
    bridge.hidden = true;
    bridge.title = "응답 저장";
    const pending = new Map();
    let peer;
    let origin;
    url.searchParams.set("channel", channel);

    const ready = new Promise((resolve, reject) => {
      function receive(event) {
        const data = event.data;
        if (data?.channel !== channel) return;
        if (!peer && data.type === "ready" && event.source &&
            /^https:\/\/(script\.google\.com|[a-z0-9-]+\.googleusercontent\.com)$/.test(event.origin)) {
          peer = event.source;
          origin = event.origin;
          clearTimeout(timer);
          resolve();
          return;
        }
        if (event.source !== peer || event.origin !== origin || data.type !== "result") return;
        const request = pending.get(data.id);
        if (!request) return;
        clearTimeout(request.timer);
        pending.delete(data.id);
        if (data.ok) request.resolve(data.value);
        else request.reject(new Error(data.error || "응답을 저장하지 못했습니다."));
      }
      const timer = setTimeout(() => {
        window.removeEventListener("message", receive);
        bridge.remove();
        reject(new Error("응답 저장소에 연결하지 못했습니다. 잠시 후 새로고침해 주세요."));
      }, 25000);
      window.addEventListener("message", receive);
      bridge.src = url.href;
      document.body.append(bridge);
    });

    async function call(action, vote = null) {
      await ready;
      const id = token();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          const message = action === "progress"
            ? "이전 진행을 불러오지 못했습니다. 새로고침해 주세요."
            : "저장 결과를 확인하지 못했습니다. 같은 문항에서 다시 선택해 주세요.";
          reject(new Error(message));
        }, 45000);
        pending.set(id, {resolve, reject, timer});
        peer.postMessage({channel, id, action, campaign: contest.campaign, reviewer, vote}, origin);
      });
    }
    return {ready, call};
  }

  function setProgress(value, minimum = completed) {
    if (!Number.isInteger(value?.completed) || value.completed < minimum
        || value.completed > contest.questions.length) {
      throw new Error("저장된 진행률을 확인할 수 없습니다.");
    }
    completed = value.completed;
    try {
      localStorage.setItem(progressKey, String(completed));
    } catch {
      // The sheet has confirmed progress even if browser storage is full.
    }
  }

  window.reviewTransport = {
    async state() {
      const response = await fetch("./pairs.json", {cache: "no-store"});
      if (!response.ok) throw new Error("평가 문항을 불러오지 못했습니다.");
      contest = await response.json();
      if (preview) {
        reviewer = token();
        document.getElementById("preview-note").hidden = false;
        return screen();
      }
      try {
        const key = "llm-ab:sheets:" + contest.campaign;
        const saved = localStorage.getItem(key);
        resume = /^[a-f0-9]{32}$/.test(saved);
        reviewer = resume ? saved : token();
        progressKey = key + ":progress:" + reviewer;
        const cached = Number(localStorage.getItem(progressKey));
        if (resume && Number.isInteger(cached) && cached >= 0 && cached <= contest.questions.length) {
          completed = cached;
        }
        localStorage.setItem(key, reviewer);
      } catch {
        throw new Error("진행률을 이어갈 수 있도록 브라우저의 사이트 저장을 허용해 주세요.");
      }
      return screen();
    },

    async synchronize() {
      const base = window.abSettings?.sheetsUrl?.trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(base)) {
        throw new Error("응답 저장소 주소를 설정한 후 페이지를 다시 열어 주세요.");
      }
      remote = connect(new URL(base));
      await remote.ready;
      if (resume) setProgress(await remote.call("progress"), 0);
      storageReady = true;
      return screen();
    },

    async vote(caseId, side) {
      if (caseId !== contest.questions[completed]?.id || !["A", "B"].includes(side)) {
        throw new Error("현재 문항과 선택을 확인해 주세요.");
      }
      if (preview) completed += 1;
      else setProgress(await remote.call("vote", {caseId, side}));
      return screen();
    },
  };
})();
