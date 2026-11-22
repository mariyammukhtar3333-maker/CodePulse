const API = "http://127.0.0.1:3000/api";
let currentUser = null,
  cache = { users: [], projects: [], tasks: [] };
const $ = (s) => document.querySelector(s);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.body && !(opts.body instanceof FormData))
    headers["Content-Type"] = "application/json";
  const r = await fetch(API + path, {
    ...opts,
    headers,
    credentials: "include",
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "Request failed.");
  return data;
}
function msg(t, bad = false) {
  const n = $("#notice");
  if (n) {
    n.textContent = t;
    n.className = "notice " + (bad ? "error" : "success");
  }
}
function formDataObject(form) {
  return Object.fromEntries(new FormData(form).entries());
}
function fillSelect(id, items, labelFn) {
  const el = $(id);
  if (!el) return;
  const first = el.options[0]?.outerHTML || '<option value="">Select</option>';
  el.innerHTML =
    first +
    items
      .map((x) => `<option value="${x.id}">${esc(labelFn(x))}</option>`)
      .join("");
}
function cardList(items, empty, fn) {
  return items.length
    ? items.map(fn).join("")
    : `<p class="muted">${empty}</p>`;
}
function renderUser(u) {
  const status = u.active
    ? '<span class="status-on">Active</span>'
    : '<span class="status-off">Inactive</span>';
  const action =
    currentUser.role === "owner" && u.role !== "owner"
      ? `<button class="ghost" data-active="${u.id}" data-next="${u.active ? 0 : 1}">${u.active ? "Deactivate" : "Activate"}</button>`
      : "";
  return `<article class="data-row"><div><strong>${esc(u.name)}</strong><small>${esc(u.email)} · ${esc(u.role)} · ${esc(u.department || "No department")}</small></div>${status}${action}</article>`;
}
function renderPayroll(p) {
  const action =
    p.status !== "approved"
      ? `<button class="gold" data-payroll="${p.id}">Approve</button>`
      : "Approved";
  return `<article class="data-row"><div><strong>${esc(p.employee_name)} · ${esc(p.period)}</strong><small>${Number(p.amount).toLocaleString()} · ${esc(p.status)}</small></div>${action}</article>`;
}

async function refresh() {
  const role = currentUser.role;
  const calls = [api("/projects"), api("/tasks")];
  if (["owner", "manager"].includes(role)) calls.push(api("/users"));
  if (role === "owner") calls.push(api("/payroll"));
  if (["owner", "manager", "client"].includes(role))
    calls.push(api("/submissions"));
  if (["owner", "manager", "employee"].includes(role))
    calls.push(api("/task-submissions"));
  const result = await Promise.all(calls);
  let i = 0;
  cache.projects = result[i++];
  cache.tasks = result[i++];
  if (["owner", "manager"].includes(role)) cache.users = result[i++];
  const payroll = role === "owner" ? result[i++] : [];
  const clientSubs = ["owner", "manager", "client"].includes(role)
    ? result[i++]
    : [];
  const taskSubs = ["owner", "manager", "employee"].includes(role)
    ? result[i++]
    : [];
  $("#stats").innerHTML = [
    ["Projects", cache.projects.length],
    ["Tasks", cache.tasks.length],
    ["People", cache.users.length],
  ]
    .map(
      (x) =>
        `<article class="stat-card"><span>${x[0]}</span><strong>${x[1]}</strong></article>`,
    )
    .join("");
  $("#projectsList").innerHTML = cardList(
    cache.projects,
    "No projects available yet.",
    (p) =>
      `<article class="data-row"><div><strong>${esc(p.name)}</strong><small>${esc(p.client_name || "No client")} · ${esc(p.status || "planning")}</small></div><span>${esc(p.due_date || "No due date")}</span></article>`,
  );
  $("#tasksList").innerHTML = cardList(
    cache.tasks,
    "No tasks assigned yet.",
    (t) =>
      `<article class="data-row"><div><strong>${esc(t.title)}</strong><small>${esc(t.project_name || "Project")} · ${esc(t.employee_name || "Assigned to you")}</small></div><select data-task-status="${t.id}"><option value="todo" ${t.status === "todo" ? "selected" : ""}>To do</option><option value="in_progress" ${t.status === "in_progress" ? "selected" : ""}>In progress</option><option value="submitted" ${t.status === "submitted" ? "selected" : ""}>Submitted</option><option value="done" ${t.status === "done" ? "selected" : ""}>Done</option></select></article>`,
  ).join("");
  function renderSubmission(s) {
    const detail = `${esc(s.project_name || s.task_title || "Work")} · ${esc(s.client_name || s.employee_name || "You")} · ${esc(s.status)}`;
    const feedback = s.last_feedback
      ? `<small class="feedback-note">Latest feedback: ${esc(s.last_feedback)}</small>`
      : "";
    const form = ["owner", "manager"].includes(role)
      ? `<form data-feedback="${s.kind}" data-id="${s.id}" class="inline-feedback"><input name="message" placeholder="Feedback / revision notes" required><select name="status"><option value="revision_requested">Request revision</option><option value="approved">Approve</option></select><button class="gold">Send</button></form>`
      : "";
    return `<article class="data-row submission-row"><div><strong>${esc(s.file_name)}</strong><small>${detail}</small>${feedback}<a href="${API}/files/${s.kind}/${s.id}" target="_blank" rel="noopener">Open file</a></div>${form}</article>`;
  }
  $("#submissionsList").innerHTML = cardList(
    [
      ...clientSubs.map((x) => ({ ...x, kind: "client" })),
      ...taskSubs.map((x) => ({ ...x, kind: "task" })),
    ],
    "No submissions yet.",
    renderSubmission,
  );
  if ($("#usersList"))
    $("#usersList").innerHTML = cardList(
      cache.users,
      "No accounts created.",
      renderUser,
    );
  if ($("#payrollList"))
    $("#payrollList").innerHTML = cardList(
      payroll,
      "No payroll requests.",
      renderPayroll,
    );
  fillSelect(
    "#clientManagerSelect",
    cache.users.filter((u) => u.role === "manager"),
    (u) => u.name,
  );
  fillSelect(
    "#permissionManager",
    cache.users.filter((u) => u.role === "manager"),
    (u) => u.name,
  );
  fillSelect(
    "#projectManagerSelect",
    cache.users.filter((u) => u.role === "manager"),
    (u) => u.name,
  );
  fillSelect(
    "#projectClientSelect",
    cache.users.filter((u) => u.role === "client"),
    (u) => u.name,
  );
  fillSelect("#taskProjectSelect", cache.projects, (p) => p.name);
  fillSelect(
    "#taskEmployeeSelect",
    cache.users.filter((u) => u.role === "employee"),
    (u) => u.name,
  );
  fillSelect("#uploadTaskSelect", cache.tasks, (t) => t.title);
  fillSelect("#clientProjectSelect", cache.projects, (p) => p.name);
  bindDynamic();
}
function bindDynamic() {
  document.querySelectorAll("[data-active]").forEach(
    (b) =>
      (b.onclick = async () => {
        try {
          await api(`/users/${b.dataset.active}/active`, {
            method: "PATCH",
            body: JSON.stringify({ active: Number(b.dataset.next) }),
          });
          msg("Account status updated.");
          await refresh();
        } catch (e) {
          msg(e.message, true);
        }
      }),
  );
  document.querySelectorAll("[data-payroll]").forEach(
    (b) =>
      (b.onclick = async () => {
        try {
          await api(`/payroll/${b.dataset.payroll}/approve`, {
            method: "PATCH",
            body: "{}",
          });
          msg("Payroll approved.");
          await refresh();
        } catch (e) {
          msg(e.message, true);
        }
      }),
  );
  document.querySelectorAll("[data-feedback]").forEach(
    (f) =>
      (f.onsubmit = async (e) => {
        e.preventDefault();
        const d = formDataObject(f);
        try {
          await api(
            f.dataset.feedback === "task"
              ? `/task-submissions/${f.dataset.id}/feedback`
              : `/submissions/${f.dataset.id}/feedback`,
            { method: "POST", body: JSON.stringify(d) },
          );
          msg("Feedback saved.");
          await refresh();
        } catch (err) {
          msg(err.message, true);
        }
      }),
  );
  document.querySelectorAll("[data-task-status]").forEach(
    (s) =>
      (s.onchange = async () => {
        try {
          await api(`/tasks/${s.dataset.taskStatus}`, {
            method: "PATCH",
            body: JSON.stringify({ status: s.value }),
          });
          msg("Task status updated.");
        } catch (e) {
          msg(e.message, true);
        }
      }),
  );
}
async function submitJson(form, path, method = "POST") {
  const d = formDataObject(form);
  Object.keys(d).forEach((k) => {
    if (d[k] === "") delete d[k];
  });
  const r = await api(path, { method, body: JSON.stringify(d) });
  return r;
}
function showActivation(data) {
  const box = $("#activationResult");
  if (box)
    box.innerHTML = `<p class="success-text">${esc(data.message)}</p><label>Copy activation link<input readonly value="${esc(data.activationUrl)}"></label><p class="muted">Email delivery is not configured. Share this one-time link privately; it expires in 48 hours.</p>`;
}
document.addEventListener("DOMContentLoaded", async () => {
  try {
    currentUser = (await api("/auth/me")).user;
    const required = document.body.dataset.role;
    if (currentUser.role !== required) {
      const routes = {
        owner: "owner-dashboard.html",
        manager: "manager-dashboard.html",
        employee: "employee-dashboard.html",
        client: "client-portal.html",
      };
      location.href = routes[currentUser.role] || "../login.html";
      return;
    }
    $("#userBadge").textContent = `${currentUser.name} · ${currentUser.role}`;
    $("#welcomeTitle").textContent = `Welcome, ${currentUser.name}`;
    await refresh();
  } catch (e) {
  $("#welcomeTitle").textContent = "Session Error";
  msg(e.message, true);
  console.error("Dashboard authentication error:", e);
} 
  $("#logoutButton").onclick = async () => {
    await api("/auth/logout", { method: "POST" });
    location.href = "../login.html";
  };
  $("#refreshButton").onclick = () =>
    refresh().catch((e) => msg(e.message, true));
  $("#themeButton").onclick = () => {
    const d = document.documentElement;
    d.dataset.theme = d.dataset.theme === "dark" ? "light" : "dark";
  };
  if ($("#createUserForm"))
    $("#createUserForm").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await submitJson(e.target, "/users");
        showActivation(r);
        e.target.reset();
        msg("Account created.");
        await refresh();
      } catch (x) {
        msg(x.message, true);
      }
    };
  if ($("#createClientForm"))
    $("#createClientForm").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await submitJson(e.target, "/clients");
        showActivation(r);
        e.target.reset();
        msg("Client account created.");
        await refresh();
      } catch (x) {
        msg(x.message, true);
      }
    };
  if ($("#permissionManager"))
    $("#permissionManager").onchange = async (e) => {
      try {
        const rows = await api(`/managers/${e.target.value}/permissions`);
        const map = Object.fromEntries(
          rows.map((x) => [x.permission, Number(x.allowed) === 1]),
        );
        document
          .querySelectorAll("#permissionForm input[type=checkbox]")
          .forEach((c) => (c.checked = !!map[c.name]));
      } catch (x) {
        msg(x.message, true);
      }
    };
  if ($("#permissionForm"))
    $("#permissionForm").onsubmit = async (e) => {
      e.preventDefault();
      const d = {};
      e.target
        .querySelectorAll("input[type=checkbox]")
        .forEach((c) => (d[c.name] = c.checked));
      try {
        await api(`/managers/${$("#permissionManager").value}/permissions`, {
          method: "PUT",
          body: JSON.stringify({ permissions: d }),
        });
        msg("Permissions saved.");
      } catch (x) {
        msg(x.message, true);
      }
    };
  if ($("#createProjectForm"))
    $("#createProjectForm").onsubmit = async (e) => {
      e.preventDefault();
      try {
        await submitJson(e.target, "/projects");
        msg("Project created.");
        e.target.reset();
        await refresh();
      } catch (x) {
        msg(x.message, true);
      }
    };
  if ($("#createTaskForm"))
    $("#createTaskForm").onsubmit = async (e) => {
      e.preventDefault();
      try {
        await submitJson(e.target, "/tasks");
        msg("Task assigned.");
        e.target.reset();
        await refresh();
      } catch (x) {
        msg(x.message, true);
      }
    };
  if ($("#taskUploadForm"))
    $("#taskUploadForm").onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api(`/tasks/${fd.get("taskId")}/submissions`, {
          method: "POST",
          body: fd,
        });
        msg("Task file uploaded.");
        e.target.reset();
        await refresh();
      } catch (x) {
        msg(x.message, true);
      }
    };
  if ($("#clientUploadForm"))
    $("#clientUploadForm").onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api(`/projects/${fd.get("projectId")}/submissions`, {
          method: "POST",
          body: fd,
        });
        msg("Project files submitted.");
        e.target.reset();
        await refresh();
      } catch (x) {
        msg(x.message, true);
      }
    };
  if ($("#attendanceButton"))
    $("#attendanceButton").onclick = async () => {
      try {
        const r = await api("/attendance", { method: "POST", body: "{}" });
        msg(r.message);
      } catch (x) {
        msg(x.message, true);
      }
    };
});
