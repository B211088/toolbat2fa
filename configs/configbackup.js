const path = require("path");

module.exports = {
  // ==================== ĐƯỜNG DẪN FILE ====================
  
  INPUT_FILE: path.join("netdata1", "danhsachacc1.txt"), // File đầu vào chứa danh sách accounts cần xử lý
  OUTPUT_FILE: path.join("netdata1", "thanhcong1.txt"), // File đầu ra lưu các accounts đã enable 2FA thành công
  FAILED_FILE: path.join("netdata1", "thatbai1.txt"), // File lưu các accounts thất bại (chưa bật được 2FA)
  REPORT_FILE: path.join("netdata1", "report1.json"), // File báo cáo chi tiết dạng JSON (kết quả, lỗi, thời gian...)
  SCREENSHOT_DIR: path.join("netdata1", "screenshots1"), // Thư mục lưu ảnh chụp màn hình khi có lỗi (để debug)

  // ==================== CÀI ĐẶT PROXY ====================
  
  PROXY: {
    ENABLED: false, // Bật/tắt sử dụng proxy từ 9proxy (false = dùng VPN hệ thống như ExpressVPN)
    API_URL: "http://127.0.0.1:10000/api/proxy", // Địa chỉ API để lấy danh sách proxy từ 9proxy
    COUNTRY: "DE", // Mã quốc gia của proxy cần lấy (SG = Singapore, US = United States, VN = Vietnam...)
    COUNT: 1, // Số lượng proxy cần lấy từ API trong mỗi lần request
    ACCOUNTS_PER_PROXY: 5, // Số accounts xử lý trên 1 proxy trước khi đổi sang proxy mới (hoặc restart browser nếu dùng VPN)
  },
 
  // ==================== CÀI ĐẶT EMAIL GMX ====================
  
  GMX: {
    IMAP_HOST: "imap.gmx.net", // Máy chủ IMAP của GMX để đọc email xác minh từ Instagram
    IMAP_PORT: 993, // Cổng kết nối IMAP (993 = SSL/TLS bảo mật)
    MAX_RETRIES: 10, // Số lần thử lại tối đa khi đọc email (vì email có thể đến chậm)
    RETRY_DELAY: 5000, // Thời gian đợi giữa mỗi lần thử lại đọc email (3000ms = 3 giây)
  },

   O2: {
    IMAP_HOST: "imap.poczta.o2.pl", // Máy chủ IMAP của o2.pl
    IMAP_PORT: 993,                // Cổng IMAP dùng SSL/TLS
    MAX_RETRIES: 10,               // Số lần thử lại đọc email
    RETRY_DELAY: 5000,             // Thời gian chờ giữa mỗi lần retry (ms)
  },

  // ==================== CÀI ĐẶT 2FA ====================
  
  TWO_FA: {
    API_URL: "https://2fa.live/tok", // API để generate mã 2FA từ secret key (dùng cho authenticator app)
  },

  // ==================== ĐƯỜNG DẪN INSTAGRAM ====================
  
  INSTAGRAM: {
    BASE_URL: "https://www.instagram.com", // Trang chủ Instagram
    TWO_FACTOR_SETTINGS_URL: "https://accountscenter.instagram.com/password_and_security/two_factor/", // Trang cài đặt 2FA trong Instagram
  },

  // ==================== CÀI ĐẶT THỜI GIAN ĐỢI (ĐƠN VỊ: MILLISECONDS) ====================
  
  DELAYS: {
    BETWEEN_ACCOUNTS: 2000, // Thời gian đợi giữa các account (2000ms = 2 giây) để tránh spam/rate limit
    AFTER_CLICK: 2000, // Thời gian đợi sau mỗi lần click (2 giây) để trang kịp load
    PAGE_LOAD: 3000, // Thời gian đợi sau khi load trang (3 giây) để đảm bảo trang load xong hoàn toàn
    INPUT_TYPE: 100, // Độ trễ giữa mỗi ký tự khi gõ (100ms) để giả lập người dùng thật
    SHORT: 500, // Thời gian đợi ngắn (0.5 giây) cho các thao tác đơn giản
    MEDIUM: 2000, // Thời gian đợi trung bình (2 giây) cho các thao tác thông thường
    LONG: 3000, // Thời gian đợi dài (3 giây) cho các thao tác phức tạp (load email, xác minh...)
    EXTRA_LONG: 5000, // Thời gian đợi rất dài (6 giây) cho các thao tác đặc biệt chậm
  },

  // ==================== CÀI ĐẶT THỬ LẠI ====================
  
  RETRY: {
    MAX_ATTEMPTS: 3, // Số lần thử lại tối đa khi một thao tác thất bại (ví dụ: click, gõ text...)
    DELAY: 2000, // Thời gian đợi giữa các lần thử lại (2 giây)
  },

  // ==================== CÀI ĐẶT BROWSER ====================
  
  BROWSER: {
    HEADLESS: false, // Chế độ ẩn browser (false = hiện browser để xem quá trình, true = chạy ngầm)
    TIMEOUT: 30000, // Thời gian chờ tối đa cho mỗi thao tác (30 giây), sau đó báo timeout
    WAIT_UNTIL: "networkidle2", // Điều kiện coi như trang đã load xong (networkidle2 = gần như không có request nào nữa)
    WINDOW_SIZE: "990,830",
    WINDOW_POSITION: "0,0"

  },

  // ==================== CÁC SELECTOR ĐỂ TÌM ELEMENT TRÊN TRANG ====================
  
  SELECTORS: {
    // Selectors cho trang xác minh email
    EMAIL_VERIFICATION: {
      CHECK_EMAIL_TEXT: "Check your email", // Text để nhận biết đang ở trang yêu cầu check email
      INPUT: [ // Danh sách selector để tìm ô nhập mã xác minh email (thử từng cái cho đến khi tìm thấy)
        'input[id^="_r_"]', // Input có id bắt đầu bằng "_r_" (cấu trúc của Instagram)
        'input[type="text"][autocomplete="off"]', // Input type text không có autocomplete
        'input[aria-invalid="false"]', // Input có aria-invalid = false (input hợp lệ)
        'input.x1i10hfl', // Input có class x1i10hfl (class động của Instagram)
      ],
      CONTINUE_TEXT: "Continue", // Text của nút "Continue" để click tiếp
    },
    
    // Selectors cho trang cài đặt 2FA
    TWO_FA: {
      USERNAME_DIV: "div.x1qjc9v5.x9f619.x78zum5.xdl72j9.xdt5ytf.x2lah0s.x2lwn1j.xeuugli.x1n2onr6.x1ja2u2z", // Div chứa username (để xác nhận đang ở đúng trang)
      AUTH_APP_DIV: "div.x1lliihq", // Div chứa phần "Authenticator App" (có chứa secret key)
      SECRET_SPAN: "span.x1lliihq", // Span chứa secret key 2FA (dạng: ABCD EFGH IJKL...)
      CONTINUE_TEXT: "Continue", // Text của nút "Continue"
      NEXT_TEXT: "Next", // Text của nút "Next"
      CANNOT_CHANGE_TEXT: "You can't make this change at the moment", // Text báo lỗi không thể thay đổi cài đặt (bị rate limit/block)
      VERIFICATION_INPUT: [ // Danh sách selector để tìm ô nhập mã 2FA 6 số
        'input[name="verificationCode"]', // Input có name là verificationCode
        'input[name="confirmationCode"]', // Input có name là confirmationCode
        'input[placeholder*="6"]', // Input có placeholder chứa "6" (như "Enter 6-digit code")
        'input[placeholder*="code"]', // Input có placeholder chứa "code"
        'input[maxlength="6"]', // Input giới hạn 6 ký tự (mã 2FA luôn là 6 số)
        'input[type="text"]', // Fallback: input type text thông thường
      ],
    },
  },
};