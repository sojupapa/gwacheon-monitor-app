// 메모와 휴대폰 연결. 휴대폰 메모는 암호화해 공개 전달 서비스(ntfy.sh)로 보낸다.
// 열쇠는 QR 주소의 # 뒤에만 있어 전달 서비스는 내용을 읽을 수 없다.
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const un = s => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
export function newLink() {
  return { topic: `gm-${b64(crypto.getRandomValues(new Uint8Array(18)))}`, key: b64(crypto.getRandomValues(new Uint8Array(32))) };
}
const importKey = k => crypto.subtle.importKey("raw", un(k), "AES-GCM", false, ["encrypt", "decrypt"]);
export async function seal(text, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return `${b64(iv)}.${b64(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await importKey(key), new TextEncoder().encode(text)))}`;
}
export async function open(sealed, key) {
  const [iv, data] = sealed.split(".");
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: un(iv) }, await importKey(key), un(data)));
}
const HOST = "https://ntfy.sh/";
export async function send(link, text) {
  const res = await fetch(HOST + link.topic, { method: "POST", body: await seal(JSON.stringify({ text: text.slice(0, 200), at: Date.now() }), link.key) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}
// 마지막으로 받은 뒤의 메모를 가져온다. 전달 서비스는 약 12시간 보관한다.
export async function receive(link, since) {
  const res = await fetch(`${HOST}${link.topic}/json?poll=1&since=${encodeURIComponent(since || "12h")}`, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const out = []; let last = since;
  for (const line of (await res.text()).split("\n").filter(Boolean)) {
    try {
      const m = JSON.parse(line); if (m.event !== "message") continue;
      last = m.id;
      const v = JSON.parse(await open(m.message, link.key));
      if (typeof v.text === "string" && v.text.trim()) out.push({ id: `p${m.id}`, text: v.text.slice(0, 200), at: Number(v.at) || Date.now(), phone: true });
    } catch { /* 열쇠가 다른 메시지는 버린다 */ }
  }
  return { memos: out, last };
}
