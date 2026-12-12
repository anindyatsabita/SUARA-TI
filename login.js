const loginForm = document.querySelector("#login-form");
const loginEmail = document.querySelector("#login-email");
const loginPassword = document.querySelector("#login-password");
const loginPasswordToggle = document.querySelector("#login-password-toggle");
const loginFeedback = document.querySelector("#login-feedback");

const loginFields = [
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
];

function validateLoginField(field) {
  const invalid = field.isInvalid(field.input);
  const inputWrap = field.input.closest("[data-login-input-wrap]");
  inputWrap.classList.toggle("is-invalid", invalid);
  field.input.setAttribute("aria-invalid", String(invalid));
  field.error.textContent = invalid ? field.message : "";
  return !invalid;
}

loginFields.forEach((field) => {
  field.input.addEventListener("input", () => {
    validateLoginField(field);
    loginFeedback.hidden = true;
  });
});

loginPasswordToggle.addEventListener("click", () => {
  const shouldShow = loginPassword.type === "password";
  loginPassword.type = shouldShow ? "text" : "password";
  loginPasswordToggle.setAttribute("aria-pressed", String(shouldShow));
  loginPasswordToggle.setAttribute("aria-label", shouldShow ? "Sembunyikan password" : "Tampilkan password");
});

loginForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const isValid = loginFields.map(validateLoginField).every(Boolean);
  loginFeedback.hidden = true;

  if (!isValid) {
    loginForm.querySelector('[aria-invalid="true"]').focus();
    return;
  }

  const submitButton = loginForm.querySelector(".login-submit");
  submitButton.classList.add("is-pressed");
  submitButton.disabled = true;
  fetch("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: loginEmail.value.trim(), password: loginPassword.value }),
  })
    .then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Login gagal. Silakan coba lagi.");
      window.location.replace("/index.html");
    })
    .catch((error) => {
      loginFeedback.textContent = error instanceof TypeError
        ? "Tidak dapat menghubungi server. Silakan coba lagi."
        : error.message || "Login gagal. Silakan coba lagi.";
      loginFeedback.hidden = false;
      loginPassword.value = "";
      loginPassword.focus();
      submitButton.disabled = false;
      submitButton.classList.remove("is-pressed");
    });
});
