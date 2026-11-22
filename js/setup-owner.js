document.getElementById("ownerSetupForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = document.getElementById("setupMessage");
  message.textContent = "Creating account...";
  try {
    const response = await fetch("http://127.0.0.1:3000/api/setup/owner", {
      method: "POST", headers: {"Content-Type":"application/json"},
      body: JSON.stringify({
        setupKey: document.getElementById("setupKey").value,
        name: document.getElementById("ownerName").value,
        email: document.getElementById("ownerEmail").value,
        password: document.getElementById("ownerPassword").value
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Setup failed.");
    message.textContent = data.message + " You can now sign in.";
  } catch (error) { message.textContent = error.message; }
});
