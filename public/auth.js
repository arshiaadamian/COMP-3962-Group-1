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

let pendingEmail = "";    // email waiting for its confirmation code
let pendingPassword = ""; // kept in memory so we can sign them in right after confirming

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
  if (type === "error") shake(document.querySelector(".auth-card"));
}

// A small sideways shake that says "that didn't work" (skipped with reduced motion).
function shake(el) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !el.animate) return;
  const x = (px) => ({ transform: `translateX(${px}px)` });
  el.animate([x(0), x(-4), x(4), x(-4), x(4), x(-4), x(4), x(0)], { duration: 320, easing: "ease-in-out" });
}
function clearMessage(form) {
  showMessage(form, "");
}

function setBusy(form, busy) {
  form.querySelectorAll("button, input").forEach((el) => (el.disabled = busy));
}

// ---- Sign in ---------------------------------------------------------------
// Ask the server to sign in. Returns { res, data } so callers can handle errors.
async function requestSignIn(email, password) {
  const res = await fetch("/api/aws/signin", {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({email: email, password: password})
  })
  const data = await res.json();
  return { res, data };
}

// Save the Cognito tokens for index.html to read, then go there.
// Returns false if Cognito didn't hand back tokens (e.g. it wants a challenge answered).
function startSession(data) {
  const result = data.response && data.response.AuthenticationResult;
  if (!result) return false;
  try {
    sessionStorage.setItem("idToken", result.IdToken);
    sessionStorage.setItem("accessToken", result.AccessToken);
  } catch {}
  location.href = "index.html";
  return true;
}

forms.signin.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const email = form.email.value.trim();
  const password = form.password.value;

  if (!email || !password) return setStatus(form, "Enter your email and password.", true);

  setBusy(form, true);
  setStatus(form, "Signing in…");
  try {
    const { res, data } = await requestSignIn(email, password);

    if(res.ok){
      if (!startSession(data)) showMessage(form, "Sign in needs another step that this page doesn't handle yet.", "error");
    } else if (data.error === "UserNotConfirmedException") {
      // Signed up but never entered the code: send them to the code step.
      pendingEmail = email;
      pendingPassword = password;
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
      pendingPassword = password;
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
      // Account is confirmed in Cognito: now create the user's row in DynamoDB.
      setStatus(form, "Setting up your account…");
      const dbRes = await fetch("/api/aws/dynamoDB/putItem", {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email: pendingEmail})
      })
      const dbData = await dbRes.json();

      // Sign them straight in, which takes them to index.html.
      if (dbRes.ok) {
        setStatus(form, "Signing you in…");
        const signin = await requestSignIn(pendingEmail, pendingPassword);
        if (signin.res.ok && startSession(signin.data)) return;
      }

      // Auto sign-in didn't happen: fall back to the sign-in form with the email filled in.
      forms.signin.email.value = pendingEmail;
      forms.signup.reset();
      pendingEmail = "";
      pendingPassword = "";
      showForm("signin");
      forms.signin.password.focus();
      if (dbRes.ok) {
        showMessage(forms.signin, data.message + " You can sign in now.", "success");
      } else {
        // Cognito already confirmed them, so they can still sign in; flag the DB problem.
        showMessage(forms.signin, "Account confirmed, but saving your profile failed: " + dbData.error_message, "error");
      }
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
  pendingPassword = "";
  showForm("signup");
});
