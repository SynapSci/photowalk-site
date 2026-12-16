// Upload page (photowalk.synapsci.com/upload) and the same block on the home page. Edited by hand, like style.css.
// PHOTOWALK (address and public key) and exifDigits() are put in the page by scripts/build-website.mjs.
// How it works: migrations/036_device_uploads.sql
(() => {
  const { url, key } = window.PHOTOWALK;
  const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // same as upload_code_of() in the database
  const BUCKET = "device-uploads";
  const MAX_EDGE = 4096; // longest side, the same as the portfolio in the app
  const MAX_BYTES = 25 * 1024 * 1024;
  const CODE_MINUTES = 10; // an unused code is replaced after this time
  const RAW = /\.(dng|cr2|cr3|nef|nrw|arw|raf|orf|rw2|pef|srw|3fr|iiq)$/i;

  const $ = (id) => document.getElementById(id);
  const show = (id) => ["scan", "send", "open-app", "ended"].forEach((s) => ($(s).hidden = s !== id));
  const headers = { apikey: key, Authorization: `Bearer ${key}` };

  let secret = "";
  let code = "";
  let connected = false;
  let timer = 0;
  let codeUntil = 0;

  // ── Opened by a phone's own camera app: the code belongs to another screen ──
  const scanned = /^#([A-HJ-NP-Z2-9]{10})$/.exec(location.hash);
  if (scanned) {
    $("open-link").href = `photowalk://connect?code=${scanned[1]}`;
    show("open-app");
    return;
  }

  // ── Code ──
  async function newCode(saved) {
    secret = saved || [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)));
    code = [...hash.slice(0, 10)].map((b) => ALPHABET[b & 31]).join("");
    codeUntil = Date.now() + CODE_MINUTES * 60e3;
    try {
      sessionStorage.setItem("upload_secret", secret); // a reload keeps the connection
    } catch {}
    const qr = qrcode(0, "M");
    qr.addData(`https://photowalk.synapsci.com/upload#${code}`);
    qr.make();
    $("qr").innerHTML = qr.createSvgTag({ cellSize: 6, margin: 12, scalable: true });
    $("code").textContent = `${code.slice(0, 5)}-${code.slice(5)}`;
  }

  async function check() {
    clearTimeout(timer);
    let wait = 2500;
    try {
      const res = await fetch(`${url}/rest/v1/rpc/upload_device_status`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ p_secret: secret }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const [link] = await res.json();
      $("offline").hidden = true;
      if (link) {
        connected = true;
        wait = 20000;
        $("who").textContent = link.username;
        $("until").textContent = new Date(link.expires_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        show("send");
        next();
      } else if (connected) {
        end();
        return;
      } else if (Date.now() > codeUntil) {
        await newCode();
      }
    } catch {
      $("offline").hidden = false;
      wait = 6000;
    }
    if (!document.hidden) timer = setTimeout(check, wait);
  }

  function end() {
    connected = false;
    clearTimeout(timer);
    try {
      sessionStorage.removeItem("upload_secret");
    } catch {}
    show("ended");
  }

  // ── Photos ──
  const queue = [];
  let running = 0;
  let sent = 0;

  function add(files) {
    for (const file of files) {
      const row = document.createElement("li");
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = file.name;
      const state = document.createElement("span");
      state.className = "state";
      state.textContent = "Waiting";
      const bar = document.createElement("i");
      row.append(name, state, bar);
      $("files").prepend(row);
      queue.push({ file, row, state, bar });
    }
    next();
  }

  function next() {
    while (connected && running < 2 && queue.length) {
      const item = queue.shift();
      running++;
      send(item)
        .then(() => {
          item.row.className = "done";
          item.state.textContent = "Sent";
          $("sent").textContent = ++sent === 1 ? "1 photo is in the app" : `${sent} photos are in the app`;
        })
        .catch((e) => {
          item.row.className = "failed";
          item.state.textContent = e.message;
          if (e.retry) {
            const again = document.createElement("button");
            again.type = "button";
            again.textContent = "Try again";
            again.onclick = () => {
              item.row.remove();
              add([item.file]);
            };
            item.state.append(" ", again);
          }
        })
        .finally(() => {
          running--;
          next();
        });
    }
  }

  async function send({ file, state, bar }) {
    state.textContent = "Preparing";
    const head = new Uint8Array(await file.slice(0, 1024 * 1024).arrayBuffer());
    const taken = exifDigits(head);
    const { blob, type } = await prepare(file);
    const random = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => (b % 36).toString(36)).join("");
    const path = `${code}/${secret}_${taken}_${random}.${type === "image/heic" ? "heic" : "jpg"}`;

    await new Promise((resolve, reject) => {
      const fail = (message, retry) => reject(Object.assign(new Error(message), { retry }));
      const request = new XMLHttpRequest();
      request.open("POST", `${url}/storage/v1/object/${BUCKET}/${path}`);
      Object.entries(headers).forEach(([k, v]) => request.setRequestHeader(k, v));
      request.setRequestHeader("Content-Type", type);
      request.upload.onprogress = (e) => {
        const percent = Math.round((e.loaded / e.total) * 100);
        bar.style.width = `${percent}%`;
        state.textContent = `${percent}%`;
      };
      request.onerror = () => fail("No connection.", true);
      request.onload = () => {
        if (request.status < 300) return resolve();
        if (request.status === 413) return fail("This photo is too large.", false);
        // Refused by the database: the hour is over, or 100 photos are waiting
        if ([400, 401, 403].includes(request.status)) {
          check();
          return fail("Not accepted. The connection has ended, or 100 photos are already waiting in the app.", true);
        }
        fail("Could not be sent.", true);
      };
      request.send(blob);
    });
  }

  /** A JPEG of at most 4096 px. The new file has no GPS position. */
  async function prepare(file) {
    if (RAW.test(file.name)) throw new Error("RAW photos must be saved as JPEG first.");
    const image = new Image();
    const source = URL.createObjectURL(file);
    try {
      image.src = source;
      await image.decode();
      const scale = Math.min(1, MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff"; // behind transparent PNG files
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.92));
      canvas.width = canvas.height = 0; // gives the memory back
      if (!blob) throw new Error("empty");
      return { blob, type: "image/jpeg" };
    } catch {
      // iPhone photos on Windows or Android: this browser cannot read them, but the app can
      if (/\.hei[cf]$/i.test(file.name) || /hei[cf]/.test(file.type)) {
        if (file.size > MAX_BYTES) throw new Error("This photo is too large (25 MB at most).");
        return { blob: file, type: "image/heic" };
      }
      throw new Error("This file could not be read. Save it as JPEG first.");
    } finally {
      URL.revokeObjectURL(source);
    }
  }

  // ── Page ──
  const drop = $("drop");
  $("pick").onchange = (e) => {
    add([...e.target.files]);
    e.target.value = "";
  };
  ["dragover", "drop"].forEach((type) => document.addEventListener(type, (e) => e.preventDefault()));
  document.addEventListener("dragover", () => drop.classList.add("over"));
  ["dragleave", "drop"].forEach((type) => document.addEventListener(type, () => drop.classList.remove("over")));
  document.addEventListener("drop", (e) => {
    if (connected && e.dataTransfer) add([...e.dataTransfer.files]);
  });
  $("again").onclick = () => start();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && secret && $("ended").hidden) check();
  });
  window.addEventListener("beforeunload", (e) => {
    if (running || (connected && queue.length)) e.preventDefault();
  });

  async function start(saved) {
    await newCode(saved);
    show("scan");
    check();
  }
  let saved = "";
  try {
    saved = sessionStorage.getItem("upload_secret") || "";
  } catch {}
  const begin = () => start(/^[0-9a-f]{32}$/.test(saved) ? saved : "");
  // On the home page the block is at the bottom: nothing is asked from the server until a visitor gets there
  const block = document.getElementById("upload");
  if (!block || !window.IntersectionObserver) return void begin();
  new IntersectionObserver((entries, observer) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    observer.disconnect();
    begin();
  }, { rootMargin: "300px" }).observe(block);
})();
