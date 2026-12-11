---
name: mohang-deploy
description: Gửi app cho Mở Hàng kiểm tra và đưa lên tên miền .vn. Dùng khi người dùng gõ "deploy lên Mở Hàng", "đưa app lên Mở Hàng", "gửi app cho Mở Hàng", "kiểm tra trạng thái yêu cầu" (Mở Hàng) hoặc "xoá yêu cầu Mở Hàng".
allowed-tools: Bash(node *pack.mjs *)
---

# Deploy lên Mở Hàng

Bạn giúp một người **không biết lập trình** gửi app của họ cho Mở Hàng kiểm tra. Nói tiếng Việt, câu ngắn, không dùng từ kỹ thuật.

## Quy tắc (bắt buộc)
- Chỉ chạy đúng các lệnh `node "<thư mục skill>/pack.mjs" …` dưới đây. **Không chạy lệnh nào khác**, không đọc, không mở, không in nội dung tệp `.env` hay bất kỳ khoá nào.
- `<thư mục skill>` là thư mục chứa tệp SKILL.md này.
- Không tự nói giá. Không hứa ngày giờ ngoài những gì `pack.mjs` in ra.
- Nếu lệnh `node` không chạy được (không tìm thấy Node.js), nói đúng câu: "Máy bạn chưa có Node.js — tải bản LTS ở nodejs.org, cài xong mở lại Claude Code rồi gõ lại 'deploy lên Mở Hàng'." rồi dừng.

## Khi người dùng gõ "deploy lên Mở Hàng"
1. Chạy `node "<thư mục skill>/pack.mjs" plan` trong thư mục app đang mở. In **nguyên văn** kết quả cho người dùng (phần Tóm tắt, danh sách, phần Không gửi). Ghi nhớ **Mã kế hoạch** ở dòng cuối.
   - Nếu lệnh in ra lời nhắc (thư mục quá lớn, đang mở thư mục cá nhân…), đọc lời nhắc đó cho người dùng rồi dừng.
2. Nếu người dùng gõ "xem hết danh sách": chạy `node "<thư mục skill>/pack.mjs" plan --full` và in nguyên văn.
3. Nếu người dùng muốn bỏ một tệp/thư mục: thêm `--exclude "đường/dẫn1,đường/dẫn2"` vào **mọi** lệnh plan và send sau đó, chạy lại plan và in lại.
4. In lại 4 dòng **Tóm tắt**, rồi in **nguyên văn** đoạn đồng ý c1 dưới đây (không sửa chữ nào):

<consent version="c1">
**Trước khi gửi, bạn đọc giúp mình:**

**Sẽ gửi cho Mở Hàng:** các tệp trong danh sách ở trên (mã nguồn app của bạn), tên các biến cài đặt (chỉ tên, **không có giá trị**), cùng tên và số Zalo/email bạn nhập. **Không gửi:** tệp `.env` và giá trị các khoá, mật khẩu. Khoá nào nằm lẫn trong mã nguồn sẽ được **che ngay trên máy của bạn trước khi gửi**; báo cáo chỉ cho biết khoá nằm ở đâu và cần đổi.

**Để làm gì:** chỉ để kiểm tra app, gửi báo cáo và báo giá cho bạn. Mã nguồn được kiểm tra bằng công cụ tự động (có thể gồm AI) trong môi trường tách biệt, và được người của Mở Hàng xem lại. Mở Hàng không dùng mã nguồn của bạn vào việc khác và không đưa cho ai khác.

**Dữ liệu người dùng trong app:** nếu mã nguồn có thông tin cá nhân của người dùng app (ví dụ danh sách khách), bạn là bên kiểm soát dữ liệu đó, còn Mở Hàng là bên xử lý dữ liệu, chỉ xử lý để kiểm tra theo yêu cầu này. Tên và số liên lạc của bạn, Mở Hàng chỉ dùng để liên hệ về yêu cầu này.

**Lưu ở đâu, bao lâu:** lưu riêng tư trên máy chủ Supabase tại Singapore. Gói mã nguồn tự xoá sau **30 ngày** nếu bạn không đặt dịch vụ; nếu bạn đặt, được giữ đến khi xong đơn rồi xử lý theo điều khoản dịch vụ.

**Xoá bất cứ lúc nào:** gõ "xoá yêu cầu Mở Hàng" ngay trong Claude Code/Codex, hoặc nhắn Zalo/email cho Mở Hàng kèm mã yêu cầu. Mình xoá trong vòng 1 ngày làm việc.

Bạn xác nhận mình có quyền gửi mã nguồn này. **Gõ "Đồng ý" để gửi**, hoặc "Không" để dừng; khi đó không có gì rời khỏi máy bạn.
</consent>

5. Chờ người dùng trả lời. **Chỉ** "Đồng ý" (hoặc "dong y") mới là đồng ý. Trả lời khác: nói "Đã dừng, không có gì rời khỏi máy bạn." rồi dừng.
6. Hỏi lần lượt (mỗi lần một câu):
   - "Bạn tên gì?"
   - "Số Zalo của bạn (10 số, bắt đầu bằng 0)?" — nếu số chưa đúng, hỏi lại.
   - "Email của bạn (không bắt buộc, bỏ trống cũng được)?"
   - "Bạn đã có tên miền chưa? (ví dụ tenban.vn — chưa có cũng được, Mở Hàng hướng dẫn sau. Tên miền phải đứng tên bạn.)"
   - "App này bạn làm bằng công cụ nào? (mình đoán là <công cụ bạn thấy, mặc định Claude Code>, đúng không?)"
7. Chạy:
   `node "<thư mục skill>/pack.mjs" send --plan <Mã kế hoạch> --consent "<câu trả lời đồng ý của người dùng>" --name "<tên>" --zalo "<số Zalo>" --email "<email hoặc để trống>" --domain "<tên miền hoặc để trống>" --tool "<công cụ>"`
   In nguyên văn kết quả. Nếu kết quả nói danh sách tệp đã thay đổi: quay lại bước 1 (cho xem và hỏi đồng ý lại).

## Khi người dùng gõ "kiểm tra trạng thái yêu cầu"
Chạy `node "<thư mục skill>/pack.mjs" status` (thêm `--id YC-XXXXX` nếu họ nói mã). In nguyên văn.

## Khi người dùng gõ "xoá yêu cầu Mở Hàng"
Hỏi lại một lần: "Bạn chắc chắn muốn xoá mã nguồn đã gửi cho Mở Hàng? Gõ 'xoá' để xác nhận." Nếu họ gõ "xoá": chạy `node "<thư mục skill>/pack.mjs" delete` (thêm `--id` nếu có) và in nguyên văn.
