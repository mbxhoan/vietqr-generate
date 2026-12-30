# VietQR Salary Batch

Web app (PWA) tạo nhiều mã VietQR chuyển lương, thưởng trong một đợt. Tài khoản được tra cứu là không tồn tại thì không có QR.

## Cách dùng

1. **Nhập**: dán danh sách, chọn file Excel/CSV, hoặc **Nhập bằng form** (nhiều dòng cùng lúc; tên để trống được điền từ ngân hàng khi kiểm tra).
2. **Kiểm tra**: sửa các dòng báo đỏ, bấm **Xác minh tài khoản**.
3. **Thanh toán**: quét từng QR bằng app ngân hàng, đánh dấu **Đã trả**.
4. **Lịch sử**: tìm, lọc, gom nhóm, xuất CSV.

App không tự chuyển tiền. Luôn đối chiếu tên người nhận, số tiền và nội dung trên app ngân hàng trước khi xác nhận.

## Khi nào một dòng được tạo QR

| Trạng thái | Tạo QR |
|---|---|
| Thiếu hoặc sai tên, số TK, ngân hàng, số tiền, nội dung | Không |
| Chưa xác minh, hoặc tra cứu bị lỗi (offline, hết lượt, thiếu quyền, API lỗi) | Có, QR gắn nhãn "Chưa xác minh" để bạn tự kiểm tra |
| Đã xác minh, tên khớp | Có |
| Đã xác minh, tên khác tên bạn nhập | Sau khi bạn xác nhận |
| Ngân hàng báo số tài khoản không tồn tại | Không |

Sửa số tài khoản hoặc ngân hàng sẽ hủy kết quả xác minh cũ. Kết quả xác minh được nhớ 30 ngày để đỡ tốn lượt.

## Cấu hình xác minh tài khoản (Vercel)

Việc tra cứu dùng [Casso Open Platform](https://open.casso.vn) qua `api/lookup.js`. Đăng ký key, rồi đặt trong Vercel → Project → Settings → Environment Variables:

| Biến | Ý nghĩa |
|---|---|
| `CASSO_APP_ID` | App ID của Casso |
| `CASSO_APP_SECRET` | App secret của Casso |
| `APP_ACCESS_CODE` | Mã do bạn tự đặt (nên dài). Người dùng nhập mã này trong app; không có mã thì không dùng được lượt tra cứu của bạn |

Phải dùng key riêng của bạn: key dùng thử công khai của Casso trả dữ liệu giả, app sẽ coi là không xác minh được.

Redeploy sau khi đặt. Chưa cấu hình thì mọi dòng ở trạng thái "Không tra được". Gói miễn phí giới hạn tổng số lượt, xem hạn mức hiện tại trên trang của Casso.

Khi xác minh, mã ngân hàng và số tài khoản được gửi tới Casso. Tên, số tiền, nội dung không được gửi. Mã QR được tạo ngay trên thiết bị.

## Chạy trên máy

```bash
python3 -m http.server 8080
```

Mở `http://localhost:8080` (hoặc dùng `run-local-macos.command` / `run-local-windows.bat`). Mở thẳng file `index.html` không còn chạy được. Server tĩnh không có `/api/lookup`; muốn thử xác minh ở máy thì dùng `vercel dev`.

## Định dạng nhập

Cột Excel/CSV: `Name`, `Bank`, `Account No`, `Amount`, `Transfer Content`, `Note`. Mẫu ở `templates/` và `samples/`. Trong Excel, để cột số tài khoản dạng **Text** để không mất số 0 ở đầu.

Số tiền: `5368k`, `10tr`, `10tr5`, `9.500.000`, `10000000`.

Văn bản dán: mỗi người một khối, cách nhau bằng dòng trống hoặc `----`; hỗ trợ nhãn `STK:`, `Ngân hàng:`, `Số tiền:`, `Tên:`, `Nội dung:`.

## Phát triển

```bash
npm test
```

- `js/core/`: đọc dữ liệu, kiểm tra, tạo payload VietQR (không phụ thuộc DOM). `getRowState` trong `validate.js` là nơi duy nhất quyết định một dòng có được tạo QR.
- `js/ui/`: giao diện.
- `vendor/`: `qrcode-generator` 2.0.4 (MIT), `xlsx` 0.18.5 (Apache-2.0). Bản `xlsx` này có lỗ hổng đã công bố khi đọc file cố ý làm hỏng; chỉ nhập file bạn tin cậy.
- Đổi bất kỳ file nào của app thì tăng `VERSION` trong `sw.js`, nếu không thiết bị đã cài vẫn dùng bản cũ.
- Dữ liệu nằm trong `localStorage` của trình duyệt; xóa dữ liệu trình duyệt sẽ mất lịch sử.
