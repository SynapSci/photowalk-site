// Share pages: contest.html?id=, u.html?slug=, meetup.html?id=
// Reads public data with the anon key (migration 060) and offers to open the app.
(function () {
  "use strict";
  var cfg = window.PHOTOWALK || {};
  var root = document.getElementById("share");
  var kind = root.getAttribute("data-kind");
  var params = new URLSearchParams(location.search);
  var headers = { apikey: cfg.key, Authorization: "Bearer " + cfg.key, "Content-Type": "application/json" };

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") node.textContent = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) node.appendChild(c); });
    return node;
  }

  function rpc(name, body) {
    return fetch(cfg.url + "/rest/v1/rpc/" + name, { method: "POST", headers: headers, body: JSON.stringify(body) }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  // The photos bucket is private: ask for signed links (storage gives them only for photos of public contests)
  function signPhotos(paths) {
    if (!paths.length) return Promise.resolve({});
    return fetch(cfg.url + "/storage/v1/object/sign/photos", {
      method: "POST", headers: headers, body: JSON.stringify({ expiresIn: 3600, paths: paths }),
    }).then(function (r) { return r.ok ? r.json() : []; }).then(function (list) {
      var map = {};
      (list || []).forEach(function (s) { if (s.path && s.signedURL) map[s.path] = cfg.url + "/storage/v1" + s.signedURL; });
      return map;
    }).catch(function () { return {}; });
  }

  function fmtDate(iso, withTime) {
    if (!iso) return "";
    var opts = { day: "numeric", month: "short", year: "numeric" };
    if (withTime) { opts.hour = "2-digit"; opts.minute = "2-digit"; }
    return new Date(iso).toLocaleString(undefined, opts);
  }

  function actions(appUrl) {
    return el("div", { class: "actions" }, [
      el("a", { class: "btn btn-primary", href: appUrl, text: "Open in the app" }),
      el("a", { class: "btn btn-ghost", href: "/#download", text: "Get the app" }),
    ]);
  }

  function show(nodes, title) {
    root.textContent = "";
    nodes.forEach(function (n) { if (n) root.appendChild(n); });
    if (title) document.title = title + " | PhotoWalk";
  }

  function message(title, text, appUrl) {
    show([el("h1", { text: title }), el("p", { class: "meta", text: text }), appUrl ? actions(appUrl) : actions("photowalk://")]);
  }

  function grid(items) {
    return el("div", { class: "photos" }, items.map(function (it) {
      var img = el("img", { src: it.src, alt: it.alt || "", loading: "lazy" });
      if (it.fallback) img.onerror = function () { img.onerror = null; img.src = it.fallback; };
      return el("figure", {}, [
        it.place ? el("span", { class: "place", text: it.place }) : null,
        img,
        it.caption ? el("figcaption", { text: it.caption }) : null,
      ]);
    }));
  }

  // Activity contests: totals only. People agreed to show their name inside the contest, not on the internet.
  function daysLeft(iso) {
    var h = Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 3600000));
    return h > 48 ? Math.ceil(h / 24) + " days" : h + (h === 1 ? " hour" : " hours");
  }

  function activityTotal(a) {
    var n = Number(a.total) || 0;
    if (a.metric === "time") return [Math.round(n / 3600).toLocaleString("en-US"), "active hours together"];
    if (a.metric === "steps") return [Math.round(n).toLocaleString("en-US"), "steps together"];
    if (a.metric === "days") return [Math.round(n).toLocaleString("en-US"), "active days together"];
    return [(n / 1000 >= 100 ? Math.round(n / 1000) : Math.round(n / 100) / 10).toLocaleString("en-US"), "km together"];
  }

  function activityNodes(c, appUrl) {
    var a = c.activity;
    var now = Date.now();
    var started = now >= Date.parse(c.contest_start_date);
    var ended = now > Date.parse(c.contest_end_date);
    var phase = c.cancelled_at ? "Cancelled" : a.results_out ? "Results are out" : ended ? "Results soon" : started ? daysLeft(c.contest_end_date) + " left" : "Starts " + fmtDate(c.contest_start_date);
    var names = { walk: "Walk", run: "Run", cycle: "Cycle" };
    var metrics = { distance: "Km", time: "Active time", steps: "Steps", days: "Active days" };
    var total = activityTotal(a);
    var box = function (value, label) { return el("div", {}, [el("b", { text: value }), el("span", { text: label })]); };
    return [
      el("h1", { text: c.name }),
      el("p", { class: "meta", text: (c.host ? "Hosted by " + c.host + " · " : "") + fmtDate(c.contest_start_date) + " – " + fmtDate(c.contest_end_date) }),
      el("ul", { class: "chips" }, [
        el("li", { class: "live", text: phase }),
        el("li", { text: (a.kinds || []).map(function (k) { return names[k] || k; }).join(", ") }),
        el("li", { text: metrics[a.metric] || "" }),
        el("li", { text: a.teams ? "Teams" : "Each person" }),
        a.photo_prize ? el("li", { text: "Photo prize" }) : null,
      ]),
      el("div", { class: "numbers" }, [
        box(String(a.people), a.people === 1 ? "person" : "people"),
        box(total[0], total[1]),
      ]),
      c.description ? el("p", { class: "bio", text: c.description }) : null,
      actions(appUrl),
    ];
  }

  function contestPhase(c) {
    var now = Date.now();
    var t = function (d) { return d ? Date.parse(d) : NaN; };
    if (c.cancelled_at) return "Cancelled";
    if (c.results_published) return "Results are out";
    var votingOn = c.voting_enabled !== false && c.voting_start_date && c.voting_end_date;
    if (now < t(c.contest_start_date)) return "Starts " + fmtDate(c.contest_start_date);
    if (votingOn && now >= t(c.voting_start_date) && now <= t(c.voting_end_date)) return "Voting until " + fmtDate(c.voting_end_date);
    if (now <= t(c.submission_deadline)) return "Entries open until " + fmtDate(c.submission_deadline);
    if (now <= t(c.contest_end_date) || (votingOn && now < t(c.voting_start_date))) return "Entries closed";
    return "Ended";
  }

  function renderContest(id) {
    var appUrl = "photowalk://contest/" + encodeURIComponent(id);
    rpc("public_contest", { p_id: id }).then(function (c) {
      if (!c) return message("Contest not found", "This contest doesn't exist or isn't public any more.");
      if (c.members_only) return message("Members-only contest", "This contest is for club members — open it in the app.", appUrl);
      var paths = (c.winners || []).map(function (w) { return w.storage_path; }).concat(c.entries || []).filter(Boolean);
      return signPhotos(paths).then(function (signed) {
      var publicPhoto = function (p) { return signed[p] || ""; };
      var dates = fmtDate(c.contest_start_date) + " – " + fmtDate(c.contest_end_date);
      var nodes = c.activity ? activityNodes(c, appUrl) : [
        el("h1", { text: c.name }),
        el("p", { class: "meta", text: (c.host ? "Hosted by " + c.host + " · " : "") + dates }),
        el("ul", { class: "chips" }, [
          el("li", { class: "live", text: contestPhase(c) }),
          c.theme ? el("li", { text: "Theme: " + c.theme }) : null,
          el("li", { text: c.entry_count + (c.entry_count === 1 ? " entry" : " entries") }),
        ]),
        c.description ? el("p", { class: "bio", text: c.description }) : null,
        actions(appUrl),
      ];
      if (c.winners && c.winners.length) {
        nodes.push(el("h2", { text: c.activity ? "Photo prize" : "Winners" }));
        nodes.push(grid(c.winners.filter(function (w) { return w.storage_path && signed[w.storage_path]; }).map(function (w) {
          var place = w.rank === 1 ? "1st" : w.rank === 2 ? "2nd" : w.rank === 3 ? "3rd" : w.rank + "th";
          return { src: publicPhoto(w.storage_path), place: place, caption: w.username || "", alt: place + " place" };
        })));
      }
      if (c.entries && c.entries.length) {
        nodes.push(el("h2", { text: c.activity ? "Photos from the contest" : "Some of the entries" }));
        nodes.push(grid(c.entries.filter(function (p) { return signed[p]; }).map(function (p) { return { src: publicPhoto(p), alt: "Contest entry" }; })));
      }
      show(nodes, c.name);
      });
    }).catch(function () { message("Couldn't load the contest", "Check your connection and try again."); });
  }

  function signPortfolio(paths) {
    if (!paths.length) return Promise.resolve({});
    return fetch(cfg.url + "/storage/v1/object/sign/portfolio-photos", {
      method: "POST", headers: headers, body: JSON.stringify({ expiresIn: 3600, paths: paths }),
    }).then(function (r) { return r.ok ? r.json() : []; }).then(function (list) {
      var map = {};
      (list || []).forEach(function (s) { if (s.path && s.signedURL) map[s.path] = cfg.url + "/storage/v1" + s.signedURL; });
      return map;
    }).catch(function () { return {}; });
  }

  function renderPortfolio(slug) {
    var appUrl = "photowalk://u/" + encodeURIComponent(slug);
    rpc("public_portfolio", { p_slug: slug }).then(function (p) {
      if (!p) return message("Portfolio not found", "This portfolio doesn't exist or isn't public.");
      var photos = p.photos || [];
      return signPortfolio(photos.map(function (x) { return x.storage_path; }).filter(Boolean)).then(function (signed) {
        var name = p.title || p.username || "Portfolio";
        var head = el("div", { class: "who" }, [
          p.profile_photo_url ? el("img", { src: p.profile_photo_url, alt: "" }) : null,
          el("div", {}, [el("h1", { text: name }), p.username && p.title ? el("p", { class: "meta", text: "@" + p.username }) : null]),
        ]);
        var items = photos.map(function (x) {
          var src = (x.storage_path && signed[x.storage_path]) || x.photo_url;
          return src ? { src: src, fallback: x.photo_url && x.photo_url !== src ? x.photo_url : null, caption: x.title || "", alt: x.title || "Photo" } : null;
        }).filter(Boolean);
        show([
          head,
          p.bio ? el("p", { class: "bio", text: p.bio }) : null,
          actions(appUrl),
          items.length ? grid(items) : el("p", { class: "meta", text: "No public photos yet." }),
        ], name);
      });
    }).catch(function () { message("Couldn't load the portfolio", "Check your connection and try again."); });
  }

  var MEETUP_TYPES = { photo_walk: "Photo walk", social: "Social", workshop: "Workshop", exhibition: "Exhibition visit", other: "Other" };

  function renderMeetup(id) {
    var appUrl = "photowalk://meetup/" + encodeURIComponent(id);
    rpc("public_meetup", { p_id: id }).then(function (m) {
      if (!m) return message("Meetup not found", "This meetup doesn't exist any more.");
      if (m.members_only) return message("Members-only meetup", "This meetup is for club members — open it in the app.", appUrl);
      var when = fmtDate(m.start_time, true);
      var past = m.end_time ? Date.parse(m.end_time) < Date.now() : Date.parse(m.start_time) < Date.now();
      var status = m.cancelled_at ? "Cancelled" : past ? "Took place" : "Upcoming";
      show([
        el("h1", { text: m.name }),
        el("p", { class: "meta", text: (m.host ? "Hosted by " + m.host + " · " : "") + when }),
        el("ul", { class: "chips" }, [
          el("li", { class: "live", text: status }),
          m.event_type ? el("li", { text: MEETUP_TYPES[m.event_type] || m.event_type.replace(/_/g, " ") }) : null,
          m.place ? el("li", { text: "📍 " + m.place }) : null,
          el("li", { text: m.going + (m.max_participants ? " / " + m.max_participants : "") + " going" }),
        ]),
        m.description ? el("p", { class: "bio", text: m.description }) : null,
        actions(appUrl),
      ], m.name);
    }).catch(function () { message("Couldn't load the meetup", "Check your connection and try again."); });
  }

  var UUID = /^[0-9a-f-]{36}$/i;
  if (!cfg.url || !cfg.key) return message("Not available", "This page isn't set up yet.");
  if (kind === "contest") {
    var cid = params.get("id") || "";
    return UUID.test(cid) ? renderContest(cid) : message("Contest not found", "This link is incomplete.");
  }
  if (kind === "portfolio") {
    var slug = params.get("slug") || "";
    return slug ? renderPortfolio(slug) : message("Portfolio not found", "This link is incomplete.");
  }
  if (kind === "meetup") {
    var mid = params.get("id") || "";
    return UUID.test(mid) ? renderMeetup(mid) : message("Meetup not found", "This link is incomplete.");
  }
})();
