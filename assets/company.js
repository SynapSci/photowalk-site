// Company plan page (company.html): sign in with the PhotoWalk account (email + password, the same as in the app),
// pick the clubs you own, then company-checkout sends you to Stripe Checkout. ?done=1 / ?cancelled=1 after Stripe.
// Owners and admins of a running plan get the pages of company-admin.js (people, invitations, code, limit).
// The session lives in sessionStorage only (gone when the tab closes). Built by scripts/build-website.mjs.
(function () {
  "use strict";
  var cfg = window.PHOTOWALK || {};
  var price = window.PHOTOWALK_COMPANY || { perMemberCents: 100, minCents: 19900, yearlyDiscount: 2 / 12 };
  var KEY = "photowalk.company.session";
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var session = null;
  var clubs = [];
  var companies = [];
  var admins = {};

  function money(cents) {
    var v = cents / 100;
    return "$" + (v % 1 === 0 ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  }
  var minSeats = Math.ceil(price.minCents / price.perMemberCents);
  function unit(interval) { return interval === "year" ? Math.round(price.perMemberCents * 12 * (1 - price.yearlyDiscount)) : price.perMemberCents; }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") node.textContent = attrs[k];
      else if (k.slice(0, 2) === "on") node.addEventListener(k.slice(2), attrs[k]);
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) node.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return node;
  }

  function show(id) {
    ["signin", "buy", "thanks"].forEach(function (s) { $(s).hidden = s !== id; });
    showAbout(id === "signin");
  }

  // The text that sells the plan: not for people who already have one
  function showAbout(on) { if ($("about")) $("about").hidden = !on; }

  function setError(id, text) {
    var box = $(id);
    box.textContent = text || "";
    box.hidden = !text;
  }

  // ── Session ─────────────────────────────────────────
  function load() {
    try {
      var s = JSON.parse(sessionStorage.getItem(KEY) || "null");
      if (s && s.access_token && s.expires_at * 1000 > Date.now() + 60000) return s;
    } catch (e) { /* ignore */ }
    return null;
  }

  function save(s) {
    session = s;
    if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
    else sessionStorage.removeItem(KEY);
  }

  function authHeaders() {
    return { apikey: cfg.key, Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" };
  }

  function call(path, body, prefer) {
    var headers = authHeaders();
    if (prefer) headers.Prefer = prefer;
    return fetch(cfg.url + path, { method: "POST", headers: headers, body: JSON.stringify(body || {}) }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (r.status === 401) { save(null); show("signin"); throw new Error("Please sign in again."); }
        if (!r.ok) throw new Error(data.error || data.message || "Something went wrong (" + r.status + ").");
        return data;
      });
    });
  }
  function rpc(name, body) { return call("/rest/v1/rpc/" + name, body); }

  function signIn(e) {
    e.preventDefault();
    setError("signin-error", "");
    var btn = $("signin-btn");
    btn.disabled = true;
    fetch(cfg.url + "/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: { apikey: cfg.key, "Content-Type": "application/json" },
      body: JSON.stringify({ email: $("email").value.trim(), password: $("password").value }),
    })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (res) {
        if (!res.ok || !res.d.access_token) throw new Error(res.d.error_description || res.d.msg || "Wrong email or password.");
        save({ access_token: res.d.access_token, expires_at: res.d.expires_at || Math.floor(Date.now() / 1000) + (res.d.expires_in || 3600), email: res.d.user && res.d.user.email });
        $("password").value = "";
        return start();
      })
      .catch(function (err) { setError("signin-error", err.message); })
      .then(function () { btn.disabled = false; });
  }

  function signOut() {
    save(null);
    show("signin");
  }

  var admin = window.CompanyAdmin({ el: el, rpc: rpc, call: call, money: money, unit: unit, minSeats: minSeats });

  // ── Buy form ────────────────────────────────────────
  function selectedIds() {
    return Array.prototype.map.call(document.querySelectorAll("#clubs input:checked"), function (i) { return i.value; });
  }

  var quoteTimer = null;
  function quote() {
    clearTimeout(quoteTimer);
    quoteTimer = setTimeout(function () {
      var ids = selectedIds();
      var p = ids.length ? rpc("owned_clubs_member_count", { p_team_ids: ids }) : Promise.resolve(0);
      p.then(function (members) { renderQuote(Number(members) || 0); }).catch(function () { renderQuote(0); });
    }, 150);
  }

  function renderQuote(members) {
    var interval = document.querySelector('input[name="interval"]:checked').value;
    var seats = Math.max(members, minSeats);
    var total = seats * unit(interval);
    $("quote").textContent =
      members + (members === 1 ? " member" : " members") + " in the selected clubs. You pay for " + seats + " seats" +
      (seats > members ? " (the minimum)" : "") + ": " + money(total) + (interval === "year" ? " a year" : " a month") +
      ", plus VAT where it applies.";
  }

  function renderClubs() {
    var list = $("clubs");
    list.textContent = "";
    var free = clubs.filter(function (c) { return !c.company_id; });
    if (!clubs.length) {
      list.appendChild(el("p", { class: "meta", text: "You don't own a club yet. Create one in the app first (Clubs → Create club), then come back. You can also add clubs after paying." }));
    }
    clubs.forEach(function (c) {
      var taken = !!c.company_id;
      var input = el("input", { type: "checkbox", value: c.team_id, onchange: quote });
      if (taken) input.disabled = true;
      else if (free.length === 1) input.checked = true;
      list.appendChild(el("label", { class: "check" + (taken ? " muted" : "") }, [
        input,
        el("span", {}, [
          el("strong", { text: c.name }),
          el("small", { text: c.member_count + (c.member_count === 1 ? " member" : " members") + (taken ? " · already in " + c.company_name : "") }),
        ]),
      ]));
    });
    quote();
  }

  function renderCompanies() {
    var box = $("companies");
    box.textContent = "";
    var shown = companies.filter(function (c) { return c.status !== "pending"; });
    box.hidden = !shown.length;
    // Who already has a plan sees it first; another one is a rare case
    $("new-plan").open = !shown.length;
    if (!shown.length) return;
    box.appendChild(el("h2", { text: "Your company plans" }));
    var labels = { active: "Active", past_due: "Payment failed: Stripe is retrying", cancelled: "Cancelled" };
    shown.forEach(function (c) {
      var inIds = (c.clubs || []).map(function (x) { return x.team_id; });
      var rows = (c.clubs || []).map(function (x) {
        return el("li", {}, [
          x.name + " ",
          c.is_owner && c.status !== "cancelled" ? el("button", { type: "button", class: "link", text: "Remove", onclick: function () { change("company_remove_club", c.id, x.team_id); } }) : null,
        ]);
      });
      var addable = c.is_owner && c.status !== "cancelled" ? clubs.filter(function (x) { return !x.company_id && inIds.indexOf(x.team_id) < 0; }) : [];
      addable.forEach(function (x) {
        rows.push(el("li", { class: "muted" }, [
          x.name + " ",
          el("button", { type: "button", class: "link", text: "Add to this plan", onclick: function () { if (confirm("Add " + x.name + "?\n\nClubs in a company plan are hidden: only their members can find them.")) change("company_add_club", c.id, x.team_id); } }),
        ]));
      });
      var head = [
        el("h3", { text: c.name }),
        el("p", { class: "meta", text: (labels[c.status] || c.status) + " · " + (c.interval === "year" ? "yearly" : "monthly") +
          " · " + c.member_count + " members, billed for " + (c.billed_seats || minSeats) + " seats" +
          (c.current_period_end ? " · renews " + new Date(c.current_period_end).toLocaleDateString() : "") }),
      ];
      var clubsAndAdmins = el("div", {}, [
        el("h4", { text: "Clubs" }),
        rows.length ? el("ul", {}, rows) : el("p", { class: "meta", text: "No clubs yet." }),
        c.is_owner && c.status !== "cancelled" ? newClubForm(c) : null,
        renderAdmins(c),
        el("p", { class: "meta", text: "Seats follow your member count once a day. Invoices, card and cancelling: see the email from Stripe or contact support." }),
      ]);
      if (c.status === "cancelled") return box.appendChild(el("div", { class: "card" }, head.concat([clubsAndAdmins])));
      head.forEach(function (n) { box.appendChild(n); });
      box.appendChild(admin(c, clubsAndAdmins));
    });
  }

  // A new club goes into the plan at once, so it is never open to others (the same steps as in the app)
  function newClubForm(c) {
    var input = el("input", { type: "text", maxlength: "80", autocomplete: "off", placeholder: "Name of the club", "aria-label": "Name of the new club", required: "required" });
    var error = el("p", { class: "error", role: "alert", hidden: "hidden" });
    var btn = el("button", { type: "submit", class: "btn btn-primary", text: "Create club" });
    var form = el("form", { class: "add-admin add-club" }, [el("label", { class: "field" }, ["Create a club for your people (only they can find it)", input]), error, el("div", {}, [btn])]);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = input.value.trim();
      if (!name) return;
      error.hidden = true;
      btn.disabled = true;
      var made = null;
      var me = JSON.parse(atob(session.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub;
      call("/rest/v1/teams", { name: name, kind: "company", visibility: "invite", created_by: me }, "return=representation")
        .then(function (rows) { made = rows[0]; return call("/rest/v1/team_members", { team_id: made.id, user_id: me, role: "owner" }); })
        .then(function () { return rpc("company_add_club", { p_company_id: c.id, p_team_id: made.id }); })
        .then(refresh)
        .catch(function (err) {
          if (made) return refresh().then(function () { alert("The club was created, but is not in the plan yet: " + err.message); });
          error.textContent = err.message;
          error.hidden = false;
          btn.disabled = false;
        });
    });
    return form;
  }

  // Admins: they can see the plan, its clubs and its bill; only the owner adds or removes them
  function renderAdmins(c) {
    var list = admins[c.id] || [];
    var rows = list.map(function (a) {
      return el("li", {}, [
        a.username + (a.is_owner ? " (owner)" : " "),
        c.is_owner && !a.is_owner ? el("button", { type: "button", class: "link", text: "Remove", onclick: function () { removeAdmin(c.id, a); } }) : null,
      ]);
    });
    var box = el("div", { class: "admins" }, [
      el("h4", { text: "Admins" }),
      el("p", { class: "meta", text: "Admins can see this plan and its bill, invite, approve and remove people, and get Plus while the plan is active. Only the owner changes clubs, admins, the code and the limit." }),
      rows.length ? el("ul", {}, rows) : null,
    ]);
    if (c.is_owner) {
      var input = el("input", { type: "text", maxlength: "120", autocomplete: "off", placeholder: "PhotoWalk username or email", "aria-label": "Username or email of the new admin" });
      var error = el("p", { class: "error", role: "alert", hidden: "hidden" });
      var btn = el("button", { type: "submit", class: "btn btn-primary", text: "Add admin" });
      var form = el("form", { class: "add-admin" }, [el("label", { class: "field" }, ["Add an admin", input]), error, el("div", {}, [btn])]);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        error.hidden = true;
        btn.disabled = true;
        rpc("company_add_admin", { p_company_id: c.id, p_login: input.value })
          .then(refresh)
          .catch(function (err) {
            error.textContent = err.message;
            error.hidden = false;
            btn.disabled = false;
          });
      });
      box.appendChild(form);
    }
    return box;
  }

  function removeAdmin(companyId, a) {
    if (!confirm("Remove " + a.username + " as admin? They can no longer see this company plan.")) return;
    rpc("company_set_admin", { p_company_id: companyId, p_user_id: a.user_id, p_is_admin: false })
      .then(refresh)
      .catch(function (err) { alert(err.message); });
  }

  function change(fn, companyId, teamId) {
    rpc(fn, { p_company_id: companyId, p_team_id: teamId })
      .then(refresh)
      .catch(function (err) { alert(err.message); });
  }

  function refresh() {
    return Promise.all([rpc("my_owned_clubs"), rpc("my_companies")]).then(function (res) {
      clubs = res[0] || [];
      companies = res[1] || [];
      var shown = companies.filter(function (c) { return c.status !== "pending"; });
      return Promise.all(shown.map(function (c) {
        return rpc("company_admin_list", { p_company_id: c.id }).catch(function () { return []; });
      })).then(function (lists) {
        admins = {};
        shown.forEach(function (c, i) { admins[c.id] = lists[i] || []; });
        renderClubs();
        renderCompanies();
        showAbout(!shown.length);
      });
    });
  }

  function buy(e) {
    e.preventDefault();
    setError("buy-error", "");
    var btn = $("buy-btn");
    btn.disabled = true;
    btn.textContent = "Opening Stripe…";
    call("/functions/v1/company-checkout", {
      companyName: $("company").value.trim(),
      billingEmail: $("billing").value.trim(),
      interval: document.querySelector('input[name="interval"]:checked').value,
      teamIds: selectedIds(),
    })
      .then(function (d) {
        if (!d.url) throw new Error("Could not start the payment.");
        location.href = d.url;
      })
      .catch(function (err) {
        setError("buy-error", err.message);
        btn.disabled = false;
        btn.textContent = "Continue to payment";
      });
  }

  function start() {
    show("buy");
    $("who").textContent = session.email || "your account";
    if (!$("billing").value) $("billing").value = session.email || "";
    window.scrollTo({ top: 0, behavior: "instant" });
    return refresh().catch(function (err) { if (session) showAbout(true); setError("buy-error", err.message); });
  }

  // ── Init ────────────────────────────────────────────
  $("price-month").textContent = money(price.perMemberCents);
  $("price-min").textContent = money(price.minCents);
  $("price-year").textContent = money(unit("year"));
  $("min-seats").textContent = String(minSeats);
  $("signin-form").addEventListener("submit", signIn);
  $("buy-form").addEventListener("submit", buy);
  $("signout").addEventListener("click", signOut);
  Array.prototype.forEach.call(document.querySelectorAll('input[name="interval"]'), function (i) { i.addEventListener("change", quote); });

  if (params.get("done") === "1") {
    show("thanks");
    return;
  }
  if (params.get("cancelled") === "1") {
    setError("buy-error", "Payment was cancelled. Nothing was charged.");
    setError("signin-error", "Payment was cancelled. Nothing was charged. Sign in to try again.");
  }
  session = load();
  if (session) start();
  else show("signin");
})();
