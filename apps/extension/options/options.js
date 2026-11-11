const $ = (id) => document.getElementById(id);

async function load() {
  const { englishCloud } = await chrome.storage.sync.get("englishCloud");
  const s = englishCloud || {};
  $("apiBaseUrl").value = s.apiBaseUrl || "http://localhost:3000";
  $("enabled").checked = s.enabled !== false;
  $("showAllHighlights").checked = Boolean(s.showAllHighlights);
  await refreshMe();
}

async function saveSettings() {
  const englishCloud = {
    apiBaseUrl: $("apiBaseUrl").value.trim().replace(/\/$/, ""),
    enabled: $("enabled").checked,
    showAllHighlights: $("showAllHighlights").checked,
  };
  await chrome.storage.sync.set({ englishCloud });
  $("status").textContent = "Saved.";
}

async function refreshMe() {
  try {
    const res = await chrome.runtime.sendMessage({ action: "ecMe" });
    if (res?.ok && res.user) {
      $("status").textContent = `${res.user.username} · ${res.user.base_level}`;
    } else {
      $("status").textContent = res?.error || "Not logged in";
    }
  } catch (e) {
    $("status").textContent = e instanceof Error ? e.message : String(e);
  }
}

$("save").addEventListener("click", () => void saveSettings());
$("logout").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ action: "ecLogout" });
  $("status").textContent = "Logged out";
});
$("login").addEventListener("click", async () => {
  await saveSettings();
  const res = await chrome.runtime.sendMessage({
    action: "ecLogin",
    value: {
      username: $("username").value.trim(),
      password: $("password").value,
    },
  });
  if (res?.ok) {
    $("password").value = "";
    $("status").textContent = `${res.user.username} · ${res.user.base_level}`;
  } else {
    $("status").textContent = res?.error || "Login failed";
  }
});

void load();
