
(function () {
  const regInput = document.getElementById("checkReg");
  const phoneInput = document.getElementById("checkPhone");
  const button = document.getElementById("checkRegBtn");
  const status = document.getElementById("regStatus");

  if (!regInput || !phoneInput || !button || !status) return;

  function showStatus(message, type) {
    status.textContent = message;
    status.className = "msg " + (type || "");
  }

  button.addEventListener("click", async function () {
    const regNo = normReg(regInput.value);
    const phone = phoneInput.value.trim();

    if (!regNo || !phone) {
      showStatus(
        "Please enter both your matric number and registered WhatsApp number.",
        "err"
      );
      return;
    }

    if (!REGEX.test(regNo)) {
      showStatus("Check your matric number. " + REGMSG, "err");
      return;
    }

    if (phone.replace(/\D/g, "").length < 10) {
      showStatus("Please enter a valid WhatsApp number.", "err");
      return;
    }

    button.disabled = true;
    button.textContent = "Checking...";
    showStatus("Checking your registration details. Please wait...", "");

    try {
      const { data, error } = await sb.rpc(
        "check_my_registration",
        {
          p_reg_no: regNo,
          p_phone: phone
        }
      );

      if (error) throw error;

      if (data === true) {
        showStatus(
          "Registration confirmed! We found a registration matching those details. You do not need to register again. You can proceed to the Pay Dues page if you still need to make payment.",
          "ok"
        );
      } else {
        showStatus(
          "We couldn't find a registration matching both details. Please check your matric number and WhatsApp number. If you have registered before and still cannot confirm your status, contact an NAES-OAU executive before submitting another registration.",
          "err"
        );
      }
    } catch (error) {
      console.error("Registration status check:", error);
      showStatus(
        "We couldn't check your registration right now. Please try again shortly or contact an executive.",
        "err"
      );
    } finally {
      button.disabled = false;
      button.textContent = "Check Registration";
    }
  });
})();
