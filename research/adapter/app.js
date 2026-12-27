import { detectWallets, WalletAdapterError } from "./lib/index.js";
import { TESTNET, createAggregate, createDataTransfer, createTransfer, inspectSigned } from "../behavior/payload.js";

const byId = id => document.getElementById(id);
const report = { page: "adapter/1", adapter: "0.1.0", startedAt: new Date().toISOString(), userAgent: navigator.userAgent, detected: [], records: [] };
const names = { kusabit: "Kusabit Wallet", sss: "SSS" };
const mask = value => value.slice(0, 4) + "…" + value.slice(-4);
let wallets = [];

function render() {
  const log = byId("log");
  const open = new Set([...log.querySelectorAll("details[open]")].map(node => node.dataset.index));
  log.replaceChildren(...report.records.map((record, index) => {
    const node = document.createElement("details");
    node.dataset.index = index;
    node.dataset.state = record.state;
    node.open = open.has(String(index));
    const summary = document.createElement("summary");
    const state = record.error ? "エラー " + (record.error.code ?? record.error.name) : { pending: "応答待ち", ok: "成功", ng: "結果が不正" }[record.state];
    summary.textContent = `${record.name}：${state}`;
    const pre = document.createElement("pre");
    pre.textContent = JSON.stringify(record, null, 2);
    node.append(summary, pre);
    return node;
  }));
  byId("output").value = JSON.stringify(report, null, 2);
}

const describe = error => error instanceof Error
  ? { name: error.name, code: error.code, message: error.message } : { type: typeof error, value: String(error) };

// run は { ok, ...記録する内容 } を返す。
async function check(name, run) {
  const wallet = wallets[byId("wallet").selectedIndex];
  const record = { wallet: wallet.type, name, state: "pending" };
  report.records.push(record);
  render();
  const start = performance.now();
  try {
    const { ok, ...result } = await run(wallet);
    Object.assign(record, { state: ok ? "ok" : "ng", result });
  } catch (error) {
    record.state = "error";
    record.error = describe(error);
    record.isAdapterError = error instanceof WalletAdapterError;
    if (error?.cause !== undefined) record.error.cause = describe(error.cause);
  }
  record.ms = Math.round(performance.now() - start);
  render();
}

const summarizeAccount = ({ address, publicKey, networkType }) => ({
  ok: /^[A-Z2-7]{39}$/.test(address) && /^[0-9A-F]{64}$/.test(publicKey),
  address: mask(address), publicKey: mask(publicKey), networkType
});

async function testnetAccount(wallet) {
  const account = await wallet.getAccount();
  if (account.networkType !== TESTNET) throw new Error("テストネットのアカウントではないため実行しませんでした");
  return account;
}

// アダプタの判定に頼らず、別に実装した処理で署名を確かめる。
async function inspect(expected, { payload, signerPublicKey }, account) {
  const result = await inspectSigned(expected, payload, account.publicKey);
  const ok = result.bodyMatches && result.signerMatches && result.signatureValid !== false && signerPublicKey === account.publicKey;
  return { ok, ...result };
}

const signTransaction = create => async wallet => {
  const account = await testnetAccount(wallet);
  const unsigned = create(account, "adapter check " + Date.now());
  return inspect(unsigned, await wallet.signTransaction(unsigned), account);
};

const tasks = {
  connect: () => check("接続", async wallet => summarizeAccount(await wallet.connect())),
  async read() {
    await check("アカウント", async wallet => summarizeAccount(await wallet.getAccount()));
    await check("ネットワーク", async wallet => ({ ok: true, ...await wallet.getNetwork() }));
  },
  transfer: () => check("転送に署名", signTransaction(createTransfer)),
  aggregate: () => check("アグリゲート v3 に署名", signTransaction(createAggregate)),
  data: () => check("データに署名", async wallet => {
    const account = await testnetAccount(wallet);
    const data = byId("data").value;
    const signed = await wallet.signData(data);
    return inspect(createDataTransfer(account, data), signed, account);
  })
};

async function detect() {
  byId("detect").disabled = true;
  byId("status").textContent = "ウォレットを検出しています…";
  wallets = await detectWallets();
  report.detected = wallets.map(wallet => wallet.type);
  byId("status").textContent = wallets.length ? "検出：" + wallets.map(({ type }) => names[type]).join("、") : "ウォレットが見つかりません";
  byId("wallet").replaceChildren(...wallets.map(({ type }) => new Option(names[type], type)));
  byId("choice").hidden = wallets.length < 2;
  for (const button of document.querySelectorAll("[data-run]")) button.disabled = !wallets.length;
  byId("detect").disabled = false;
  render();
}

// 署名中もボタンを無効にしない。続けて押すと BUSY になることを確かめられる。
for (const button of document.querySelectorAll("[data-run]")) button.onclick = () => tasks[button.dataset.run]();
byId("detect").onclick = detect;

byId("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(byId("output").value);
    byId("feedback").textContent = "コピーしました";
  } catch {
    byId("output").select();
    byId("feedback").textContent = "自動コピーできませんでした。選択したテキストをコピーしてください。";
  }
};

byId("download").onclick = () => {
  const url = URL.createObjectURL(new Blob([byId("output").value], { type: "application/json" }));
  Object.assign(document.createElement("a"), { href: url, download: "adapter-check.json" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

detect();
