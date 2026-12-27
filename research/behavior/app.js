import { TESTNET, createAggregate, createDataTransfer, createTransfer, inspectSigned, verifySignature } from "./payload.js";

const byId = id => document.getElementById(id);
const report = { page: "behavior/4", startedAt: new Date().toISOString(), userAgent: navigator.userAgent, detection: {}, records: [] };
const elapsed = start => Math.round(performance.now() - start);
const mask = value => typeof value === "string" && value.length > 10 ? value.slice(0, 4) + "…" + value.slice(-4) : value;
const kusabit = () => window.catapult;
const sss = () => window.SSS;
let signing = null;

function detect() {
  const d = report.detection;
  const api = kusabit();
  if (api && !("kusabitMs" in d)) {
    d.kusabitMs = elapsed(0);
    d.isKusabistWallet = api.isKusabistWallet;
  }
  if (window.installedSSS && !("sssInstalledMs" in d)) d.sssInstalledMs = elapsed(0);
  if (sss() && !("sssConnectedMs" in d)) d.sssConnectedMs = elapsed(0);
  const found = [];
  if (api) found.push("Kusabit Wallet");
  if (sss()) found.push("SSS（連携済み）");
  else if (window.installedSSS) found.push("SSS（未連携）");
  const status = found.length ? "検出：" + found.join("、") : "ウォレットが見つかりません";
  if (byId("status").textContent !== status) {
    byId("status").textContent = status;
    render();
  }
  updateButtons();
}

function updateButtons() {
  for (const button of document.querySelectorAll("[data-run]")) {
    const name = button.dataset.run;
    const available = name.startsWith("kusabit") ? !!kusabit() : name === "sssConnect" ? !!window.installedSSS : !!sss();
    button.disabled = !available || !!signing;
  }
  byId("release").disabled = !signing;
}

function render() {
  const log = byId("log");
  const open = new Set([...log.querySelectorAll("details[open]")].map(node => node.dataset.index));
  log.replaceChildren(...report.records.map((record, index) => {
    const node = document.createElement("details");
    node.dataset.index = index;
    node.dataset.state = record.state;
    node.open = open.has(String(index));
    const summary = document.createElement("summary");
    const state = { pending: "応答待ち", done: "応答あり", error: "エラー" }[record.state];
    summary.textContent = `${record.name}：${state}${record.ms === undefined ? "" : `（${record.ms} ms）`}`;
    const pre = document.createElement("pre");
    pre.textContent = JSON.stringify(record, null, 2);
    node.append(summary, pre);
    return node;
  }));
  byId("output").value = JSON.stringify(report, null, 2);
}

function describeError(error) {
  if (error === null || typeof error !== "object") return { type: typeof error, value: String(error) };
  return { type: error.constructor?.name, name: error.name, message: error.message, code: error.code, reason: error.reason, keys: Object.keys(error) };
}

// 1回の呼び出しを記録する。応答がない場合も「応答待ち」として結果に残る。
async function call(name, invoke, summarize, extra = {}) {
  const record = { name, state: "pending", ...extra };
  report.records.push(record);
  render();
  const start = performance.now();
  try {
    let value = invoke();
    record.returned = typeof value?.then === "function" ? "Promise" : "同期";
    render();
    value = await value;
    record.ms = elapsed(start);
    record.valueType = value === null ? "null" : typeof value;
    record.result = await summarize(value);
    record.state = "done";
    return value;
  } catch (error) {
    record.ms ??= elapsed(start);
    record.error = describeError(error);
    record.state = "error";
  } finally {
    render();
  }
}

const types = value => value && typeof value === "object"
  ? Object.fromEntries(Object.keys(value).map(key => [key, typeof value[key]])) : undefined;

const summarizeAccount = account => ({
  types: types(account),
  networkType: account?.networkType,
  address: mask(account?.address),
  addressPlain: /^[A-Z2-7]{39}$/.test(account?.address),
  publicKey: mask(account?.publicKey),
  publicKeyUpperHex64: /^[0-9A-F]{64}$/.test(account?.publicKey)
});

const summarizeNetwork = network => ({ types: types(network), value: network });

const sssAccount = () => {
  const { activeName: name, activeAddress: address, activePublicKey: publicKey, activeNetworkType: networkType } = sss();
  return { name, address, publicKey, networkType };
};

async function sign(name, getAccount, invoke) {
  const token = {};
  signing = token;
  updateButtons();
  try {
    const account = await getAccount();
    if (account?.networkType !== TESTNET) throw new Error("テストネットのアカウントではないため実行しませんでした");
    await invoke(account, { action: byId("action").value });
  } catch (error) {
    report.records.push({ name, state: "error", notCalled: true, error: describeError(error) });
    render();
  } finally {
    if (signing === token) signing = null;
    updateButtons();
  }
}

const signTransaction = (name, getAccount, create, request) => sign(name, getAccount, (account, extra) => {
  const payload = create(account, "adapter research " + Date.now());
  return call(name, () => request(payload), async value => ({
    types: types(value),
    ...await inspectSigned(payload, typeof value === "string" ? value : value?.payload, account.publicKey)
  }), extra);
});

const kusabitAccount = () => kusabit().getActiveAccount();
const kusabitSign = payload => kusabit().requestSignTransaction(payload);
const sssSign = payload => {
  sss().setTransactionByPayload(payload);
  return sss().requestSign();
};

function readJson(id) {
  try {
    byId("feedback-" + id).textContent = "";
    return JSON.parse(byId(id).value);
  } catch {
    byId("feedback-" + id).textContent = "JSON ではないため実行しませんでした";
    byId(id).focus();
  }
}

// 接続状態が変わるかを知るため、呼び出しの前後でアカウントを取得できるかも記録する。
async function requestPermissions(args) {
  const account = timing => call("getActiveAccount（" + timing + "）", kusabitAccount, summarizeAccount);
  await account("requestPermissions の前");
  await call("requestPermissions", () => kusabit().requestPermissions(...args), value => ({ types: types(value), value }), { arguments: args });
  await account("直後");
  await new Promise(resolve => setTimeout(resolve, 1000));
  await account("1秒後");
}

const tasks = {
  kusabitSource: () => call("関数の定義", () => {
    const api = kusabit();
    const functions = Object.getOwnPropertyNames(api).filter(key => typeof api[key] === "function").map(key => [key, api[key]]);
    // ウォレットからの応答や状態の更新がどう届くかを知るため、定義だけを読む。
    if (typeof window.__catapultReceive === "function") functions.push(["__catapultReceive", window.__catapultReceive]);
    return Object.fromEntries(functions.map(([key, value]) => [key, Function.prototype.toString.call(value).slice(0, 8000)]));
  }, value => value),
  async kusabitRead() {
    for (const name of ["getActiveAccount", "refreshActiveAccount"]) await call(name, () => kusabit()[name](), summarizeAccount);
    for (const name of ["getCurrentNetwork", "refreshNetwork"]) await call(name, () => kusabit()[name](), summarizeNetwork);
  },
  kusabitTransfer: () => signTransaction("Kusabit Wallet 転送", kusabitAccount, createTransfer, kusabitSign),
  kusabitAggregate: () => signTransaction("Kusabit Wallet アグリゲート v3", kusabitAccount, createAggregate, kusabitSign),
  kusabitData: () => sign("Kusabit Wallet データ署名", kusabitAccount, (account, extra) => {
    const data = "adapter research " + Date.now();
    return call("Kusabit Wallet データ署名", () => kusabit().requestSignData(data, { description: "adapter research" }), async value => ({
      types: types(value),
      prefix: value?.prefix,
      originalDataMatches: value?.originalData === data,
      signerMatches: String(value?.signerPublicKey).toUpperCase() === account.publicKey.toUpperCase(),
      signatureValid: await verifySignature(account.publicKey, value?.signature, new TextEncoder().encode(value?.prefix + value?.originalData))
    }), extra);
  }),
  kusabitDataTransfer: () => signTransaction("Kusabit Wallet データ署名の代用", kusabitAccount, createDataTransfer, kusabitSign),
  kusabitPermissionsNone: () => requestPermissions([]),
  kusabitPermissions() {
    const argument = readJson("permissions");
    if (argument !== undefined) return requestPermissions([argument]);
  },
  sssConnect: () => call("requestSSS", () => window.requestSSS(), value => value),
  sssRead: () => call("SSS アカウント", sssAccount, summarizeAccount),
  sssTransfer: () => signTransaction("SSS 転送", sssAccount, createTransfer, sssSign),
  sssAggregate: () => signTransaction("SSS アグリゲート v3", sssAccount, createAggregate, sssSign),
  sssDataTransfer: () => signTransaction("SSS データ署名の代用", sssAccount, createDataTransfer, sssSign)
};

for (const button of document.querySelectorAll("[data-run]")) button.onclick = () => tasks[button.dataset.run]();

byId("release").onclick = () => {
  signing = null;
  const record = report.records.findLast(item => item.state === "pending");
  if (record) record.releasedByUser = true;
  render();
  updateButtons();
};

byId("copy").onclick = async () => {
  render();
  try {
    await navigator.clipboard.writeText(byId("output").value);
    byId("feedback").textContent = "コピーしました";
  } catch {
    byId("output").select();
    byId("feedback").textContent = "自動コピーできませんでした。選択したテキストをコピーしてください。";
  }
};

byId("download").onclick = () => {
  render();
  const url = URL.createObjectURL(new Blob([byId("output").value], { type: "application/json" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: "wallet-research.json" });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

detect();
render();
setInterval(detect, 200);
