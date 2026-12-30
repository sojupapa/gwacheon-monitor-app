// 사진 액자. 고른 사진은 이 기기 안(IndexedDB)에만 줄여서 저장한다.
let dbp;
const db = () => dbp ||= new Promise((ok, no) => { const r = indexedDB.open("gm-photos", 1); r.onupgradeneeded = () => r.result.createObjectStore("p", { keyPath: "id" }); r.onsuccess = () => ok(r.result); r.onerror = () => { dbp = null; no(r.error); }; });
const run = async (mode, f) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction("p", mode), q = f(t.objectStore("p")); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); }); };
export const keys = () => run("readonly", s => s.getAllKeys());
export const get = id => run("readonly", s => s.get(id));
export const remove = id => run("readwrite", s => s.delete(id));
export const clear = () => run("readwrite", s => s.clear());

// JPEG EXIF에서 찍은 날짜(DateTimeOriginal)를 찾는다. 없으면 파일 날짜를 쓴다.
export function exifDate(buf) {
  const text = new TextDecoder("latin1").decode(new Uint8Array(buf, 0, Math.min(buf.byteLength, 131072)));
  if (!text.includes("Exif")) return null;
  const all = [...text.matchAll(/((?:19|20)\d{2}):(\d{2}):(\d{2}) \d{2}:\d{2}:\d{2}/g)].map(m => m[1] + m[2] + m[3]);
  return all.sort()[0] || null; // 가장 이른 값이 촬영일
}
export async function add(file) {
  const day = exifDate(await file.slice(0, 131072).arrayBuffer()) || (() => { const d = new Date((file.lastModified || Date.now()) + 9 * 3600e3); return d.toISOString().slice(0, 10).replaceAll("-", ""); })();
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const k = Math.min(1, 1920 / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.85));
  await run("readwrite", s => s.put({ id: `${day}-${file.name}-${file.size}`, day, w: c.width, h: c.height, blob }));
}
// 지난해 오늘 사진을 네 장에 한 번꼴로 섞는다.
export function nextId(ids, last, today, turn, rnd = Math.random) {
  if (!ids.length) return null;
  const memory = ids.filter(i => i.slice(4, 8) === today.slice(4) && i.slice(0, 4) < today.slice(0, 4) && i !== last);
  if (memory.length && turn % 4 === 1) return memory[Math.floor(rnd() * memory.length)];
  const rest = ids.length > 1 ? ids.filter(i => i !== last) : ids;
  return rest[Math.floor(rnd() * rest.length)];
}
