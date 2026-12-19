# 訂單與付款流程

目前一次結帳處理一筆 booking。後端依登入者與 booking 取得行程和金額，先保存 `PENDING` 訂單，再呼叫 TapPay，最後依付款結果更新訂單狀態。只有確認付款成功且資料庫更新完成後，前端才導向付款結果頁。

## API 與頁面流程總覽

藍色節點由 `booking.py` 處理，綠色節點由 `order.py` 處理。路徑中的 `{booking_id}` 代表預訂編號，`{order_no}` 代表訂單編號。

```mermaid
flowchart TD
    Prices["景點頁｜查詢時段與價格<br/>GET /api/booking-prices?date=YYYY-MM-DD"]
    Prices -->|加入購物車| Add["景點頁｜建立預訂<br/>POST /api/booking"]
    Add --> Cart["購物車｜載入預訂列表<br/>GET /api/bookings"]
    Cart -->|刪除行程| Remove["購物車｜刪除預訂<br/>DELETE /api/booking/{booking_id}"]
    Cart -->|選擇一筆行程結帳| Checkout["結帳頁｜載入預訂與訂單狀態<br/>GET /api/booking/{booking_id}"]
    Checkout -->|確認訂購並付款| Pay["結帳頁｜建立或重開訂單並付款<br/>POST /api/orders"]
    Pay -->|付款成功| Confirm["付款結果頁｜確認單筆訂單狀態<br/>GET /api/orders/{order_no}"]
    Pay -->|付款失敗| Retry[留在結帳頁，可重新付款]
    Pay -->|付款結果待確認| Wait[留在結帳頁，停用付款按鈕]
    Wait -->|點選「查看我的訂單」| Orders["我的訂單｜載入訂單列表<br/>GET /api/orders"]

    classDef booking fill:#D9EAF7,stroke:#3978A8,color:#162D40
    classDef order fill:#DDF2D8,stroke:#478653,color:#183B24
    class Prices,Add,Cart,Remove,Checkout booking
    class Pay,Confirm,Orders order
```

結帳頁會驗證預訂兩次。進入頁面時，`GET /api/booking/{booking_id}` 取得本人的預訂資料。按下付款後，`POST /api/orders` 會再次確認預訂仍存在、屬於本人且行程日期未過，才繼續處理付款。

## 從預訂到付款

```mermaid
flowchart TD
    A[登入後在景點頁選擇日期與時段] --> B[建立 booking]
    B --> C[購物車選擇一筆預訂]
    C --> D[進入 checkout 頁面並載入本人預訂]
    D --> E[填寫聯絡資訊及信用卡資料]
    E --> F[TapPay SDK 取得 prime]
    F --> G[後端驗證資料並保存 PENDING 訂單]
    G --> H[呼叫 TapPay 付款]
    H -->|回覆通過格式檢查| I{TapPay 回覆中的 status}
    I -->|等於 0| J[更新訂單狀態為 PAID 並刪除 booking]
    J -->|資料庫交易 commit 成功| K[前端導向付款結果頁]
    K --> L[付款結果頁透過 API 查詢本人訂單]
    L --> P[訂單狀態為 PAID 才顯示成功畫面]
    I -->|不等於 0| M[更新訂單狀態為 FAILED 並保留 booking]
    M -->|資料庫交易 commit 成功| N[停留在 checkout 頁面顯示失敗訊息]
    N --> E
    H -->|逾時或回覆無法判讀| O[後端保留 PENDING 訂單並回傳錯誤訊息]
    O --> Q[留在 checkout 頁面，停用付款按鈕，彈出視窗提醒使用者查看訂單]
    J -->|更新訂單、刪除 booking 或 commit 失敗| R[後端嘗試 rollback 並回傳錯誤訊息]
    M -->|更新訂單或 commit 失敗| R
    R --> Q
```

圖中的 `status` 指 TapPay 付款 API 回覆 JSON 內的欄位，程式以 `payment_result["status"]` 讀取。後端先確認 HTTP 為 `200`、回覆為 JSON 物件且 `status` 為整數，再依其是否為 `0` 決定付款結果；這與本站資料庫的 `order_status`（`PENDING`、`PAID`、`FAILED`）是不同欄位。

資料庫交易 `commit` 成功，表示後端已透過 `my_conn.commit()` 保存這次交易的變更。

付款結果頁（`/thankyou?number={order_no}`）透過 `thankyou.js` 呼叫訂單 API，查詢登入者的指定訂單；訂單狀態為 `PAID` 才顯示成功畫面。

圖中資料庫操作失敗時，後端會嘗試 rollback。交易未提交且 rollback 成功時，訂單維持先前已保存的 `PENDING`。

### 為什麼送出付款後，畫面仍停在結帳頁，卻不能再按付款？

使用者按下「確認訂購並付款」後，結帳頁的 `tappay.js` 會先向 TapPay 取得 `prime`，再透過 `POST /api/orders` 請本站後端建立訂單並付款。後端向 TapPay 送出付款請求後，可能遇到以下兩種問題。

| 後端遇到的問題                                    | 後端回傳的錯誤訊息（`message`） |
| ------------------------------------------------- | ------------------------------- |
| TapPay 逾時或回覆無法判讀，後端無法確認是否扣款   | 付款結果尚未確認，請勿重新付款  |
| TapPay 已回覆付款結果，但後端無法將結果存入資料庫 | 訂單處理發生問題，請勿重新付款  |

這兩種情況都可能已經扣款。為了避免重複扣款，後端會在回應中附上訂單編號（`data.number`），並用 `retryable: false` 告訴前端這次不能重新付款。

**使用者會看到什麼？** 結帳頁會停用付款按鈕，並在彈出視窗中顯示訂單編號。兩種錯誤都使用前端寫好的同一段提示（`MESSAGES.paymentUnconfirmed`），視窗不會直接顯示上表的後端訊息。

> 付款結果尚未確認，請勿重新付款。請至我的訂單查看狀態。

**前端怎麼知道要停用按鈕？** 以 TapPay 逾時為例，本站後端會回傳 HTTP `504`，以下是回應內容的範例。

```json
{
  "error": true,
  "code": "PAYMENT_PENDING",
  "message": "付款結果尚未確認，請勿重新付款",
  "retryable": false,
  "data": { "number": "ORD-20261215-00000000000", "status": "PENDING" }
}
```

在這個範例中，`tappay.js` 讀到 `retryable: false`，因此讓付款按鈕維持停用，並呼叫 `showPaymentUnconfirmedDialog()` 顯示付款待確認提示與訂單編號（`data.number`）。

### 預訂與購物車

- 新增 booking 時，後端依日期與時段查詢 `booking_price`，預設人數為 1。
- 行程日期以 `Asia/Taipei` 判斷；允許今天與未來日期，不允許過去日期。目前沒有依當日時段是否已過而限制付款。
- 購物車只顯示本人、日期尚未過期，且尚未產生任何訂單的 booking。
- 使用者選擇一筆 booking 後進入 `/checkout/{booking_id}`。checkout 會重新查詢本人預訂；不存在或非本人資料回 `404`，日期已過回 `400`。

只要建立過訂單，無論是 `PENDING`、`PAID` 或 `FAILED`，該 booking 都不再出現在購物車。付款失敗後若已離開 checkout，可從 `/orders` 的重新付款入口返回。

## 結帳資料的來源與驗證

前端透過 `POST /api/orders` 將 `bookingId`、`prime` 與聯絡資訊送到本站後端。後端驗證資料後，依付款情況處理訂單。

1. 首次付款時，建立 `PENDING` 訂單。
2. 重新付款時，將原訂單從 `FAILED` 改回 `PENDING`。

儲存訂單後，後端再向 TapPay 發送付款請求。

前端送到本站後端的 JSON 如下，登入 token 放在 `Authorization: Bearer <token>`：

```json
{
  "bookingId": 123,
  "prime": "<本次透過 TapPay SDK 取得的 prime>",
  "contact": {
    "name": "王小明",
    "email": "test@test.com",
    "phone": "0912345678"
  }
}
```

| 資料                      | 來源與處理方式                                                                                                                                                 |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 使用者身分                | 後端驗證 JWT 後，從 JWT 的 `id` 欄位取出使用者 ID，作為 `user_id`                                                                                              |
| booking 歸屬              | 後端用前端傳入的 `bookingId` 和 JWT 中取得的 `user_id` 查詢 `booking` 資料表，確認這筆預訂屬於登入者                                                           |
| 景點 ID、日期、時段、人數 | 後端從 `booking` 資料表取得景點 ID、日期與人數。時段則透過 `booking.booking_price_id` 找到對應的 `booking_price` 資料列，將其 `time` 值存到 `order.visit_time` |
| 付款金額                  | 後端從 `booking_price` 資料表取得價格，確認價格適用於行程日期，且金額為正整數台幣                                                                              |
| 聯絡資訊                  | 前端送出前以 JavaScript 檢查必填欄位、Email 和手機格式。後端檢查各欄位去除首尾空白後是否有值，以及是否超過字數上限                                             |
| TapPay 付款代碼 `prime`   | 使用者在 TapPay 提供的欄位輸入卡號、有效期限與安全碼。前端透過 TapPay SDK 取得 `prime`，送到本站後端，由後端帶著這個代碼向 TapPay 發送付款請求                 |

以下午行程為例，後端將 `booking_price.time` 的值 `afternoon` 存入 `order.visit_time`，訂單頁會將它顯示為 `13:00 - 16:00`。

### 結帳請求的欄位檢查

- **表單欄位**設定姓名最多 50 字、Email 最多 255 字、手機號碼長度為 10 碼。
- **送出前**，`tappay.js` 會檢查聯絡欄位是否已填寫、Email 格式是否正確，並呼叫 `checkValidPhoneNumber()`，確認手機號碼是 `09` 開頭的 10 位數字。
- **後端收到請求後**，檢查 `bookingId` 是否為正整數、`prime` 是否為非空白字串，以及 `contact` 的姓名、Email、電話去除首尾空白後是否有值且分別在 50、255、20 字以內。欄位須與上方 JSON 範例一致。格式不符、缺少欄位或多送 `price`、`trip` 等欄位時，後端會回傳 HTTP `400`。

目前金額直接使用 `booking_price.price`，沒有乘上 `guest_count`。若未來支援多人計價，需要一起調整金額規則。

## 訂單狀態與重新付款

```mermaid
stateDiagram-v2
    direction TB
    [*] --> PENDING: 建立訂單
    PENDING --> PAID: 付款成功並存檔
    PENDING --> FAILED: 付款失敗並存檔
    FAILED --> PENDING: 重新付款
    PAID --> [*]
```

圖中的「存檔」指後端已將 TapPay 回覆的付款結果成功提交至資料庫。付款結果不明或結果存檔失敗時，訂單維持 `PENDING`，必須先釐清原付款結果，不可直接重新付款。

以下狀態屬於 `order.order_status`；`booking` 保存預訂資料，本身沒有這三種付款狀態。

| 訂單狀態  | 意義                                                        | 付款流程對 `booking` 的處理      | 能否重新付款                                   |
| --------- | ----------------------------------------------------------- | -------------------------------- | ---------------------------------------------- |
| `PENDING` | 已保存訂單與聯絡資訊，付款正在處理或結果尚未確認            | 保留對應預訂                     | 不允許，必須先釐清原付款結果                   |
| `PAID`    | TapPay 回覆成功，且後端已保存付款結果                       | 與訂單更新一起提交，刪除對應預訂 | 不允許                                         |
| `FAILED`  | TapPay 有效回覆中的 status 為非零整數，且後端已保存失敗結果 | 保留對應預訂                     | 對應預訂通過後端驗證後，允許沿用原訂單重新付款 |

重新付款時，後端會確認對應的 `booking` 仍存在、屬於登入者、行程日期未過，且行程日期落在該預訂所引用的 `booking_price` 適用期間內（`start_date` 至 `end_date`，`end_date` 為空代表無截止日期）。驗證通過後，沿用原本的 `order.id` 與 `order_no`，將原訂單由 `FAILED` 改回 `PENDING`，再呼叫 TapPay。

### 重新付款

1. 付款失敗後，使用者可留在原 checkout 頁面重新付款，或在訂單頁面（`/orders`）找到訂單狀態為 `FAILED` 的訂單，點選「重新付款」回到 checkout 頁面。
2. 前端每次提交都重新取得 prime。
3. 後端重新檢查 booking 歸屬、行程日期與價格有效期間。
4. 沿用原本的 `order.id` 與 `order_no`，將訂單狀態從 `FAILED` 改回 `PENDING`。
5. 重新產生 `bank_transaction_id`，更新行程快照與聯絡資訊，清空 `rec_trade_id` 與 `paid_at`，再進行付款。

訂單頁面在訂單狀態為 `FAILED`、`bookingId` 為正整數，且訂單行程日期為台北時區（`Asia/Taipei`）的今天或未來時，顯示「重新付款」連結，點選後前往 `/checkout/<bookingId>`。行程日期已過的訂單不顯示連結，改為提示「行程日期已過，請重新預訂」。載入 checkout 頁面的預訂資料時，以及提交付款請求時，後端都會檢查對應 booking 是否仍存在、屬於登入者且行程日期未過。

### 各種編號的用途

| 欄位                  | 用途                                                                            | 重新付款時                 |
| --------------------- | ------------------------------------------------------------------------------- | -------------------------- |
| `order_no`            | 商業訂單編號，格式為 `ORD-YYYYMMDD-` 加 10 碼大寫十六進位亂數，日期使用台北時間 | 沿用                       |
| `bank_transaction_id` | 本站產生的本次付款交易編號，格式為 `TXN` 加 16 碼大寫十六進位亂數               | 重新產生                   |
| `rec_trade_id`        | TapPay 回傳的交易識別碼，目前於成功時保存                                       | 重新付款前清空，成功後更新 |

`booking_id`、`order_no`、`bank_transaction_id`、`rec_trade_id` 各有唯一限制；同一 booking 最多對應一張訂單。產生訂單編號或付款交易編號遇到唯一鍵衝突時，目前最多嘗試 3 次。

## 後端付款的三個階段

### 第一階段 建立付款前的資料

後端以 `SELECT ... FOR UPDATE` 鎖定本次結帳的 booking 與已存在的對應訂單資料列。當同一筆 booking 同時收到多個付款請求時，其他請求必須等待前一個資料庫交易結束，避免同時建立訂單或重複發送付款請求。

- 該 booking 尚未對應訂單：在 `order` 資料表新增狀態為 `PENDING` 的訂單，並在 `order_contact` 資料表新增該訂單的聯絡資訊。
- 對應訂單的狀態為 `FAILED`：將 `order` 資料表中原訂單的狀態改為 `PENDING`，保存新的 `bank_transaction_id`，並更新 `order_contact` 資料表中的聯絡資訊。
- 對應訂單的狀態為 `PENDING` 或 `PAID`：執行 rollback，回傳 HTTP `409` 與「這筆預訂已有處理中的付款或已付款訂單」，結束本次請求。

第一階段將訂單與聯絡資訊 commit 成功後，才進入第二階段呼叫 TapPay。第一階段在查詢、建立或更新資料，以及 commit 時發生例外，程式會嘗試 rollback 並回傳 HTTP `500`。若 commit 當下連線中斷，應先確認訂單狀態，再決定是否重新付款。

付款成功會刪除 booking，因此對已付款預訂再次送出請求時，也可能先因查不到 booking 而回 `404`。

### 第二階段 呼叫 TapPay

後端將資料庫取得的金額、訂單編號、本次付款交易編號與聯絡資訊送到 TapPay。目前前後端均使用 sandbox，後端 HTTP 請求 timeout 設為 20 秒。

呼叫前已提交第一階段資料，因此等待 TapPay 時不持有第一階段的資料列鎖，但程式仍保留資料庫連線。等待 TapPay 回覆期間，若針對同一筆 booking 再次送出付款請求，後端會查到對應訂單的狀態為 `PENDING`，回傳 HTTP `409` 並結束該次請求。

後端確認 TapPay 回覆有效後，才進入第三階段保存付款結果。逾時或回覆無法判讀時，訂單維持 PENDING，不進入第三階段。

### 第三階段 保存付款結果

- 成功：更新為 `PAID`、記錄 `paid_at` 與 `rec_trade_id`，並刪除對應 booking，最後一起 commit。
- 失敗：更新為 `FAILED`，保留 booking，commit 後才允許重新付款。
- 更新或 commit 發生例外：嘗試 rollback，回傳「訂單處理發生問題，請勿重新付款」與訂單編號。交易未提交且 rollback 成功時，訂單維持第一階段已保存的 `PENDING`。

TapPay 扣款與 MySQL 交易無法一起 rollback。即使付款已成功，資料庫仍可能無法保存結果，因此不能把存檔失敗直接改成 `FAILED`。

## 付款回應與前端行為

以下為 `POST /api/orders` 的主要結果：

| 情境                                                      | HTTP  | 訂單處理                                                                                           | 前端目前行為                                                                      |
| --------------------------------------------------------- | ----- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 未登入或 token 無效                                       | `401` | 不進行付款                                                                                         | 停用付款按鈕，顯示付款結果確認中 modal                                            |
| 請求格式錯誤                                              | `400` | 不進行付款                                                                                         | 以 alert 顯示「請提供正確的付款資料」，允許重新提交                               |
| 找不到本人預訂，或行程日期不在對應價格的有效期間內        | `404` | 執行 rollback，結束請求                                                                            | 以 alert 顯示「找不到這筆預訂」，關閉後重新載入頁面                               |
| 預訂日期已過                                              | `400` | 執行 rollback，結束請求                                                                            | 以 alert 顯示「行程日期已過，請重新預訂」，關閉後重新載入頁面                     |
| 已有 `PENDING` 或 `PAID` 訂單                             | `409` | 執行 rollback，維持原訂單狀態，回傳既有訂單編號                                                    | 停用付款按鈕，顯示付款結果確認中 modal                                            |
| 第一階段查詢、建立、更新資料或 commit 發生例外            | `500` | 尚未呼叫 TapPay 付款。若已取得資料庫連線，則嘗試 rollback，並結束本次請求。                        | 以 alert 顯示「付款請求失敗，請稍後再試」，允許重新提交                           |
| TapPay 回覆的 `status` 為 `0`，且第三階段 commit 成功     | `200` | 訂單更新為 `PAID`，記錄 `paid_at` 與 `rec_trade_id`，刪除 booking，將上述變更一起 commit           | 導向 `/thankyou?number={order_no}`                                                |
| TapPay 回覆的 `status` 為非零整數，且第三階段 commit 成功 | `200` | 訂單更新為 `FAILED` 並 commit，保留 booking                                                        | 以 alert 及頁面文字顯示「付款失敗，請重新付款」，停留 checkout 頁面，允許重新付款 |
| TapPay 請求逾時                                           | `504` | 訂單維持第一階段已保存的 `PENDING` 狀態，直接回傳訂單編號與錯誤訊息                                | 停用付款按鈕，顯示付款結果確認中 modal                                            |
| TapPay HTTP 非 `200`、連線錯誤或回覆格式無效              | `502` | 訂單維持第一階段已保存的 `PENDING` 狀態，直接回傳訂單編號與錯誤訊息                                | 停用付款按鈕，顯示付款結果確認中 modal                                            |
| 第二階段呼叫 TapPay 或處理回覆時發生其他例外              | `500` | 訂單維持第一階段已保存的 `PENDING` 狀態，直接回傳訂單編號與錯誤訊息                                | 停用付款按鈕，顯示付款結果確認中 modal                                            |
| 第三階段更新訂單，刪除 booking 或 commit 發生例外         | `500` | 嘗試 rollback，回傳訂單編號。交易未提交且 rollback 成功時，訂單維持第一階段已保存的 `PENDING` 狀態 | 停用付款按鈕，顯示付款結果確認中 modal                                            |

HTTP `200` 表示後端已完成付款結果處理，結果可能是成功或失敗。前端還需確認 `data.status === "PAID"` 且 `data.payment.status === 0`，才判定付款成功。

前端提交期間會停用確認按鈕，並顯示 loading；完成後隱藏 loading，並將 `paymentState.isSubmitting` 設回 `false`，但不會一律重新啟用按鈕：

- 取得 prime 失敗時，付款請求尚未送出，使用者可嘗試重新提交付款請求。
- 後端回傳 `retryable: true`：本次請求尚未呼叫 TapPay 付款，使用者可重新提交付款請求。
- 後端已保存付款失敗的結果（`data.status: FAILED`）：使用者可重新付款。
- `PENDING`、`409` 衝突、付款結果存檔失敗、斷線、無效 JSON 或無法判讀的回應：維持停用，以 modal 提醒「付款結果尚未確認，請勿重新付款」，並提供「查看我的訂單」及「留在此頁」兩個按鈕。；已知訂單編號也會在 modal 顯示。
- `PAID`：維持停用，成功回應才導向付款結果頁。

使用者進入結帳頁面（`/checkout/{booking_id}`）時，前端的 `checkout.js` 會以 `cache: "no-store"` 呼叫 `GET /api/booking/{booking_id}`，取得該筆預訂及其關聯訂單資料。只有成功載入預訂資料，且尚未建立訂單或訂單狀態為 FAILED 時，才允許付款。

重新整理頁面時，會再次查詢預訂資料。若透過上一頁或下一頁操作，從瀏覽器歷史快取恢復結帳頁面，前端會先停用付款按鈕，再重新載入頁面，避免沿用先前允許付款的畫面狀態。多分頁或同時提交的付款請求，仍由後端透過資料列鎖及預訂與訂單狀態檢查，阻擋重複付款。

付款結果不明時，系統不會自動再次送出付款請求。須先對帳確認是否已扣款，才能判斷能否重新付款。目前尚未實作自動對帳。

關閉付款結果確認中 modal 後，付款按鈕仍維持停用，頁面保留付款待確認提示及訂單查詢連結。重新載入結帳頁面並查到 PENDING 訂單時，會再次顯示 modal。

## 訂單查詢與付款結果頁

「我的訂單」頁面透過 `GET /api/orders` 取得登入者的訂單，依建立時間由新到舊排列，並顯示各筆訂單的付款狀態。

`GET /api/orders/{order_no}` 同時以訂單編號與登入者 id 查詢。目前回傳訂單編號與狀態；不存在與非本人訂單都回 `404`。

付款結果頁必須重新查詢訂單，且訂單狀態為 `PAID` 才顯示成功畫面：

- 非 `PAID` 或訂單不存在：返回 `/orders`。
- 未登入：返回首頁。
- 查詢失敗：顯示錯誤畫面，不顯示付款成功。
- `/thankyou` 沒有帶 `number` 時，頁面路由直接導向首頁。

付款成功後雖然 booking 已刪除，order 仍保留原 `booking_id` 與行程快照。`order.booking_id` 目前沒有指向 booking 的外鍵，訂單可在 booking 刪除後繼續存在；景點名稱仍以目前 `attraction` 資料表中的名稱為準。

## 程式與驗證入口

| 內容                           | 檔案                                                         |
| ------------------------------ | ------------------------------------------------------------ |
| 訂單建立、付款與查詢           | [app/routes/order.py](../app/routes/order.py)                |
| 預訂、日期與購物車篩選         | [app/routes/booking.py](../app/routes/booking.py)            |
| checkout 頁面載入資料          | [checkout.js](../app/static/js/checkout/checkout.js)         |
| 前端付款處理                   | [tappay.js](../app/static/js/checkout/tappay.js)             |
| 「我的訂單」頁面與重新付款入口 | [orders.js](../app/static/js/order/orders.js)                |
| 付款結果頁狀態確認             | [thankyou.js](../app/static/js/order/thankyou.js)            |
| 訂單與聯絡資訊 schema          | [database/tables/order.sql](../database/tables/order.sql)    |
| 訂單狀態欄位 migration         | [checkout-order-migration.md](./checkout-order-migration.md) |

驗證付款流程時，至少涵蓋成功、付款失敗後重新付款、`PENDING` 訂單禁止重新付款、逾時、付款結果保存失敗、非本人資料與過期行程。另需在 MySQL 中驗證，同一筆預訂同時收到多個付款請求時，資料列鎖與訂單狀態檢查能否防止重複付款。TapPay 串接行為則需在 sandbox 測試環境驗證。
