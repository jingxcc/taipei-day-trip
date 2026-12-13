import { checkLogInStatus } from "../shared/auth.js";
import { PLACEHOLDER_IMAGE } from "../shared/constants.js";

const DEFAULT_PAGE_NUM = 0;
const MIN_LOADING_DURATION_MS = 2000;
const LOADING_HIDE_GRACE_MS = 500;
const ATTRACTION_ERROR_MESSAGES = {
  default: "景點資料載入失敗，請稍後再試",
};

let attractionNextPageNum = DEFAULT_PAGE_NUM;
let loadingStartedAt = 0;
let loadingHideTimer;
const attractionContent = document.getElementById("attractionContent");
const attractionLoading = document.getElementById("attractionLoading");
const attractionSentinel = document.getElementById("attractionSentinel");
const footer = document.getElementById("footer");

const searchInput = document.getElementById("searchInput");
const searchBtn = document.getElementById("searchBtn");

const listBarList = document.getElementById("listBarList");
const listBarPrevBtn = document.getElementById("listBarPrevBtn");
const listBarNextBtn = document.getElementById("listBarNextBtn");
const listBar = document.querySelector(".list-bar");
const hero = document.querySelector(".hero");
let listBarScrollWidth = window.innerWidth * 0.5;

async function addAttractionItems(keyword, signal) {
  let url = new URL(`${window.location.origin}/api/attractions?`);
  const urlParams = new URLSearchParams(url.search);
  const paramValues = {
    page: attractionNextPageNum,
    keyword: keyword,
  };
  const isFirstPage = paramValues.page === DEFAULT_PAGE_NUM;

  urlParams.set("page", paramValues["page"]);
  if (keyword !== "") {
    urlParams.set("keyword", paramValues["keyword"]);
  }

  url += urlParams.toString();
  try {
    const response = await fetch(url, { signal });
    const result = await response.json();

    if (signal.aborted) {
      return;
    }

    if (!response.ok) {
      const error = new Error(ATTRACTION_ERROR_MESSAGES.default);
      error.status = response.status;
      throw error;
    }

    attractionNextPageNum = result["nextPage"];
    const fragment = document.createDocumentFragment();

    if (result["data"].length > 0) {
      result["data"].forEach((attraction) => {
        const card = document.createElement("div");

        card.innerHTML = `
              <a class="card" href="/attraction/${attraction.id}">
                <div class="card__image-block">
                  <img class="card__img" src="" alt="attraction" />
                  <div class="card__img-overlay weight-bold">
                    <span class="card__img-text">暫無圖片</span>
                  </div>
                  <div class="card__title body weight-bold">
                    <p 
                      class="card__title-text" 
                      title=""
                    >
                    </p>
                  </div>
                </div>
                <div class="card__info body">
                    <span></span>
                    <span></span>
                </div>
              
            `;
        const cardImgBlock = card.querySelector(".card__image-block");
        const cardImg = cardImgBlock.querySelector(".card__img");

        if (attraction["images"] !== null) {
          cardImg.onerror = () => {
            showPlaceholder(cardImgBlock);
          };

          cardImg.setAttribute("src", attraction["images"][0]);
        } else {
          showPlaceholder(cardImgBlock);
        }

        const cardTitleText = card.querySelector(".card__title-text");
        cardTitleText.setAttribute("title", attraction["attraction_name"]);
        cardTitleText.textContent = attraction["attraction_name"];

        const cardInfoSpans = card.querySelectorAll(".card__info > span");
        cardInfoSpans.forEach((cardInfoSpan, idx) => {
          if (idx === 0 && attraction["mrt"] !== null) {
            cardInfoSpan.textContent = attraction["mrt"].join("/");
          } else if (idx === 1) {
            cardInfoSpan.textContent = attraction["category"];
          }
        });
        fragment.appendChild(card);
      });

      attractionContent.appendChild(fragment);
    } else if (isFirstPage) {
      const attractionNoResult = document.createElement("div");
      const styleList = ["content"];
      attractionNoResult.classList.add(...styleList);
      attractionNoResult.textContent = "找不到資料";

      attractionContent.appendChild(attractionNoResult);
    }
  } catch (err) {
    if (signal.aborted) {
      return;
    }

    console.error(`Error: ${err}`);

    if (err.status) {
      throw err;
    }

    throw new Error(ATTRACTION_ERROR_MESSAGES.default);
  }
}

async function loadAttractionPage(
  attractionKeyword,
  signal,
  { showLoading = true } = {},
) {
  attractionContent.classList.remove("mb-40");
  if (showLoading) {
    clearTimeout(loadingHideTimer);
    if (attractionLoading.classList.contains("hidden")) {
      loadingStartedAt = performance.now();
      attractionLoading.classList.remove("hidden");
    }
  }

  try {
    await addAttractionItems(attractionKeyword, signal);
    if (!signal.aborted) {
      attractionContent.classList.toggle(
        "mb-40",
        attractionNextPageNum === null,
      );
    }
  } catch (err) {
    if (!signal.aborted) {
      attractionNextPageNum = null;
      attractionContent.textContent = err.message;
      attractionContent.classList.add("mb-40");
    }
  }

  if (signal.aborted) {
    return;
  }

  const hasNextPage = attractionNextPageNum !== null;
  const finishLoading = () => {
    attractionLoading.classList.add("hidden");
    footer.classList.toggle("hidden", hasNextPage);
  };

  if (!showLoading) {
    finishLoading();
    return;
  }

  const remainingTime =
    MIN_LOADING_DURATION_MS - (performance.now() - loadingStartedAt);
  // Give the observer a chance to start the next page before hiding the loading hint.
  const hideDelay = Math.max(
    remainingTime,
    hasNextPage ? LOADING_HIDE_GRACE_MS : 0,
  );
  if (hideDelay > 0) {
    loadingHideTimer = setTimeout(finishLoading, hideDelay);
  } else {
    finishLoading();
  }
}

function showPlaceholder(imageBlock) {
  imageBlock.classList.add("card__image-block--placeholder");

  imageBlock.querySelector(".card__img").src = PLACEHOLDER_IMAGE;
  imageBlock.querySelector(".card__img-overlay").classList.add("show");
}

// initialize the observer and controller to null
let attractionObserver = null;
let attractionSearchController = null;
async function startAttractionPagination(attractionKeyword, firstPageOptions) {
  attractionObserver?.disconnect();
  attractionSearchController?.abort();
  attractionSearchController = new AbortController();
  const { signal } = attractionSearchController;

  footer.classList.add("hidden");
  attractionContent.replaceChildren();
  attractionNextPageNum = DEFAULT_PAGE_NUM;
  await loadAttractionPage(attractionKeyword, signal, firstPageOptions);

  if (signal.aborted || attractionNextPageNum === null) {
    return;
  }

  const observerOptions = {
    root: null,
    rootMargin: "0px 0px 200px 0px",
    threshold: 0,
  };

  const observerScrollCallBack = async (entries, observer) => {
    if (signal.aborted || !entries.at(-1)?.isIntersecting) {
      return;
    }

    observer.unobserve(attractionSentinel);
    await loadAttractionPage(attractionKeyword, signal);

    // Check the new list end even if sentinel never left the observed area.
    if (!signal.aborted && attractionNextPageNum !== null) {
      observer.observe(attractionSentinel);
    }
  };

  attractionObserver = new IntersectionObserver(
    observerScrollCallBack,
    observerOptions,
  );
  attractionObserver.observe(attractionSentinel);
}

searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    startAttractionPagination(searchInput.value.trim());
  }
});

searchBtn.addEventListener("click", () => {
  startAttractionPagination(searchInput.value.trim());
});

async function addListBarItems() {
  const url = "/api/mrts";
  try {
    const response = await fetch(url);
    const result = await response.json();

    if (!response.ok) {
      const error = new Error("捷運站資料載入失敗");
      error.status = response.status;
      throw error;
    }

    if (!Array.isArray(result.data) || result.data.length === 0) {
      hideListBar();
      return;
    }

    const styleClass = ["list-bar__item", "body"];
    const fragment = document.createDocumentFragment();

    result.data.forEach((item) => {
      const listBarItem = document.createElement("button");
      listBarItem.classList.add(...styleClass);
      listBarItem.textContent = item;
      fragment.appendChild(listBarItem);
    });
    listBarList.appendChild(fragment);

    listBarScrollWidth = listBarList.clientWidth * 0.7;
  } catch (err) {
    console.error(`Error: ${err}`);
    hideListBar();
  }
}

function hideListBar() {
  listBar.classList.add("list-bar--hidden");
  hero.classList.replace("mb-40", "mb-20");
}

listBarPrevBtn.addEventListener("click", () => {
  listBarList.scrollLeft -= listBarScrollWidth;
});

listBarNextBtn.addEventListener("click", () => {
  listBarList.scrollLeft += listBarScrollWidth;
});

listBarList.addEventListener("click", (e) => {
  searchInput.value = e.target.textContent;

  startAttractionPagination(searchInput.value);
});

checkLogInStatus();

addListBarItems();
startAttractionPagination("", { showLoading: false });
