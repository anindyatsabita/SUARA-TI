const loginForm = document.querySelector("#login-form");
const loginName = document.querySelector("#login-name");
const loginEmail = document.querySelector("#login-email");
const loginPassword = document.querySelector("#login-password");
const loginPasswordToggle = document.querySelector("#login-password-toggle");
const loginFeedback = document.querySelector("#login-feedback");

const loginFields = [
  {
    input: loginName,
    error: document.querySelector("#login-name-error"),
    message: "Nama mahasiswa wajib diisi.",
    isInvalid: (input) => !input.value.trim(),
  },
  {
    input: loginEmail,
    error: document.querySelector("#login-email-error"),
    message: "Masukkan format email yang valid.",
    isInvalid: (input) => !input.value.trim() || !input.validity.valid,
  },
  {
    input: loginPassword,
    error: document.querySelector("#login-password-error"),
    message: "Password wajib diisi dan minimal 6 karakter.",
    isInvalid: (input) => input.value.length < 6,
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

  try {
    window.sessionStorage.setItem("suara-ti-demo-access", "granted");
  } catch {
    loginFeedback.textContent = "Browser tidak mengizinkan sesi demo. Akses ke Home tidak dilanjutkan.";
    loginFeedback.hidden = false;
    return;
  }

  loginFeedback.textContent = "Data valid. Membuka Home. Ini hanya simulasi, bukan autentikasi.";
  loginFeedback.hidden = false;
  const submitButton = loginForm.querySelector(".login-submit");
  submitButton.classList.add("is-pressed");
  window.setTimeout(() => window.location.replace("index.html"), 250);
});
