// Sign in / sign up / confirm page. Everything lives on this one page; we just
// show one form at a time. The submit handlers below are where Cognito gets
// wired in (look for the TODOs); everything else is just UI.
const tabBar = document.querySelector(".auth-tabs");
const tabs = {
  signin: document.getElementById("tab-signin"),
  signup: document.getElementById("tab-signup"),
};
const forms = {
  signin: document.getElementById("signin-form"),
  signup: document.getElementById("signup-form"),
  confirm: document.getElementById("confirm-form"),
};
const confirmEmailEl = document.getElementById("confirm-email");

let pendingEmail = ""; // email waiting for its confirmation code

// Show one form and hide the others. The tabs are hidden on the confirm step.
function showForm(name) {
  for (const [key, form] of Object.entries(forms)) {
    form.hidden = key !== name;
    setStatus(form, "");
  }
  for (const [key, tab] of Object.entries(tabs)) {
    const active = key === name;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
  }
  tabBar.hidden = name === "confirm";
  forms[name].querySelector("input").focus();
  history.replaceState(null, "", "#" + name);
}

tabs.signin.addEventListener("click", () => showForm("signin"));
tabs.signup.addEventListener("click", () => showForm("signup"));
if (location.hash === "#signup") showForm("signup");

function setStatus(form, message, isError = false) {
  const el = form.querySelector(".status");
  el.textContent = message;
  el.classList.toggle("error", isError);
}

// Each form has its own message box: <output name="message">.
// Read it with form.message.value, set it with showMessage().
// type: "success" (mint), "error" (red) or "info" (grey). An empty text hides it.
// Example: showMessage(form, data.message, res.ok ? "success" : "error");
function showMessage(form, text, type = "info") {
  form.message.value = text;
  form.message.className = "auth-message " + type;
}
function clearMessage(form) {
  showMessage(form, "");
}

function setBusy(form, busy) {
  form.querySelectorAll("button, input").forEach((el) => (el.disabled = busy));
}

// ---- Sign in ---------------------------------------------------------------
forms.signin.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const email = form.email.value.trim();
  const password = form.password.value;

  if (!email || !password) return setStatus(form, "Enter your email and password.", true);

  setBusy(form, true);
  setStatus(form, "Signing in…");
  try {
    const res = await fetch("/api/aws/signin", {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({email: email, password: password})
    })
    const data = await res.json();

    if(res.ok){
      showMessage(form, data.message, "success");
      // data.response.AuthenticationResult holds the tokens (IdToken, AccessToken, ...)
      // if you want to store them or redirect to the app from here.
    } else if (data.error === "UserNotConfirmedException") {
      // Signed up but never entered the code: send them to the code step.
      pendingEmail = email;
      goToConfirm();
      showMessage(forms.confirm, "Your account isn't confirmed yet. Enter the code from your email.", "info");
    } else {
      showMessage(form, data.error_message, "error");
    }
  } catch (err) {
    showMessage(form, "Could not reach the server. Try again.", "error");
  } finally {
    setStatus(form, "");
    setBusy(form, false);
  }
});

// ---- Sign up ---------------------------------------------------------------
forms.signup.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const email = form.email.value.trim();
  const password = form.password.value;
  const confirmPassword = form.confirmed_password.value;
  const message = form.message; // the <output name="message"> in this form

  if (!email || !password || !confirmPassword) return setStatus(form, "Fill in every field.", true);
  if (password.length < 8) return setStatus(form, "Password must be at least 8 characters.", true);
  if (password !== confirmPassword) return setStatus(form, "Passwords don't match.", true);

  setBusy(form, true);
  setStatus(form, "Creating account…");
  try {
    const res = await fetch("/api/aws/signup", {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({email: email, password: password, confirmed_password: confirmPassword})
    })
    const data = await res.json();

    if(res.ok){
      // Go to the code step and show the success message there.
      pendingEmail = email;
      goToConfirm();
      showMessage(forms.confirm, data.message, "success");
    } else {
      showMessage(form, data.error, "error");
    }
  } catch (err) {
    showMessage(form, "Could not reach the server. Try again.", "error");
  } finally {
    setStatus(form, "");
    setBusy(form, false);
  }
});

// ---- Confirm sign up -------------------------------------------------------
function goToConfirm() {
  confirmEmailEl.textContent = pendingEmail;
  forms.confirm.reset();
  showForm("confirm");
}

forms.confirm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const code = form.confirmation_code.value.trim();

  if (!code) return setStatus(form, "Enter the code from your email.", true);

  setBusy(form, true);
  setStatus(form, "Confirming…");
  try {
    const res = await fetch("/api/aws/confirm_code", {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({email: pendingEmail, confirmation_code: code})
    })
    const data = await res.json();

    if(res.ok){
      // Done: send them to sign in with their email already filled in.
      forms.signin.email.value = pendingEmail;
      forms.signup.reset();
      pendingEmail = "";
      showForm("signin");
      forms.signin.password.focus();
      showMessage(forms.signin, data.message + " You can sign in now.", "success");
    } else {
      showMessage(form, data.error, "error");
    }
  } catch (err) {
    showMessage(form, "Could not reach the server. Try again.", "error");
  } finally {
    setStatus(form, "");
    setBusy(form, false);
  }
});

document.getElementById("resend-code").addEventListener("click", async () => {
  const form = forms.confirm;
  setBusy(form, true);
  setStatus(form, "Sending a new code…");
  try {
    // TODO: Cognito resend code goes here, e.g. await resendSignUpCode(pendingEmail);
    console.log("resend code", { email: pendingEmail });
    setStatus(form, "New code sent. Check your email.");
  } catch (err) {
    setStatus(form, err.message || "Could not resend the code.", true);
  } finally {
    setBusy(form, false);
  }


});

document.getElementById("back-to-signup").addEventListener("click", () => {
  pendingEmail = "";
  showForm("signup");
});
