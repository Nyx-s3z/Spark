// Fills #authSlot with Log in / Sign up, or the username and a Log out button.
(async () => {
  const slot = document.getElementById("authSlot");
  if (!slot) return;
  const make = (tag, cls, text, extra = {}) => Object.assign(document.createElement(tag), { className: cls, textContent: text, ...extra });
  let user = null;
  try { const r = await fetch("/api/me", { credentials: "same-origin" }); if (r.ok) user = (await r.json()).user; } catch {}
  slot.replaceChildren();
  if (user) {
    const out = make("button", "", "Log out");
    out.onclick = async () => { await fetch("/api/logout", { method: "POST" }); location.reload(); };
    slot.append(make("span", "text-sm text-[#a49fc0] whitespace-nowrap", "⚡ " + user.username), out);
  } else {
    slot.append(
      make("a", "px-3 py-2 text-sm rounded-xl text-[#ece9f6] hover:bg-white/10 transition", "Log in", { href: "account.html" }),
      make("a", "px-4 py-2 text-sm font-bold rounded-xl bg-gradient-to-r from-amber-400 to-rose-400 text-[#190b08] hover:scale-105 transition", "Sign up", { href: "account.html?mode=signup" })
    );
  }
})();
