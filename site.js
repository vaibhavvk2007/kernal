// Shared interactivity for every page
(function () {
  // Reading progress bar
  var bar = document.createElement("div");
  bar.className = "readbar";
  document.body.prepend(bar);
  function onScroll() {
    var h = document.documentElement.scrollHeight - window.innerHeight;
    bar.style.width = (h > 0 ? (window.scrollY / h) * 100 : 0) + "%";
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // Sections fade in as they appear
  var secs = document.querySelectorAll(".section");
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } });
    }, { threshold: 0.08 });
    secs.forEach(function (s) { s.classList.add("reveal"); io.observe(s); });
  }

  // Copy buttons on code blocks
  document.querySelectorAll("pre.code").forEach(function (pre) {
    var wrap = document.createElement("div");
    wrap.className = "codewrap";
    pre.parentNode.insertBefore(wrap, pre);
    wrap.appendChild(pre);
    var b = document.createElement("button");
    b.type = "button"; b.className = "mini copy"; b.textContent = "Copy";
    b.addEventListener("click", function () {
      var done = function () { b.textContent = "Copied"; setTimeout(function () { b.textContent = "Copy"; }, 1400); };
      if (navigator.clipboard) navigator.clipboard.writeText(pre.innerText).then(done, done); else done();
    });
    wrap.appendChild(b);
  });

  // Anatomy: life-cycle steps
  var steps = document.querySelectorAll(".flow .step[data-detail]");
  var out = document.getElementById("stepOut");
  steps.forEach(function (st, i) {
    st.addEventListener("click", function () {
      steps.forEach(function (x) { x.classList.remove("on"); });
      st.classList.add("on");
      out.innerHTML = "<h3>" + st.querySelector("b").textContent + "</h3><p>" + st.dataset.detail + "</p>" +
        '<div class="buttons"><button class="mini" type="button" id="stepPrev"' + (i === 0 ? " disabled" : "") + '>Previous step</button><button class="mini" type="button" id="stepNext"' + (i === steps.length - 1 ? " disabled" : "") + '>Next step</button></div>';
      document.getElementById("stepPrev").onclick = function () { steps[i - 1].click(); };
      document.getElementById("stepNext").onclick = function () { steps[i + 1].click(); };
    });
  });

  // Learn: layers
  var LAYERS = {
    apps: ["Applications", "Programs such as a browser or editor. They run in user mode, so they cannot touch hardware directly. They ask the layers below for help."],
    utils: ["System utilities", "Programs that do specialised jobs, such as ls, mkfs or lsmod. Utilities run once and exit. Daemons such as sshd and cron keep running in the background."],
    libs: ["System libraries", "Standard functions, such as the C library, that programs call. They turn requests into system calls, so applications can use the kernel without being in kernel mode."],
    kernel: ["Kernel and loaded modules", "The core of Linux. It manages processes, memory, files and devices in kernel mode. Loadable modules join this layer when loaded, so a buggy module can crash the whole system."],
    hw: ["Hardware", "CPU, memory, disks and devices. Only the kernel, through its drivers (often modules), talks to the hardware."]
  };
  var layerOut = document.getElementById("layerOut");
  document.querySelectorAll(".layer").forEach(function (b) {
    b.addEventListener("click", function () {
      document.querySelectorAll(".layer").forEach(function (x) { x.classList.remove("on"); });
      b.classList.add("on");
      var d = LAYERS[b.dataset.layer];
      layerOut.innerHTML = "<h3>" + d[0] + "</h3><p>" + d[1] + "</p>";
    });
  });

  // Compare: column highlight
  document.querySelectorAll("table.cmp").forEach(function (t) {
    t.querySelectorAll("thead th").forEach(function (th, idx) {
      if (idx === 0) return;
      th.style.cursor = "pointer";
      th.setAttribute("tabindex", "0");
      function pick() {
        var on = th.classList.contains("hl");
        t.querySelectorAll(".hl").forEach(function (c) { c.classList.remove("hl"); });
        if (on) return;
        t.querySelectorAll("tr").forEach(function (r) { if (r.children[idx]) r.children[idx].classList.add("hl"); });
      }
      th.addEventListener("click", pick);
      th.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
    });
  });

  // Compare: scenarios
  var SC = {
    usb: ["Plug in a new USB device", [["Monolithic kernel", "Needs the driver built in. You may have to rebuild the kernel and reboot."], ["Microkernel", "The driver runs as a user-space service, so it can be started easily."], ["Linux with modules", "The kernel loads the right module on demand (for example usbhid) with no reboot."]]],
    crash: ["A driver has a bug", [["Monolithic kernel", "The bug runs in kernel mode and can crash the whole system."], ["Microkernel", "The crash stays in the driver's own process and the system carries on."], ["Linux with modules", "The module runs in kernel mode, so an oops can still taint or crash the kernel. Try the buggy module in the lab."]]],
    boot: ["Boot from a disk", [["Monolithic kernel", "The disk driver is already built in, so booting just works."], ["Microkernel", "The disk service must be started early."], ["Linux with modules", "The root file system driver is built in, or placed in the initial RAM disk, because modules on the disk cannot be loaded before the disk is readable."]]],
    small: ["Save memory on a small device", [["Monolithic kernel", "Every built-in driver uses memory, whether it is needed or not."], ["Microkernel", "The kernel itself is small, but services use memory too."], ["Linux with modules", "Only the modules you load use memory, and you can unload them when finished."]]]
  };
  var scOut = document.getElementById("scenarioOut");
  document.querySelectorAll("[data-sc]").forEach(function (b) {
    b.addEventListener("click", function () {
      document.querySelectorAll("[data-sc]").forEach(function (x) { x.classList.remove("on"); });
      b.classList.add("on");
      var d = SC[b.dataset.sc];
      scOut.innerHTML = "<h3>" + d[0] + "</h3>" + d[1].map(function (r) { return "<p><b>" + r[0] + ":</b> " + r[1] + "</p>"; }).join("");
    });
  });
})();
