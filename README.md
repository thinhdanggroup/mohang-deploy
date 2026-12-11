# Deploy lên Mở Hàng — gửi app từ Claude Code hoặc Codex, nhận báo cáo + báo giá

Bạn làm app bằng Claude Code hoặc Codex nhưng không biết đưa lên mạng? Cài skill này một lần. Khi app xong, bạn gõ "deploy lên Mở Hàng": skill gói mã nguồn, cho bạn xem trước những gì sẽ gửi, và chỉ gửi khi bạn đồng ý. Mở Hàng kiểm tra app miễn phí và gửi lại báo cáo tiếng Việt, sau đó là báo giá.

Cần: Claude Code (hoặc Codex) đã đăng nhập. Không cần biết lập trình. Máy cần có Node.js 18 trở lên; nếu chưa có, skill sẽ nhắc bạn tải bản LTS ở nodejs.org. Dùng được trên Windows, macOS và Linux.

## Bước 1 — Cài skill (làm một lần, khoảng 1 phút)
Claude Code: gõ lần lượt 2 dòng sau vào Claude Code, rồi đóng Claude Code và mở lại:
/plugin marketplace add thinhdanggroup/mohang-deploy
/plugin install mohang-deploy@mohang

Codex: tải bản ZIP của skill, chép thư mục plugins/mohang-deploy/skills/mohang-deploy vào thư mục ~/.codex/skills/ (trên Windows: %USERPROFILE%\.codex\skills\), rồi đóng Codex và mở lại.

## Bước 2 — Gõ "deploy lên Mở Hàng"
Mở dự án của bạn và gõ: deploy lên Mở Hàng (hoặc "gửi app cho Mở Hàng"; trong Claude Code có thể gõ /mohang-deploy).
Skill sẽ:
- liệt kê từng tệp sẽ gửi, dung lượng từng tệp và tổng dung lượng;
- cho biết những gì KHÔNG gửi: tệp .env (nơi để khoá bí mật), tệp chứa khoá hoặc mật khẩu, node_modules, .git, thư mục build. Mỗi tệp tối đa 2 MB, tổng tối đa 20 MB;
- nếu một tệp mã nguồn có vẻ chứa khoá, skill che khoá ngay trên máy bạn trước khi gửi (danh sách ghi "có thể chứa khoá — đã che trước khi gửi"). Bạn vẫn có thể bỏ chọn tệp đó;
- chỉ ghi tên các biến cài đặt (khoá, mật khẩu kết nối) app cần, không gửi giá trị. Khi bạn đặt dịch vụ, Mở Hàng gửi bạn một form bảo mật để nhập;
- hiện nguyên văn nội dung đồng ý. Skill chỉ gửi khi bạn gõ "Đồng ý";
- hỏi tên, Zalo hoặc email, công cụ bạn dùng để làm app, và tên miền .vn bạn muốn (không bắt buộc).

## Bước 3 — Nhận báo cáo, rồi báo giá
Bạn nhận mã yêu cầu (ví dụ YC-7K2Q9) và một đường link để theo dõi. Báo cáo kiểm tra tiếng Việt, có người thật xem lại, gửi về trong 1 ngày làm việc: app có chạy được không, có lộ khoá hay để mở dữ liệu không, cần làm gì. Sau khi bạn đọc báo cáo, báo giá gửi qua Zalo hoặc email. Muốn xem tiến độ, gõ "kiểm tra trạng thái yêu cầu".

Kiểm tra là miễn phí. Bạn chỉ trả tiền nếu đồng ý với báo giá (Go-Live đang nhận đặt trước, chưa thu tiền).

## Dữ liệu của bạn
- Mã nguồn bạn gửi được lưu riêng tư, chỉ dùng để kiểm tra và làm báo giá cho bạn. Mã được kiểm tra trong môi trường riêng biệt và xoá ngay sau khi kiểm tra xong; gói bạn gửi được xoá sau 30 ngày nếu không có đơn hàng.
- Muốn xoá sớm: gõ "xoá yêu cầu Mở Hàng" ngay trong Claude Code/Codex (xoá ngay), hoặc nhắn Zalo 0971418869 kèm mã yêu cầu (xoá trong vòng 1 ngày làm việc).
- Chính sách bảo mật: https://mohang.vercel.app/chinh-sach-bao-mat

Mở Hàng là dịch vụ độc lập, không phải sản phẩm hay đối tác của Anthropic hay OpenAI. Claude Code là sản phẩm của Anthropic; Codex là sản phẩm của OpenAI.

## Giấy phép
Mã nguồn skill theo giấy phép MIT (tệp LICENSE). Tên và logo "Mở Hàng" không thuộc giấy phép này.
