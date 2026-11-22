const API = "http://127.0.0.1:3000/api";
async function api(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    credentials: "include",
    ...options,
    headers: {
      ...(options.headers || {}),
      ...(options.body && !(options.body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}
async function loadWorkspace() {
  const root = document.getElementById("workspaceData");
  if (!root) return;
  try {
    const [{ user }, projects, tasks] = await Promise.all([
      api("/auth/me"),
      api("/projects"),
      api("/tasks"),
    ]);
    document.getElementById("workspaceGreeting").textContent =
      `Welcome, ${user.name} · ${user.role}`;
    root.innerHTML = `<div class="workspace-stats"><article><strong>${projects.length}</strong><span>Visible projects</span></article><article><strong>${tasks.length}</strong><span>Visible tasks</span></article></div>
      <h2>Projects</h2>${projects.length ? projects.map((p) => `<p>${escapeHtml(p.name)} <small>— ${escapeHtml(p.status || "planning")}</small></p>`).join("") : "<p>No projects assigned yet.</p>"}
      <h2>Tasks</h2>${tasks.length ? tasks.map((t) => `<p>${escapeHtml(t.title)} <small>— ${escapeHtml(t.status)}</small></p>`).join("") : "<p>No tasks assigned yet.</p>"}`;
  } catch (e) {
    root.textContent = e.message;
  }
}
function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
async function logout() {
  await api("/auth/logout", { method: "POST" });
  location.href = "../login.html";
}
document.addEventListener("DOMContentLoaded", loadWorkspace);
