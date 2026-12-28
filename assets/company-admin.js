// Company pages after sign-in (company.html): overview, people, invite list, ways to join, settings, statistics.
// Everything goes through the functions of migrations 095 to 097, which check who is owner or admin.
// No activity of anyone is shown here: only who is in. Used by company.js.
(function () {
  "use strict";
  var SITE = "https://photowalk.synapsci.com";
  var VIA = { code: "Company code", invite: "Invited", club: "From the club", email: "Work email" };
  var PAGE = 100;

  window.CompanyAdmin = function (ctx) {
    var el = ctx.el, rpc = ctx.rpc, call = ctx.call, money = ctx.money, unit = ctx.unit, minSeats = ctx.minSeats;
    var tabs = {};

    function day(iso) { return iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : ""; }
    function people(n) { return n + (n === 1 ? " person" : " people"); }
    function button(text, onclick, kind) { return el("button", { type: "button", class: "btn " + (kind || "btn-ghost"), text: text, onclick: onclick }); }
    function link(text, onclick) { return el("button", { type: "button", class: "link", text: text, onclick: onclick }); }
    function boxes(list) {
      return el("div", { class: "nums" }, list.map(function (x) { return el("div", {}, [el("strong", { text: x[0] }), el("span", { text: x[1] })]); }));
    }
    function working(btn, promise) {
      btn.disabled = true;
      return promise.then(function (r) { btn.disabled = false; return r; }, function (e) { btn.disabled = false; throw e; });
    }

    // c: a row of my_companies; overview: the clubs and admins, made by company.js
    return function (c, overview) {
      var root = el("div", { class: "card admin" });
      var panel = el("div", { class: "panel" });
      var info = null;
      var tab = tabs[c.id] || "Overview";
      var editing = null; // { person, teams } of the Edit page
      var menu = el("div", { class: "tabs", role: "tablist" });

      function note(text, bad) { var n = el("p", { class: bad ? "error" : "ok", role: bad ? "alert" : "status", text: text }); return n; }
      function fail(err) { panel.appendChild(note(err.message, true)); }
      function fill(nodes) { panel.textContent = ""; nodes.forEach(function (n) { if (n) panel.appendChild(n); }); }
      function open(name) {
        tab = tabs[c.id] = name;
        Array.prototype.forEach.call(menu.children, function (b) { b.setAttribute("aria-selected", String(b.textContent === (name === "Invite" || name === "Edit" ? "People" : name))); });
        fill([el("p", { class: "meta", text: "Loading…" })]);
        return rpc("company_access", { p_company: c.id }).then(function (a) { info = a; return views[name](); }).catch(function (e) { fill([]); fail(e); });
      }

      // Without a club nobody can join, whatever way they use
      function noClub() {
        return info.has_club ? null : el("div", { class: "callout" }, [
          el("strong", { text: "First create a club. " }),
          info.is_owner ? "Your people meet in a club that only they can find. Until there is one, nobody can join and codes don't work. " : "Nobody can join until the owner of the plan creates a club.",
          info.is_owner ? link("Create a club", function () { open("Overview").then(function () { var i = overview.querySelector(".add-club input"); if (i) i.focus(); }); }) : null,
        ]);
      }

      function todo(done, text, label, go) {
        return el("li", { class: done ? "done" : "" }, [el("span", { text: (done ? "✓ " : "○ ") + text }), done || !label ? null : link(label, go)]);
      }

      var views = {
        Overview: function () {
          fill([
            boxes([[info.people + " of " + info.seat_limit, "places used"], [String(info.waiting), "waiting"], [String(info.invited), "invited"]]),
            info.waiting ? el("p", {}, [people(info.waiting) + " waiting. ", link("Look", function () { open("People"); })]) : null,
            el("h4", { text: "Get your people in" }),
            el("ul", { class: "todo" }, [
              todo(info.has_club, info.has_club ? "Your club is hidden: only your people can find it" : info.is_owner ? "Create a club for your people. Only they can find it" : "The owner of the plan has to add a club", info.is_owner ? "Start" : "", function () { overview.querySelector(".add-club input").focus(); }),
              todo(!!info.code, "Make a company code for posters and your intranet", "Start", function () { open("Ways to join"); }),
              todo((info.domains || []).some(function (d) { return d.works; }), "Let people join with their work email", "Start", function () { open("Ways to join"); }),
              todo(info.invited > 0 || info.people > 5, "Invite people from a list of email addresses", "Start", function () { open("Invite"); }),
            ]),
            overview,
          ]);
        },

        People: function () {
          var search = el("input", { type: "search", placeholder: "Name or work email", "aria-label": "Search people" });
          var list = el("div", {});
          var limit = PAGE, timer = null;
          function act(btn, name, body) { working(btn, rpc(name, body)).then(load).catch(function (e) { alert(e.message); }); }
          function row(cells, actions) { return el("tr", {}, cells.map(function (t) { return el("td", { text: t || "–" }); }).concat([el("td", { class: "act" }, actions)])); }
          function load() {
            return rpc("company_people_list", { p_company: c.id, p_search: search.value, p_limit: limit }).then(function (d) {
              var rows = d.waiting.map(function (w) {
                return row([w.name, w.email, w.reason === "full" ? "Waiting for a place" : "Waiting for approval", ""], [
                  link("Approve", function (e) { act(e.target, "company_decide", { p_company: c.id, p_user: w.user_id, p_approve: true }); }), " ",
                  link("Decline", function (e) { act(e.target, "company_decide", { p_company: c.id, p_user: w.user_id, p_approve: false }); }),
                ]);
              }).concat(d.people.map(function (p) {
                return row([p.name, p.email, p.owner ? "Owner of the plan" : p.admin ? "Company admin" : VIA[p.via], p.teams], [link("Edit", function () { editing = { person: p, teams: d.all_teams || [] }; open("Edit"); })]);
              }), (d.asked || []).map(function (i) {
                return row([i.name, "", "Invited in the app " + day(i.created_at), ""], [link("Cancel", function (e) { act(e.target, "company_cancel_member_invite", { p_company: c.id, p_invite: i.id }); })]);
              }), d.invited.map(function (i) {
                return row([i.email, "", i.sent_at ? "Invited " + day(i.sent_at) : "Email not sent yet", ""], [link("Cancel", function (e) { act(e.target, "company_cancel_invite", { p_invite: i.id }); })]);
              }));
              list.textContent = "";
              list.appendChild(el("p", { class: "meta", text: people(d.total) + (search.value ? " found" : " in " + c.name) + " · " + d.waiting.length + " waiting · " + (d.invited.length + (d.asked || []).length) + " invited" }));
              list.appendChild(el("div", { class: "scroll" }, [el("table", {}, [
                el("thead", {}, [el("tr", {}, ["Work name", "Work email", "Got in by", "Team", ""].map(function (t) { return el("th", { text: t }); }))]),
                el("tbody", {}, rows),
              ])]));
              if (d.people.length < d.total) list.appendChild(button("Show more", function () { limit += PAGE * 2; load(); }));
              list.appendChild(el("p", { class: "meta", text: "You see who is in, not what they do. Walks, steps and km are never shown here." }));
            }).catch(function (e) { list.textContent = ""; list.appendChild(note(e.message, true)); });
          }
          search.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(function () { limit = PAGE; load(); }, 300); });
          fill([
            noClub(),
            el("div", { class: "bar" }, [search, button("Add people", function () { open("Invite"); }, "btn-primary"), button("Download list", function (e) { download(e.target); })]),
            info.unsent ? el("p", {}, [info.unsent + " invitation emails were not sent yet. ", link("Send them now", function (e) { e.target.disabled = true; sendAll(function () {}).then(load, function (err) { alert(err.message); load(); }); })]) : null,
            list,
          ]);
          return load();
        },

        // Work name, teams and admin of one person
        Edit: function () {
          var p = editing && editing.person;
          if (!p) return open("People");
          var name = el("input", { type: "text", maxlength: "60", autocomplete: "off" }); name.value = p.name;
          var mine = p.team_ids || [];
          var teams = editing.teams.map(function (t) { var i = el("input", { type: "checkbox", value: t.id }); i.checked = mine.indexOf(t.id) >= 0; return { input: i, name: t.name }; });
          var admin = el("input", { type: "checkbox" }); admin.checked = p.admin || p.owner; admin.disabled = p.owner || !info.is_owner;
          var out = el("div", {});
          function problem(e) { out.textContent = ""; out.appendChild(note(e.message, true)); }
          fill([
            el("p", {}, [link("← People", function () { open("People"); })]),
            el("h4", { text: "Edit " + p.name }),
            el("label", { class: "field" }, ["Work name, as colleagues see it", name]),
            el("p", { class: "meta", text: "Work email: " + (p.email || "none") + ". Only the person can change it, by confirming an address in the app." }),
            el("h4", { text: "Teams" }),
            teams.length ? el("div", { class: "opts" }, teams.map(function (t) { return el("label", { class: "check" }, [t.input, el("span", {}, [el("strong", { text: t.name })])]); })) : el("p", { class: "meta", text: "There are no teams yet. Create them in the app: open the club and tap Edit." }),
            el("h4", { text: "Rights" }),
            el("label", { class: "check" }, [admin, el("span", {}, [el("strong", { text: p.owner ? "Owner of the plan" : "Company admin" }), el("small", { text: p.owner ? "Has all rights and can't be removed." : info.is_owner ? "Can add, edit and remove people, and gets Plus." : "Only the owner of the plan can change this." })])]),
            out,
            el("div", { class: "bar" }, [
              button("Save", function (e) {
                var now = teams.filter(function (t) { return t.input.checked; }).map(function (t) { return t.input.value; });
                var sameTeams = now.length === mine.length && now.every(function (t) { return mine.indexOf(t) >= 0; });
                var newName = name.value.trim() !== p.name ? name.value.trim() : null;
                working(e.target, rpc("company_edit_person", { p_company: c.id, p_user: p.user_id, p_name: newName, p_teams: sameTeams ? null : now }).then(function () {
                  return admin.disabled || admin.checked === p.admin ? null : rpc("company_set_admin", { p_company_id: c.id, p_user_id: p.user_id, p_is_admin: admin.checked });
                })).then(function () { return open("People"); }).then(function () { panel.insertBefore(note("Saved."), panel.firstChild); }).catch(problem);
              }, "btn-primary"),
              p.owner ? null : button("Remove from company", function (e) {
                if (confirm("Remove " + p.name + "?\n\nThey no longer see the club, its contests, photos and people. They keep their PhotoWalk account and photos. They can only come back with a new invitation."))
                  working(e.target, rpc("company_remove_person", { p_company: c.id, p_user: p.user_id })).then(function () { open("People"); }).catch(problem);
              }),
            ]),
          ]);
        },

        Invite: function () {
          if (!info.has_club) return fill([noClub()]);
          var who = el("input", { type: "search", placeholder: "PhotoWalk username", "aria-label": "PhotoWalk username" });
          var hits = el("div", {});
          var asking = null, turn = 0;
          function find() {
            var mine = ++turn;
            if (who.value.trim().length < 2) { hits.textContent = ""; return; }
            rpc("search_people", { p_query: who.value.trim(), p_limit: 8 }).then(function (rows) {
              if (mine !== turn) return;
              hits.textContent = "";
              if (!rows.length) return hits.appendChild(el("p", { class: "meta", text: "Nobody found with this username." }));
              rows.forEach(function (u) {
                hits.appendChild(el("div", { class: "row" }, [el("strong", { text: u.username }), link("Invite", function (e) {
                  var b = e.target;
                  working(b, rpc("company_invite_member", { p_company: c.id, p_user: u.id })).then(function () { b.replaceWith(el("span", { class: "ok", text: "Invited" })); }).catch(function (x) { b.replaceWith(el("span", { class: "meta", text: x.message })); });
                })]));
              });
            }).catch(function (e) { if (mine === turn) { hits.textContent = ""; hits.appendChild(note(e.message, true)); } });
          }
          who.addEventListener("input", function () { clearTimeout(asking); asking = setTimeout(find, 300); });
          var text = el("textarea", { rows: "8", placeholder: "anna@company.com\nbo@company.com", "aria-label": "Email addresses" });
          var file = el("input", { type: "file", accept: ".csv,.txt,text/csv,text/plain", "aria-label": "Upload a file" });
          var out = el("div", {});
          function emails() {
            return text.value.split(/[\s,;]+/).map(function (t) { return t.replace(/^["'<(]+|["'>).]+$/g, ""); }).filter(function (t) { return t.indexOf("@") >= 0; });
          }
          file.addEventListener("change", function () {
            if (!file.files[0]) return;
            var reader = new FileReader();
            reader.onload = function () { text.value = String(reader.result); check(); };
            reader.readAsText(file.files[0]);
          });
          function check() {
            var list = emails();
            out.textContent = "";
            if (!list.length) return out.appendChild(note("Type or paste at least one email address.", true));
            return rpc("company_invite_people", { p_company: c.id, p_emails: list }).then(function (r) {
              out.appendChild(boxes([[String(r["new"]), "will be invited"], [String(r.already), "are already in or invited"], [String(r.invalid_count), "can't be read"]]));
              if (r.invalid_count) out.appendChild(el("p", { class: "meta", text: "Can't be read: " + r.invalid.join(", ") + (r.invalid_count > r.invalid.length ? " …" : "") }));
              var over = r.people + r["new"] - r.seat_limit;
              if (over > 0) out.appendChild(el("p", { class: "callout", text: "If everyone joins you need " + (r.people + r["new"]) + " places, and you have " + r.seat_limit + ". Raise the limit in Settings, or the last " + over + " wait in line." }));
              if (!r["new"]) return;
              var status = el("p", { class: "meta", role: "status" });
              var send = button("Send " + r["new"] + (r["new"] === 1 ? " invitation" : " invitations"), function () {
                working(send, rpc("company_invite_people", { p_company: c.id, p_emails: list, p_send: true }).then(function () {
                  return sendAll(function (n, left) { status.textContent = n + " sent, " + left + " to go…"; });
                })).then(function (n) {
                  out.textContent = "";
                  text.value = "";
                  out.appendChild(note(n + (n === 1 ? " invitation" : " invitations") + " sent."));
                }).catch(function (e) { status.textContent = e.message; });
              }, "btn-primary");
              out.appendChild(send);
              out.appendChild(status);
            }).catch(function (e) { out.appendChild(note(e.message, true)); });
          }
          fill([
            el("p", {}, [link("← People", function () { open("People"); })]),
            el("h4", { text: "By PhotoWalk username" }),
            el("p", { class: "meta", text: "For people who use PhotoWalk already. They get the invitation in the app." }),
            who,
            hits,
            el("h4", { text: "By email" }),
            el("p", { class: "meta", text: "Paste email addresses, or upload a CSV file. Private addresses work too. Each person gets an email with their own code." }),
            text,
            el("div", { class: "bar" }, [button("Check the list", check, "btn-primary"), file]),
            out,
            el("p", { class: "callout", text: "Only invite people your company may contact. We use the addresses for this invitation, remind once after 7 days, and delete them after 30 days if they don't join." }),
          ]);
        },

        "Ways to join": function () {
          var k = info.code;
          var owner = info.is_owner, saveBtn = null;
          if (!k && !owner) return fill([el("p", { text: "There is no company code yet. The owner of the plan can make one." }), emailPart(), inviteRow()]);
          var on = el("input", { type: "checkbox" }); on.checked = k ? k.enabled : true;
          var approve = el("input", { type: "checkbox" }); approve.checked = k ? k.approve : true;
          var stop = el("input", { type: "date" }); stop.value = k ? (k.expires_at || "").slice(0, 10) : new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
          var uses = el("input", { type: "number", min: "1", max: "100000" }); uses.value = k ? k.max_uses || "" : "100";
          [on, approve, stop, uses].forEach(function (i) { i.disabled = !owner; });
          function saved(text) { return function () { panel.insertBefore(note(text), panel.firstChild); }; }
          function save(fresh) {
            return rpc("company_save_code", { p_company: c.id, p_enabled: on.checked, p_approve: approve.checked, p_new: fresh,
              p_expires_at: stop.value ? stop.value + "T23:59:59Z" : null, p_max_uses: uses.value ? Number(uses.value) : null }).then(function () { return open("Ways to join"); }).then(saved(fresh ? "New code made. The old one stopped." : k ? "Saved." : "Your code is ready."));
          }
          var url = k && SITE + "/invite?c=" + encodeURIComponent(k.code);
          var expired = k && ((k.expires_at && new Date(k.expires_at) < new Date()) || (k.max_uses && k.uses >= k.max_uses));
          fill([
            noClub(),
            el("h4", { text: "Company code" }),
            el("p", { class: "meta", text: "For a poster, your intranet, or people without a work email." }),
            k ? el("div", { class: "join-code" }, [qr(url), el("div", {}, [
              el("strong", { text: k.code }),
              el("p", { class: "meta", text: k.uses + (k.max_uses ? " of " + k.max_uses : "") + " used" + (expired ? " · stopped, change the limits below" : k.enabled ? "" : " · off") }),
              el("p", {}, [link("Copy link", function (e) { navigator.clipboard.writeText(url).then(function () { e.target.textContent = "Copied"; }); }), " ", link("Print poster", function () { poster(k.code, url); })]),
            ])]) : null,
            el("div", { class: "opts" }, [
              el("label", { class: "check" }, [on, el("span", {}, [el("strong", { text: "Code works" }), el("small", { text: "Turn it off to stop it at once" })])]),
              el("label", { class: "check" }, [approve, el("span", {}, [el("strong", { text: "Approve each person" }), el("small", { text: "An admin says yes before someone gets in" })])]),
              el("label", { class: "field" }, ["Stops working on (empty: never)", stop]),
              el("label", { class: "field" }, ["Can be used by (empty: no limit)", uses]),
            ]),
            owner ? el("div", { class: "bar" }, [
              saveBtn = button(k ? "Save changes" : "Make the code", function (e) { working(e.target, save(false)).catch(function (x) { alert(x.message); }); }, "btn-primary"),
              k ? button("New code", function (e) { if (confirm("Make a new code? The old one stops at once, also on posters.")) working(e.target, save(true)).catch(function (x) { alert(x.message); }); }) : null,
              k ? button("Remove code", function (e) {
                if (confirm("Remove the code? It stops at once, also on posters. People who joined with it stay."))
                  working(e.target, rpc("company_remove_code", { p_company: c.id }).then(function () { return open("Ways to join"); }).then(saved("Code removed."))).catch(function (x) { alert(x.message); });
              }) : null,
            ]) : el("p", { class: "meta", text: "Only the owner of the plan can change this." }),
            emailPart(),
            inviteRow(),
          ]);
          if (k && saveBtn) {
            saveBtn.disabled = true;
            [on, approve, stop, uses].forEach(function (i) { i.addEventListener("input", function () { saveBtn.disabled = false; }); });
          }
        },

        Settings: function () {
          var limit = el("input", { type: "number", min: String(Math.max(1, info.people)), max: "100000" });
          limit.value = info.seat_limit;
          limit.disabled = !info.is_owner;
          var cost = el("p", { class: "meta" });
          function price() {
            var seats = Math.max(Number(limit.value) || 0, minSeats);
            cost.textContent = "At most " + money(seats * unit(c.interval)) + (c.interval === "year" ? " a year" : " a month") + ", without VAT. You pay for the people who are in, not for the limit. When it is full, new people wait and you get a message.";
          }
          limit.addEventListener("input", price);
          price();
          var out = el("div", {});
          function box(on, change) { var i = el("input", { type: "checkbox" }); i.checked = on; i.disabled = !change || !info.is_owner; if (change) i.addEventListener("change", change); return i; }
          var ruleNote = el("p", { class: "meta", role: "status" });
          var lock = box(true);
          var only = box(info.company_only, function () { if (!only.checked && !confirm("Allow sharing outside?\n\nHosts can then make videos and posters of results, with names and photos of the people who won. It only counts for contests created from now on. The clubs stay hidden.")) { only.checked = true; return; } saveRules(); });
          var ranking = box(info.allow_ranking, function () { if (!ranking.checked && !confirm("Turn the ranking off?\n\nEveryone is taken off the lists. If you turn it on again, people choose again.")) { ranking.checked = true; return; } saveRules(); });
          function saveRules() {
            only.disabled = ranking.disabled = true;
            rpc("company_save_settings", { p_company: c.id, p_company_only: only.checked, p_allow_ranking: ranking.checked }).then(function () {
              info.company_only = only.checked; info.allow_ranking = ranking.checked; ruleNote.textContent = "Saved.";
            }).catch(function (x) { only.checked = info.company_only; ranking.checked = info.allow_ranking; ruleNote.textContent = x.message; }).then(function () { only.disabled = ranking.disabled = false; });
          }
          fill([
            el("h4", { text: "Most people" }),
            el("label", { class: "field" }, ["The company plan never grows above this number", limit]),
            cost,
            info.is_owner ? button("Save", function (e) {
              working(e.target, rpc("company_set_limit", { p_company: c.id, p_limit: Number(limit.value) })).then(function (n) {
                out.textContent = "";
                out.appendChild(note("Saved." + (n ? " " + people(n) + " waiting got in." : "")));
              }).catch(function (x) { out.textContent = ""; out.appendChild(note(x.message, true)); });
            }, "btn-primary") : el("p", { class: "meta", text: "Only the owner of the plan can change this." }),
            out,
            el("h4", { text: "Rules of your clubs" }),
            el("label", { class: "check" }, [lock, el("span", {}, [el("strong", { text: "Hidden club" }), el("small", { text: "Outsiders can't find your clubs, teams, contests, meetups or people. Always on." })])]),
            el("label", { class: "check" }, [only, el("span", {}, [el("strong", { text: "Company only" }), el("small", { text: "No videos or posters of results outside the company. Off: only for contests created from then on." })])]),
            el("label", { class: "check" }, [ranking, el("span", {}, [el("strong", { text: "Allow a personal ranking" }), el("small", { text: "Off: only team results. On: each person can choose to be listed, also with a nickname. Only people on the list see it." })])]),
            ruleNote,
            el("p", { class: "callout", text: "Nobody at your company ever sees one person's routes or places, who did not join a contest, or one person's steps or km, unless that person chose the ranking." }),
            el("p", { class: "meta", text: "These rules are for your clubs. They never change a person's own profile, photos or walks." }),
          ]);
        },

        // Groups only: rounded to 5, nothing under 10 people (company_statistics)
        Statistics: function () {
          var now = new Date();
          var pick = el("select", { "aria-label": "Month" });
          for (var i = 0; i < 12; i++) {
            var m = new Date(now.getFullYear(), now.getMonth() - i, 1);
            pick.appendChild(el("option", { value: m.getFullYear() + "-" + String(m.getMonth() + 1).padStart(2, "0") + "-01", text: m.toLocaleDateString("en-GB", { month: "long", year: "numeric" }) }));
          }
          var out = el("div", { class: "stack" });
          var last = null;
          function share(s, n) { return s.kind === "small" ? "Hidden: fewer than 10 people" : s.kind === "few" ? "Fewer than 5 of " + n : s.kind === "most" ? "Almost all of " + n : "About " + s.people + " of " + n; }
          function width(s, n) { return s.kind === "few" ? Math.min(1, 2 / n) : s.kind === "most" ? 0.97 : s.people / n; }
          function line(name, s, n) {
            var fillBar = el("i", {});
            if (s.kind !== "small") fillBar.style.width = Math.round(width(s, n) * 100) + "%";
            return el("div", { class: "share-row" + (s.kind === "small" ? " small" : "") }, [el("div", {}, [el("strong", { text: name }), el("span", { text: share(s, n) })]), s.kind === "small" ? null : el("div", { class: "share-bar" }, [fillBar])]);
          }
          function load() {
            return rpc("company_statistics", { p_company: c.id, p_month: pick.value }).then(function (d) {
              last = d;
              out.textContent = "";
              out.appendChild(boxes([[String(d.contests), d.contests === 1 ? "contest" : "contests"], [String(d.photos), "photos entered"], [String(d.people), "people in the company now"]]));
              out.appendChild(el("h4", { text: "People taking part in a contest" }));
              out.appendChild(el("div", { class: "shares" }, [line("Everyone", d.share, d.people)].concat(d.teams.map(function (t) { return line(t.name, t.share, t.people); }))));
            }).catch(function (e) { last = null; out.textContent = ""; out.appendChild(note(e.message, true)); });
          }
          pick.addEventListener("change", load);
          fill([
            el("div", { class: "bar" }, [pick, button("Download", function () {
              if (!last) return;
              saveCsv("statistics-" + last.month.slice(0, 7) + ".csv", [["Month", "Group", "People", "Taking part"], [last.month.slice(0, 7), "Everyone", last.people, share(last.share, last.people)]].concat(last.teams.map(function (t) { return [last.month.slice(0, 7), t.name, t.people, share(t.share, t.people)]; })));
            })]),
            out,
            el("p", { class: "meta", text: "Numbers are rounded to 5 and small groups are hidden, so they never point to one person. There is no list of names, steps or km behind them, also not in the download." }),
          ]);
          return load();
        },
      };

      // Work email: the company proves its domain with a DNS record, then people get in with a 6-digit code
      function emailPart() {
        var list = info.domains || [];
        var owner = info.is_owner;
        var input = el("input", { type: "text", placeholder: "company.com", "aria-label": "Domain of your company", autocapitalize: "none", spellcheck: "false" });
        var out = el("p", { class: "error", role: "alert", hidden: "hidden" });
        function say(text) { out.textContent = text; out.hidden = !text; }
        function reload() { open("Ways to join"); }
        var waiting = list.filter(function (d) { return !d.works; });
        return el("div", { class: "email-part" }, [
          el("h4", { text: "Work email" }),
          el("p", { class: "meta", text: "People with an address at your domain get in with a 6-digit code, without approval. They confirm it again every 6 months, so people who left drop out by themselves." }),
          list.length ? el("div", { class: "domains" }, list.map(function (d) {
            return el("div", { class: "domain" }, [
              el("div", { class: "line" }, [el("strong", { text: d.domain }), el("span", { class: d.works ? "ok" : "wait", text: d.works ? "✓ Works" : "Waiting for proof" }),
                owner ? link("Remove", function (e) { if (confirm("Remove " + d.domain + "?\n\nNobody new can join with it. People who joined with it stay until they have to confirm again.")) working(e.target, rpc("company_remove_domain", { p_company: c.id, p_domain: d.domain })).then(reload).catch(function (x) { say(x.message); }); }) : null]),
              d.works ? null : el("p", { class: "meta", text: "Ask your IT to add this TXT record to the DNS of " + d.domain + ":" }),
              d.works ? null : el("div", { class: "record" }, [el("code", { text: d.record }), link("Copy", function (e) { navigator.clipboard.writeText(d.record).then(function () { e.target.textContent = "Copied"; }); })]),
            ]);
          })) : null,
          waiting.length ? el("div", { class: "bar" }, [
            button("Check now", function (e) {
              say("");
              working(e.target, call("/functions/v1/company-work-email", { action: "check", companyId: c.id })).then(function (r) {
                var left = r.domains.filter(function (d) { return d.status !== "works"; });
                if (!left.length) return reload();
                say(left.map(function (d) { return d.status === "taken" ? d.domain + " belongs to another company on PhotoWalk. Write to us." : "The record is not at " + d.domain + " yet. It can take a few hours after your IT added it."; }).join(" "));
              }).catch(function (x) { say(x.message); });
            }),
            el("span", { class: "meta", text: "We also look every hour." }),
          ]) : null,
          owner ? el("div", { class: "bar" }, [input, button("Add domain", function (e) {
            say("");
            working(e.target, rpc("company_add_domain", { p_company: c.id, p_domain: input.value })).then(reload).catch(function (x) { say(x.message); });
          }, list.length ? "btn-ghost" : "btn-primary")]) : null,
          out,
        ]);
      }

      function inviteRow() {
        return el("div", { class: "row" }, [el("div", {}, [el("strong", { text: "Invite list" }), el("p", { class: "meta", text: info.invited + (info.invited === 1 ? " invitation is" : " invitations are") + " open" })]), link("Invite people", function () { open("Invite"); })]);
      }

      function sendAll(progress) {
        var total = 0;
        function next() {
          return call("/functions/v1/send-company-invites", { companyId: c.id }).then(function (r) {
            total += r.sent;
            if (!r.sent && r.left) throw new Error("The invitations are saved, but " + r.left + " emails could not be sent. Try again later from People.");
            if (!r.left) return total;
            progress(total, r.left);
            return next();
          });
        }
        return next();
      }

      function saveCsv(name, rows) {
        // A name that starts like a formula stays text in Excel
        function safe(v) { v = String(v == null ? "" : v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }
        var a = el("a", { href: URL.createObjectURL(new Blob(["\ufeff" + rows.map(function (r) { return r.map(safe).join(","); }).join("\r\n")], { type: "text/csv" })), download: name });
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
      }

      function download(btn) {
        var rows = [["Work name", "Work email", "Got in by", "Team", "Since"]];
        function page(offset) {
          return rpc("company_people_list", { p_company: c.id, p_limit: 1000, p_offset: offset }).then(function (d) {
            d.people.forEach(function (p) { rows.push([p.name, p.email, VIA[p.via], p.teams, (p.joined_at || "").slice(0, 10)]); });
            return offset + d.people.length < d.total && d.people.length ? page(offset + 1000) : null;
          });
        }
        working(btn, page(0)).then(function () { saveCsv("people.csv", rows); }).catch(function (e) { alert(e.message); });
      }

      function qr(url) {
        var q = window.qrcode(0, "M");
        q.addData(url);
        q.make();
        return el("img", { src: q.createDataURL(6, 8), alt: "QR code to join", width: "148", height: "148" });
      }

      function poster(code, url) {
        var w = window.open("", "_blank");
        if (!w) return alert("Allow pop-ups for this page to print the poster.");
        var d = w.document;
        d.title = "PhotoWalk poster";
        d.body.style.cssText = "font-family:Arial,sans-serif;text-align:center;color:#16324F;padding:40px";
        [["h1", c.name + " is on PhotoWalk", "font-size:44px;margin:0 0 8px"], ["p", "Walk, take photos and join contests with your colleagues. Free for you.", "font-size:22px"]].forEach(function (x) {
          var n = d.createElement(x[0]); n.textContent = x[1]; n.style.cssText = x[2]; d.body.appendChild(n);
        });
        var img = d.createElement("img"); img.src = qr(url).src; img.style.cssText = "width:340px;height:340px;image-rendering:pixelated"; d.body.appendChild(img);
        [["p", "Scan the code, or open Clubs → Join your company in the app and type", "font-size:20px"], ["p", code, "font-size:44px;font-weight:bold;letter-spacing:4px;margin:0"], ["p", "Your company never sees your routes or places.", "font-size:18px;color:#5B6B7C"]].forEach(function (x) {
          var n = d.createElement(x[0]); n.textContent = x[1]; n.style.cssText = x[2]; d.body.appendChild(n);
        });
        img.onload = function () { w.focus(); w.print(); };
        if (img.complete) img.onload();
      }

      ["Overview", "People", "Ways to join", "Settings", "Statistics"].forEach(function (name) {
        menu.appendChild(el("button", { type: "button", role: "tab", text: name, onclick: function () { open(name); } }));
      });
      root.appendChild(menu);
      root.appendChild(panel);
      open(tab);
      return root;
    };
  };
})();
