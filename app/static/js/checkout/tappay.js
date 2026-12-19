// tappay
import {
  checkValidEmail,
  checkValidPhoneNumber,
  getLastPathSegment,
} from "../shared/utils.js";
import env from "../shared/env.js";
import { hideLoader, showLoader } from "../shared/loading.js";
import { getAuthHeaders } from "../shared/auth.js";
import { checkoutBooking } from "./checkout.js";

const TP_APP_ID = env.TP_APP_ID;
const TP_API_KEY = env.TP_API_KEY;

const MESSAGES = {
  emptyContact: "請填寫必要資訊",
  invalidBookingId: "預訂編號無效，請返回購物車重新選擇",
  requestFailed: "付款請求失敗，請稍後再試",
  paymentFailed: "付款失敗，請重新付款",
  paymentUnconfirmed: "付款結果尚未確認，請勿重新付款。\n請至我的訂單查看狀態。",
  paymentSucceeded: "此行程已付款，請至我的訂單查看。",
};

const confirmBtn = document.getElementById("confirmBtn");
const paymentResultDialog = document.getElementById("paymentResultDialog");
let paymentDialogShown = false;
const paymentState = {
  canGetPrime: false,
  isSubmitting: false,
  canRetry:
    checkoutBooking !== null &&
    (checkoutBooking.order === null ||
      checkoutBooking.order?.status === "FAILED"),
  orderStatus: checkoutBooking?.order?.status,
  orderNumber: checkoutBooking?.order?.number,
  showPaymentFailure: false,
};

TPDirect.setupSDK(TP_APP_ID, TP_API_KEY, "sandbox");
let TP_fields = {
  number: {
    // css selector
    element: "#card-number",
    placeholder: "**** **** **** ****",
  },
  expirationDate: {
    // DOM object
    element: document.getElementById("card-expiration-date"),
    placeholder: "MM / YY",
  },
  ccv: {
    element: "#card-ccv",
    placeholder: "CVV",
  },
};

TPDirect.card.setup({
  fields: TP_fields,
  styles: {
    // Style all elements
    input: {
      color: "gray",
      "line-height": "13.3px",
    },
    // Styling ccv field
    "input.ccv": {
      "font-size": "16px",
    },
    // Styling expiration-date field
    "input.expiration-date": {
      "font-size": "16px",
    },
    // Styling card-number field
    "input.card-number": {
      "font-size": "16px",
    },
    // style focus state
    ":focus": {
      color: "black",
    },
    // style valid state
    ".valid": {
      color: "green",
    },
    // style invalid state
    ".invalid": {
      color: "red",
    },
    // Media queries
    // Note that these apply to the iframe, not the root window.
    "@media screen and (max-width: 400px)": {
      input: {
        color: "orange",
      },
    },
  },
  // 此設定會顯示卡號輸入正確後，會顯示前六後四碼信用卡卡號
  isMaskCreditCardNumber: true,
  maskCreditCardNumberRange: {
    beginIndex: 99,
    endIndex: 99,
  },
});

function updateConfirmButtonState() {
  const isCardNotReady = !paymentState.canGetPrime;

  confirmBtn.disabled =
    isCardNotReady || paymentState.isSubmitting || !paymentState.canRetry;
}

function displayPaymentStatus() {
  const blocked = !paymentState.canRetry;
  document
    .getElementById("paymentStatus")
    .classList.toggle("hidden", !blocked && !paymentState.showPaymentFailure);
  document.getElementById("paymentStatusLink").classList.toggle("hidden", !blocked);
  document.getElementById("paymentStatusMessage").textContent = blocked
    ? paymentState.orderStatus === "PAID"
      ? MESSAGES.paymentSucceeded
      : "付款結果待確認，請勿重新付款。"
    : paymentState.showPaymentFailure
      ? MESSAGES.paymentFailed
      : "";
  document.querySelector(".confirm-info__btn-text").textContent = blocked
    ? paymentState.orderStatus === "PAID"
      ? "已付款"
      : "付款結果待確認"
    : "確認訂購並付款";
}

function showPaymentUnconfirmedDialog() {
  if (paymentDialogShown) return;
  paymentDialogShown = true;
  document.getElementById("paymentResultMessage").textContent =
    MESSAGES.paymentUnconfirmed;
  const orderMessage = document.getElementById("paymentResultOrder");
  orderMessage.textContent = paymentState.orderNumber
    ? `訂單編號：${paymentState.orderNumber}`
    : "";
  orderMessage.classList.toggle("hidden", !paymentState.orderNumber);
  paymentResultDialog.showModal();
}

["paymentResultCloseBtn", "paymentResultStayBtn"].forEach((id) => {
  document
    .getElementById(id)
    .addEventListener("click", () => paymentResultDialog.close());
});
paymentResultDialog.addEventListener("close", () => {
  document.getElementById("paymentStatusLink").focus();
});

// Initial state
updateConfirmButtonState();
displayPaymentStatus();
if (checkoutBooking && !paymentState.canRetry) showPaymentUnconfirmedDialog();

// Returning from the browser's back/forward cache must recheck server state.
window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    paymentState.canRetry = false;
    updateConfirmButtonState();
    window.location.reload();
  }
});

TPDirect.card.onUpdate(function (update) {
  paymentState.canGetPrime = update.canGetPrime;
  updateConfirmButtonState();
});

// get prime
function getTPPrime() {
  return new Promise((resolve, reject) => {
    TPDirect.card.getPrime((result) => {
      if (result.status !== 0) {
        reject(new Error(result.msg || MESSAGES.requestFailed));
        return;
      }

      resolve(result.card.prime);
    });
  });
}

async function createOrdersAndPay(requestBody) {
  const response = await fetch("/api/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    body: JSON.stringify(requestBody),
  });

  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result?.message || MESSAGES.paymentUnconfirmed);
    error.code = result?.code;
    error.retryable = result?.retryable === true;
    error.order = result?.data;
    throw error;
  }
  return result;
}

confirmBtn.addEventListener("click", async () => {
  if (confirmBtn.disabled) return;

  const contact = {
    name: document.querySelector(".info-form__name").value.trim(),
    email: document.querySelector(".info-form__email").value.trim(),
    phone: document.querySelector(".info-form__phone").value.trim(),
  };

  const hasEmptyContactField = Object.values(contact).some(
    (value) => value === "",
  );
  if (hasEmptyContactField) {
    alert(MESSAGES.emptyContact);
    return;
  }

  const bookingId = Number(getLastPathSegment(window.location.pathname));
  if (!Number.isSafeInteger(bookingId) || bookingId <= 0) {
    alert(MESSAGES.invalidBookingId);
    return;
  }
  const emailResult = checkValidEmail(contact.email);
  if (emailResult.error) {
    alert(emailResult.message);
    return;
  }
  const phoneResult = checkValidPhoneNumber(contact.phone);
  if (phoneResult.error) {
    alert(phoneResult.message);
    return;
  }

  paymentState.isSubmitting = true;
  paymentState.showPaymentFailure = false;
  updateConfirmButtonState();
  displayPaymentStatus();

  showLoader();
  let paymentRequestStarted = false;
  let paymentSucceeded = false;
  let bookingUnavailable = false;
  try {
    const prime = await getTPPrime();

    // After sending, only an explicit backend result can make retry safe.
    paymentRequestStarted = true;
    paymentState.canRetry = false;
    const result = await createOrdersAndPay({ bookingId, prime, contact });
    const order = result?.data;
    if (!order?.number || !Number.isInteger(order.payment?.status)) {
      throw new Error(MESSAGES.paymentUnconfirmed);
    }
    paymentState.orderStatus = order.status;
    paymentState.orderNumber = order.number;
    if (order.status === "PAID" && order.payment.status === 0) {
      paymentSucceeded = true;
      const params = new URLSearchParams({ number: result.data.number });
      window.location.href = `/thankyou?${params.toString()}`;
    } else if (order.status === "FAILED" && order.payment.status !== 0) {
      paymentState.canRetry = true;
      paymentState.showPaymentFailure = true;
      alert(result.data.payment.message || MESSAGES.paymentFailed);
    } else {
      throw new Error(MESSAGES.paymentUnconfirmed);
    }
  } catch (error) {
    bookingUnavailable =
      error.code === "BOOKING_NOT_FOUND" || error.code === "BOOKING_EXPIRED";
    paymentState.canRetry = !paymentRequestStarted || error.retryable === true;
    if (error.order) {
      paymentState.orderStatus = error.order.status;
      paymentState.orderNumber = error.order.number;
    }
    if (bookingUnavailable || paymentState.canRetry) {
      alert(error.message || MESSAGES.requestFailed);
    }
  } finally {
    hideLoader();

    paymentState.isSubmitting = false;
    updateConfirmButtonState();
    if (bookingUnavailable) {
      window.location.reload();
    } else {
      displayPaymentStatus();
      if (!paymentState.canRetry && !paymentSucceeded) {
        showPaymentUnconfirmedDialog();
      }
    }
  }
});
