const studentForm = document.querySelector("#student-login-form");
const adminForm = document.querySelector("#admin-login-form");
const loginEmail = document.querySelector("#login-email");
const loginPassword = document.querySelector("#login-password");
const adminEmail = document.querySelector("#admin-email");
const adminPassword = document.querySelector("#admin-password");
const loginPasswordToggle = document.querySelector("#login-password-toggle");
const loginFeedback = document.querySelector("#login-feedback");
const roleTabs = [...document.querySelectorAll("[data-login-role]")];
const loginForms = { student: studentForm, admin: adminForm };

const loginFields = {
  student: [
    {
      input: loginEmail,
      error: document.querySelector("#login-email-error"),
      message: "Masukkan format email yang valid.",
      isInvalid: (input) => !input.value.trim() || !input.validity.valid,
    },
    {
      input: loginPassword,
      error: document.querySelector("#login-password-error"),
      message: "Password harus berisi minimal 8 karakter.",
      isInvalid: (input) => input.value.length < 8,
    },
  ],
  admin: [
    {
      input: adminEmail,
      error: document.querySelector("#admin-email-error"),
      message: "Masukkan format email admin yang valid.",
      isInvalid: (input) => !input.value.trim() || !input.validity.valid,
    },
    {
      input: adminPassword,
      error: document.querySelector("#admin-password-error"),
      message: "Password admin harus berisi minimal 8 karakter.",
      isInvalid: (input) => input.value.length < 8,
    },
  ],
};

function validateLoginField(field) {
  const invalid = field.isInvalid(field.input);
  const inputWrap = field.input.closest("[data-login-input-wrap]");
  inputWrap.classList.toggle("is-invalid", invalid);
  field.input.setAttribute("aria-invalid", String(invalid));
  field.error.textContent = invalid ? field.message : "";
  return !invalid;
}

function showLoginForm(role, focusTab = false) {
  roleTabs.forEach((tab) => {
    const active = tab.dataset.loginRole === role;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    if (active && focusTab) tab.focus();
  });
  Object.entries(loginForms).forEach(([name, form]) => {
    form.hidden = name !== role;
  });
  loginFeedback.hidden = true;
}

Object.entries(loginFields).forEach(([role, fields]) => {
  fields.forEach((field) => {
    field.input.addEventListener("input", () => {
      validateLoginField(field);
      loginFeedback.hidden = true;
    });
  });
  loginForms[role].addEventListener("submit", async (event) => {
    event.preventDefault();
    const isValid = fields.map(validateLoginField).every(Boolean);
    loginFeedback.hidden = true;
    if (!isValid) {
      loginForms[role].querySelector('[aria-invalid="true"]').focus();
      return;
    }

    const submitButton = loginForms[role].querySelector(".login-submit");
    submitButton.classList.add("is-pressed");
    submitButton.disabled = true;
    try {
      const endpoint = role === "admin" ? "/auth/admin/login" : "/api/login";
      const body = role === "admin"
        ? { email: adminEmail.value.trim(), password: adminPassword.value }
        : { email: loginEmail.value.trim(), password: loginPassword.value };
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      let result;
      try {
        result = await response.json();
      } catch {
        throw new Error("Respons login tidak dapat dibaca. Silakan coba lagi.");
      }
      if (!response.ok) throw new Error(result.message || result.error || "Login gagal. Silakan coba lagi.");
      if (role === "admin") {
        sessionStorage.setItem("suara-ti-admin-session", JSON.stringify({
          token: result.token || "",
          name: result.nama || "",
          role: "admin",
        }));
        window.location.replace(new URL("admin/dashboard.html", window.location.href).href);
      } else {
        window.location.replace("/index.html");
      }
    } catch (error) {
      loginFeedback.textContent = error instanceof TypeError
        ? "Tidak dapat menghubungi server. Silakan coba lagi."
        : error.message || "Login gagal. Silakan coba lagi.";
      loginFeedback.hidden = false;
      if (role === "student") {
        loginPassword.value = "";
        loginPassword.focus();
      } else {
        adminPassword.focus();
      }
      submitButton.disabled = false;
      submitButton.classList.remove("is-pressed");
    }
  });
});

roleTabs.forEach((tab, index) => {
  tab.addEventListener("click", () => showLoginForm(tab.dataset.loginRole));
  tab.addEventListener("keydown", (event) => {
    let targetIndex = index;
    if (event.key === "ArrowRight") targetIndex = (index + 1) % roleTabs.length;
    else if (event.key === "ArrowLeft") targetIndex = (index - 1 + roleTabs.length) % roleTabs.length;
    else if (event.key === "Home") targetIndex = 0;
    else if (event.key === "End") targetIndex = roleTabs.length - 1;
    else return;
    event.preventDefault();
    showLoginForm(roleTabs[targetIndex].dataset.loginRole, true);
  });
});

loginPasswordToggle.addEventListener("click", () => {
  const shouldShow = loginPassword.type === "password";
  loginPassword.type = shouldShow ? "text" : "password";
  loginPasswordToggle.setAttribute("aria-pressed", String(shouldShow));
  loginPasswordToggle.setAttribute("aria-label", shouldShow ? "Sembunyikan password" : "Tampilkan password");
});

showLoginForm("student");
