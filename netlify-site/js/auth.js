const API_BASE = "http://127.0.0.1:3000/api";
const form = document.getElementById("loginForm");
if (form)
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const message = document.getElementById("authMessage");
    message.textContent = "Signing in...";
    try {
      const response = await fetch(API_BASE + "/auth/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: document.getElementById("email").value,
          password: document.getElementById("password").value,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Login failed.");
      const routes = {
        owner: "portal/owner-dashboard.html",
        manager: "portal/manager-dashboard.html",
        employee: "portal/employee-dashboard.html",
        client: "portal/client-portal.html",
      };
      location.href = routes[data.user.role] || "index.html";
    } catch (err) {
      message.textContent = err.message;
    }
  });
