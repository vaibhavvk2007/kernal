// ---------- Kernel module simulation engine ----------
const KVER = "6.8.0-sim";

// Modules available in /lib/modules/<version>/
const CATALOG = {
  hello: { size: 16384, deps: [], license: "GPL", author: "Student", desc: "Prints a message when loaded and unloaded" },
  mychar: { size: 20480, deps: [], license: "GPL", author: "Student", desc: "Simple character device driver (/dev/mychar)" },
  fat: { size: 114688, deps: [], license: "GPL", author: "Kernel developers", desc: "FAT file system support" },
  vfat: { size: 24576, deps: ["fat"], license: "GPL", author: "Kernel developers", desc: "VFAT (long file names) support", symbol: "fat_add_entries" },
  hid: { size: 163840, deps: [], license: "GPL", author: "Kernel developers", desc: "Human Interface Device core" },
  usbhid: { size: 73728, deps: ["hid"], license: "GPL", author: "Kernel developers", desc: "USB keyboards and mice", symbol: "hid_input_report" },
  proprietary_gpu: { size: 2097152, deps: [], license: "Proprietary", author: "Some vendor", desc: "Closed-source graphics driver" },
  buggy: { size: 16384, deps: [], license: "GPL", author: "Student", desc: "Faulty demo: dereferences a NULL pointer", bug: true },
};

const DEV_BASE = ["null", "zero", "tty"];

function boot() {
  const k = { uptime: 1.5, log: [], loaded: {}, order: [], handles: {}, buffer: "", taint: new Set(), events: new Set() };
  printk(k, `Linux version ${KVER} (simulated)`);
  printk(k, "Kernel ready. Loadable modules are in /lib/modules/" + KVER);
  return k;
}

function printk(k, msg) {
  k.uptime += 0.2 + Math.random() * 2.5;
  k.log.push(`[${k.uptime.toFixed(6).padStart(12)}] ${msg}`);
}

const norm = (n) => n.replace(/^.*\//, "").replace(/\.ko$/, "");

// Who is using a module: loaded modules that depend on it, plus open handles
function usedBy(k, name) {
  const deps = k.order.filter((m) => CATALOG[m].deps.includes(name));
  return { deps, count: deps.length + (k.handles[name] || 0) };
}

function loadModule(k, name) {
  const m = CATALOG[name];
  if (m.bug) {
    printk(k, "BUG: kernel NULL pointer dereference, address: 0000000000000008");
    printk(k, "#PF: supervisor read access in kernel mode");
    printk(k, "Oops: 0000 [#1] SMP");
    printk(k, "RIP: 0010:buggy_init+0x12/0x30 [buggy]");
    k.taint.add("D");
    k.events.add("taint");
    return "oops";
  }
  k.loaded[name] = true;
  k.order.push(name);
  k.handles[name] = 0;
  if (name === "hello") printk(k, "hello: Hello, kernel!");
  else if (name === "mychar") printk(k, "mychar: registered with major number 240");
  else printk(k, `${name}: module initialised`);
  if (m.license !== "GPL") {
    printk(k, `${name}: module license '${m.license}' taints kernel.`);
    printk(k, "Disabling lock debugging due to kernel taint");
    k.taint.add("P");
    k.events.add("taint");
  }
  return "ok";
}

function unloadModule(k, name) {
  if (name === "hello") printk(k, "hello: Goodbye, kernel!");
  else if (name === "mychar") {
    printk(k, "mychar: unregistered, /dev/mychar removed");
    k.buffer = "";
  } else printk(k, `${name}: module unloaded`);
  delete k.loaded[name];
  delete k.handles[name];
  k.order = k.order.filter((m) => m !== name);
}

function devNodes(k) {
  return [...DEV_BASE, ...(k.loaded.mychar ? ["mychar"] : [])];
}

const L = (t, s) => ({ t, s });

function helpText() {
  return [
    L("out", "Module commands:"),
    L("out", "  lsmod                 list loaded modules (Module, Size, Used by)"),
    L("out", "  insmod <name>.ko      insert one module (does NOT resolve dependencies)"),
    L("out", "  modprobe <name>       insert a module and its dependencies"),
    L("out", "  modprobe -r <name>    remove a module and its unused dependencies"),
    L("out", "  rmmod <name>          remove a module (fails if in use)"),
    L("out", "  modinfo <name>        show information about a module"),
    L("out", "  dmesg                 show the kernel log (printk output)"),
    L("out", "Other commands:"),
    L("out", "  ls /lib/modules/" + KVER + "    list available .ko files"),
    L("out", "  ls /dev               list device files"),
    L("out", "  echo text > /dev/mychar   write to the char device"),
    L("out", "  cat /dev/mychar           read from the char device"),
    L("out", "  openfile /dev/mychar      (simulator) keep the device open, like a running program"),
    L("out", "  closefile /dev/mychar     (simulator) close it again"),
    L("out", "  uname -r, clear, reboot"),
  ];
}

function run(k, line) {
  const out = [];
  const text = line.trim();
  if (!text) return { lines: out };
  let m;

  // echo text > /dev/x
  if ((m = text.match(/^echo\s+(.*?)\s*>\s*(\/dev\/\S+)$/))) {
    const node = m[2].replace("/dev/", "");
    if (!devNodes(k).includes(node)) return { lines: [L("err", `bash: ${m[2]}: No such file or directory`)] };
    if (node === "mychar") {
      const data = m[1].replace(/^(["'])(.*)\1$/, "$2");
      k.buffer = data;
      printk(k, "mychar: device opened");
      printk(k, `mychar: received ${data.length + 1} bytes from user`);
      printk(k, "mychar: device closed");
      k.events.add("write");
    }
    return { lines: out };
  }

  const [cmd, ...args] = text.split(/\s+/);

  switch (cmd) {
    case "help":
      return { lines: helpText() };
    case "clear":
      return { lines: out, clear: true };
    case "reboot":
      return { lines: [L("note", "Rebooting... all modules unloaded, kernel log cleared.")], reboot: true };
    case "uname":
      return { lines: [L("out", args[0] === "-r" ? KVER : "Linux")] };

    case "lsmod": {
      k.events.add("lsmod");
      out.push(L("out", "Module                  Size  Used by"));
      [...k.order].reverse().forEach((n) => {
        const u = usedBy(k, n);
        out.push(L("out", n.padEnd(20) + String(CATALOG[n].size).padStart(8) + "  " + u.count + (u.deps.length ? " " + u.deps.join(",") : "")));
      });
      return { lines: out };
    }

    case "dmesg":
      k.events.add("dmesg");
      return { lines: k.log.map((s) => L("log", s)) };

    case "ls": {
      const p = args[0] || "";
      if (p === "/dev") return { lines: [L("out", devNodes(k).join("  "))] };
      if (p.startsWith("/lib/modules") || p === "modules")
        return { lines: [L("out", Object.keys(CATALOG).map((n) => n + ".ko").join("  "))] };
      return { lines: [L("err", `ls: cannot access '${p}': try /dev or /lib/modules/${KVER}`)] };
    }

    case "modinfo": {
      const n = norm(args[0] || "");
      const mod = CATALOG[n];
      if (!mod) return { lines: [L("err", `modinfo: ERROR: Module ${n || "?"} not found.`)] };
      return {
        lines: [
          L("out", `filename:       /lib/modules/${KVER}/${n}.ko`),
          L("out", `license:        ${mod.license}`),
          L("out", `description:    ${mod.desc}`),
          L("out", `author:         ${mod.author}`),
          L("out", `depends:        ${mod.deps.join(",")}`),
          L("out", `name:           ${n}`),
          L("out", `vermagic:       ${KVER} SMP mod_unload`),
        ],
      };
    }

    case "insmod": {
      if (!args[0]) return { lines: [L("err", "insmod: ERROR: missing filename.")] };
      const n = norm(args[0]);
      const mod = CATALOG[n];
      const file = n + ".ko";
      if (!mod) return { lines: [L("err", `insmod: ERROR: could not load module ${file}: No such file or directory`)] };
      if (k.loaded[n]) return { lines: [L("err", `insmod: ERROR: could not insert module ${file}: File exists`)] };
      if (mod.deps.some((d) => !k.loaded[d])) {
        printk(k, `${n}: Unknown symbol ${mod.symbol} (err -2)`);
        k.events.add("unknown_symbol");
        return { lines: [L("err", `insmod: ERROR: could not insert module ${file}: Unknown symbol in module`), L("note", "Hint: run dmesg, then load the dependency first or use modprobe.")] };
      }
      const r = loadModule(k, n);
      if (r === "oops") return { lines: [L("err", "Killed"), L("note", "The kernel hit an oops while running the module's init code. Run dmesg. A real system may need a reboot.")] };
      k.events.add("insmod_" + n);
      return { lines: out };
    }

    case "modprobe": {
      const remove = args[0] === "-r";
      const n = norm(args[remove ? 1 : 0] || "");
      const mod = CATALOG[n];
      if (!mod) return { lines: [L("err", `modprobe: FATAL: Module ${n || "?"} not found in directory /lib/modules/${KVER}`)] };
      if (remove) {
        if (!k.loaded[n]) return { lines: [L("err", `modprobe: FATAL: Module ${n} is not currently loaded`)] };
        if (usedBy(k, n).count > 0) return { lines: [L("err", `modprobe: FATAL: Module ${n} is in use.`)] };
        const removed = [n];
        unloadModule(k, n);
        [...mod.deps].reverse().forEach((d) => {
          if (k.loaded[d] && usedBy(k, d).count === 0) {
            unloadModule(k, d);
            removed.push(d);
          }
        });
        if (removed.length > 1) k.events.add("modprobe_r");
        return { lines: [L("note", "[sim] removed: " + removed.join(", "))] };
      }
      if (k.loaded[n]) return { lines: out };
      const loaded = [];
      for (const d of mod.deps) {
        if (!k.loaded[d]) {
          loadModule(k, d);
          loaded.push(d);
        }
      }
      const r = loadModule(k, n);
      if (r === "oops") return { lines: [L("err", "Killed"), L("note", "The kernel hit an oops. Run dmesg.")] };
      loaded.push(n);
      if (loaded.length > 1) k.events.add("modprobe_deps");
      return { lines: [L("note", "[sim] loaded: " + loaded.join(", "))] };
    }

    case "rmmod": {
      const n = norm(args[0] || "");
      if (!n) return { lines: [L("err", "rmmod: ERROR: missing module name.")] };
      if (!k.loaded[n]) return { lines: [L("err", `rmmod: ERROR: Module ${n} is not currently loaded`)] };
      const u = usedBy(k, n);
      if (u.count > 0) {
        if (u.deps.length) {
          k.events.add("rmmod_dep");
          return { lines: [L("err", `rmmod: ERROR: Module ${n} is in use by: ${u.deps.join(" ")}`)] };
        }
        k.events.add("rmmod_handle");
        return { lines: [L("err", `rmmod: ERROR: Module ${n} is in use`), L("note", "A program still has the device open, so the reference count is not zero.")] };
      }
      unloadModule(k, n);
      return { lines: out };
    }

    case "cat": {
      if (args[0] !== "/dev/mychar") {
        const node = (args[0] || "").replace("/dev/", "");
        if (args[0] && args[0].startsWith("/dev/") && !devNodes(k).includes(node)) return { lines: [L("err", `cat: ${args[0]}: No such file or directory`)] };
        return { lines: [L("err", "cat: only /dev/mychar is available in this simulator")] };
      }
      if (!k.loaded.mychar) return { lines: [L("err", "cat: /dev/mychar: No such file or directory")] };
      printk(k, "mychar: device opened");
      if (k.buffer) printk(k, `mychar: sent ${k.buffer.length + 1} bytes to user`);
      printk(k, "mychar: device closed");
      k.events.add("read");
      return { lines: k.buffer ? [L("out", k.buffer)] : out };
    }

    case "openfile":
    case "closefile": {
      if (args[0] !== "/dev/mychar" || !k.loaded.mychar) return { lines: [L("err", `${cmd}: ${args[0] || "?"}: No such file or directory`)] };
      if (cmd === "openfile") {
        k.handles.mychar++;
        printk(k, "mychar: device opened");
        return { lines: [L("note", `[sim] a program now holds /dev/mychar open (open handles: ${k.handles.mychar})`)] };
      }
      if (k.handles.mychar === 0) return { lines: [L("err", "closefile: no open handle to close")] };
      k.handles.mychar--;
      printk(k, "mychar: device closed");
      return { lines: [L("note", `[sim] handle closed (open handles: ${k.handles.mychar})`)] };
    }

    default:
      return { lines: [L("err", `bash: ${cmd}: command not found (try help)`)] };
  }
}

const MISSIONS = [
  { id: "m1", text: "Load the hello module with insmod, then read its message with dmesg", hint: "Type insmod hello.ko, then dmesg. Look for \"Hello, kernel!\".", demo: ["reboot", "insmod hello.ko", "dmesg"], done: (e) => e.has("insmod_hello") && e.has("dmesg") },
  { id: "m2", text: "Run insmod vfat and find out why it fails", hint: "vfat needs fat. insmod does not load dependencies, so it fails with an unknown symbol.", demo: ["reboot", "insmod vfat.ko", "dmesg"], done: (e) => e.has("unknown_symbol") },
  { id: "m3", text: "Load vfat with modprobe so its dependency fat is loaded automatically", hint: "Use modprobe vfat on a fresh kernel (press Reboot first). Then run lsmod.", demo: ["reboot", "modprobe vfat", "lsmod"], done: (e) => e.has("modprobe_deps") },
  { id: "m4", text: "Try rmmod fat while vfat is loaded", hint: "Load vfat with modprobe, then run rmmod fat. Its Used by count is above zero.", demo: ["reboot", "modprobe vfat", "rmmod fat"], done: (e) => e.has("rmmod_dep") },
  { id: "m5", text: "Load mychar, write with echo hi > /dev/mychar, then read it with cat /dev/mychar", hint: "modprobe mychar, then echo hi > /dev/mychar, then cat /dev/mychar.", demo: ["reboot", "modprobe mychar", "echo hi > /dev/mychar", "cat /dev/mychar"], done: (e) => e.has("write") && e.has("read") },
  { id: "m6", text: "Run openfile /dev/mychar, then try rmmod mychar", hint: "openfile pretends a program holds the device open, so the reference count stays above zero.", demo: ["reboot", "modprobe mychar", "openfile /dev/mychar", "rmmod mychar"], done: (e) => e.has("rmmod_handle") },
  { id: "m7", text: "Remove vfat with modprobe -r vfat and watch fat leave too", hint: "Load vfat with modprobe first. modprobe -r removes dependencies nothing else uses.", demo: ["reboot", "modprobe vfat", "modprobe -r vfat", "lsmod"], done: (e) => e.has("modprobe_r") },
  { id: "m8", text: "Load buggy or proprietary_gpu and watch the kernel taint flag", hint: "Try modprobe proprietary_gpu, then look at the Kernel state badge and dmesg.", demo: ["reboot", "modprobe proprietary_gpu", "dmesg"], done: (e) => e.has("taint") },
];

// ---------- User interface ----------
if (typeof document !== "undefined" && document.getElementById("cmd")) {
  const $ = (id) => document.getElementById(id);
  let k = boot();
  const history = [];
  let hpos = 0;
  const completed = new Set();
  const hintsOpen = new Set();
  let busy = false;
  let booted = false;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function toast(msg) {
    let t = document.getElementById("toast");
    if (!t) { t = document.createElement("div"); t.id = "toast"; t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove("show"), 3200);
  }

  async function runDemo(id) {
    if (busy) return;
    const m = MISSIONS.find((x) => x.id === id);
    busy = true; renderAll();
    for (const c of m.demo) { exec(c); await sleep(750); }
    busy = false; renderAll();
  }

  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  function addLine(cls, text) {
    const div = document.createElement("div");
    div.className = "t-" + cls;
    div.innerHTML = esc(text);
    $("termOut").appendChild(div);
  }

  function renderAll() {
    // Status
    const flags = [...k.taint].join("");
    $("taint").textContent = flags ? "Tainted: " + flags : "Clean";
    $("taint").className = "badge " + (flags ? "hungry" : "eating");
    $("uptime").textContent = k.uptime.toFixed(1) + " s";

    // Loaded modules (lsmod style)
    $("loadedBody").innerHTML = k.order.length
      ? [...k.order].reverse().map((n) => {
          const u = usedBy(k, n);
          return `<tr><td>${n}</td><td>${CATALOG[n].size}</td><td>${u.count}${u.deps.length ? " (" + u.deps.join(", ") + ")" : ""}</td></tr>`;
        }).join("")
      : `<tr><td colspan="3" class="muted">No modules loaded</td></tr>`;

    // Memory bar
    const cap = 4 * 1024 * 1024;
    const used = k.order.reduce((s, n) => s + CATALOG[n].size, 0);
    $("memBar").innerHTML = k.order.map((n, i) => `<span title="${n}: ${CATALOG[n].size} bytes" style="width:${(CATALOG[n].size / cap) * 100}%;background:hsl(215 45% ${30 + (i % 4) * 8}%)"></span>`).join("");
    $("memText").textContent = `${(used / 1024).toFixed(0)} KB of module memory in use (bar shows ${(cap / 1024 / 1024).toFixed(0)} MB)`;

    // Available modules
    $("availBody").innerHTML = Object.keys(CATALOG).map((n) => {
      const mod = CATALOG[n];
      const on = !!k.loaded[n];
      return `<tr>
        <td><b>${n}</b></td><td>${mod.deps.join(", ") || "-"}</td><td>${mod.license}</td>
        <td><span class="badge ${on ? "eating" : "thinking"}">${on ? "loaded" : "not loaded"}</span></td>
        <td class="acts"><button class="mini" data-cmd="insmod ${n}.ko">insmod</button> <button class="mini" data-cmd="modprobe ${n}">modprobe</button> <button class="mini" data-cmd="rmmod ${n}">rmmod</button></td></tr>`;
    }).join("");

    // Kernel log
    $("klog").innerHTML = k.log.slice(-40).map((s) => `<li>${esc(s)}</li>`).join("");
    $("klog").scrollTop = $("klog").scrollHeight;

    // Kernel map
    $("kchips").innerHTML = `<span class="chip2 core">core kernel</span>` + k.order.map((n) => {
      const d = CATALOG[n].deps;
      return `<span class="chip2 mod" title="${d.length ? "needs " + d.join(", ") : "no dependencies"}">${n}${d.length ? " ← " + d.join(",") : ""}</span>`;
    }).join("");
    const opens = k.handles.mychar || 0;
    $("uchips").innerHTML = `<span class="chip2 ghost">shell</span>` + (opens ? `<span class="chip2 prog">program × ${opens} → /dev/mychar</span>` : "");

    // Missions
    MISSIONS.forEach((c) => {
      if (!completed.has(c.id) && c.done(k.events)) {
        completed.add(c.id);
        if (booted) toast("Mission complete: " + c.text);
      }
    });
    const done = completed.size;
    $("missions").innerHTML = MISSIONS.map((c) => {
      const ok = completed.has(c.id);
      return `<li class="${ok ? "ok" : ""}"><span class="tick">${ok ? "✓" : "○"}</span><span class="mtext">${esc(c.text)}</span>
        <span class="macts"><button class="mini" type="button" data-hint="${c.id}">Hint</button><button class="mini" type="button" data-demo="${c.id}"${busy ? " disabled" : ""}>Show me</button></span>
        <div class="hint" ${hintsOpen.has(c.id) ? "" : "hidden"}>${esc(c.hint)}</div></li>`;
    }).join("");
    $("progress").textContent = `${done} of ${MISSIONS.length} done`;
    $("pfill").style.width = (done / MISSIONS.length * 100) + "%";
    $("allDone").hidden = done !== MISSIONS.length;
  }

  function exec(line) {
    addLine("cmd", "root@sim:~# " + line);
    const r = run(k, line);
    if (r.clear) $("termOut").innerHTML = "";
    if (r.reboot) {
      k = boot();
      $("termOut").innerHTML = "";
    }
    r.lines.forEach((l) => addLine(l.t, l.s));
    $("term").scrollTop = $("term").scrollHeight;
    renderAll();
  }

  $("cmd").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const v = $("cmd").value;
      if (v.trim()) { history.push(v); hpos = history.length; }
      $("cmd").value = "";
      exec(v);
    } else if (e.key === "ArrowUp" && hpos > 0) {
      $("cmd").value = history[--hpos];
      e.preventDefault();
    } else if (e.key === "ArrowDown") {
      hpos = Math.min(history.length, hpos + 1);
      $("cmd").value = history[hpos] || "";
      e.preventDefault();
    }
  });

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cmd]");
    if (b) { if (!busy) exec(b.dataset.cmd); return; }
    const h = e.target.closest("[data-hint]");
    if (h) { const id = h.dataset.hint; hintsOpen.has(id) ? hintsOpen.delete(id) : hintsOpen.add(id); renderAll(); return; }
    const d = e.target.closest("[data-demo]");
    if (d) runDemo(d.dataset.demo);
    if (e.target.id === "resetMissions") { completed.clear(); hintsOpen.clear(); k.events.clear(); renderAll(); }
  });

  // Tab completion for commands and module names
  const WORDS = ["lsmod", "insmod", "rmmod", "modprobe", "modprobe -r", "modinfo", "dmesg", "help", "clear", "reboot", "uname -r", "openfile /dev/mychar", "closefile /dev/mychar", "cat /dev/mychar", "ls /dev", "ls /lib/modules/" + KVER];
  $("cmd").addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    e.preventDefault();
    const v = $("cmd").value;
    const parts = v.split(/\s+/);
    const last = parts[parts.length - 1];
    const pool = parts.length === 1 ? WORDS : Object.keys(CATALOG).map((n) => n);
    const hits = pool.filter((w) => w.startsWith(last) && w !== last);
    if (hits.length === 1) { parts[parts.length - 1] = hits[0]; $("cmd").value = parts.join(" ") + (parts.length === 1 && !hits[0].includes(" ") ? " " : ""); }
    else if (hits.length > 1) {
      let p = hits[0];
      hits.forEach((h) => { while (!h.startsWith(p)) p = p.slice(0, -1); });
      if (p.length > last.length) { parts[parts.length - 1] = p; $("cmd").value = parts.join(" "); }
      else addLine("note", hits.join("   "));
    }
  });
  $("term").addEventListener("click", () => $("cmd").focus());

  addLine("note", "Linux Kernel Module Lab. Type help to see the commands, press Tab to autocomplete, or use the buttons below.");
  renderAll();
  booted = true;
}

if (typeof module !== "undefined") module.exports = { boot, run, CATALOG, MISSIONS, usedBy };
