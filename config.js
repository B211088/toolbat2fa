const path = require("path");

module.exports = {
  // ==================== ĐƯỜNG DẪN FILE ====================
  
  INPUT_FILE: path.join("netdata1", "danhsachacc1.txt"),
  OUTPUT_FILE: path.join("netdata1", "thanhcong1.txt"),
  FAILED_FILE: path.join("netdata1", "thatbai1.txt"),
  REPORT_FILE: path.join("netdata1", "report1.json"),
  SCREENSHOT_DIR: path.join("netdata1", "screenshots1"),
  HOTMAIL_FILE: "hotmail.txt", // MỚI: File chứa danh sách hotmail

  // ==================== CÀI ĐẶT PROXY ====================
  
  PROXY: {
    ENABLED: false,
    API_URL: "http://127.0.0.1:10000/api/proxy",
    COUNTRY: "DE",
    COUNT: 1,
    ACCOUNTS_PER_PROXY: 5,
  },

  // ==================== SYSTEM VPN ====================
  
  USE_SYSTEM_VPN: true, // Set true để dùng ExpressVPN thay vì proxy
 
  // ==================== CÀI ĐẶT EMAIL GMX ====================
  
  GMX: {
    IMAP_HOST: "imap.gmx.net",
    IMAP_PORT: 993,
    MAX_RETRIES: 10,
    RETRY_DELAY: 5000,
  },

  O2: {
    IMAP_HOST: "imap.poczta.o2.pl",
    IMAP_PORT: 993,
    MAX_RETRIES: 10,
    RETRY_DELAY: 5000,
  },

  // ==================== CÀI ĐẶT HOTMAIL (MỚI) ====================
  
  HOTMAIL: {
    API_URL: "https://dongvanfb.net/read_mail_box/",
    MAX_RETRIES: 10,
    RETRY_DELAY: 5000,
  },

  // ==================== CÀI ĐẶT 2FA ====================
  
  TWO_FA: {
    API_URL: "https://2fa.live/tok",
  },

  // ==================== ĐƯỜNG DẪN INSTAGRAM ====================
  
  INSTAGRAM: {
    BASE_URL: "https://www.instagram.com",
    TWO_FACTOR_SETTINGS_URL: "https://accountscenter.instagram.com/password_and_security/two_factor/",
    ADD_EMAIL_URL: "https://accountscenter.instagram.com/personal_info/contact_points/?contact_point_type=email&dialog_type=add_contact_point",
  },

  // ==================== CÀI ĐẶT THỜI GIAN ĐỢI ====================
  
  DELAYS: {
    BETWEEN_ACCOUNTS: 2000,
    AFTER_CLICK: 2000,
    PAGE_LOAD: 3000,
    INPUT_TYPE: 100,
    SHORT: 500,
    MEDIUM: 2000,
    LONG: 3000,
    EXTRA_LONG: 5000,
  },

  // ==================== CÀI ĐẶT THỬ LẠI ====================
  
  RETRY: {
    MAX_ATTEMPTS: 3,
    DELAY: 2000,
  },

  // ==================== CÀI ĐẶT BROWSER ====================
  
  BROWSER: {
    HEADLESS: false,
    TIMEOUT: 30000,
    WAIT_UNTIL: "networkidle2",
    WINDOW_SIZE: "990,830",
    WINDOW_POSITION: "0,0"
  },

  // ==================== CÁC SELECTOR ĐỂ TÌM ELEMENT ====================
  
  SELECTORS: {
    EMAIL_VERIFICATION: {
      CHECK_EMAIL_TEXT: "Check your email",
      INPUT: [
        'input[id^="_r_"]',
        'input[type="text"][autocomplete="off"]',
        'input[aria-invalid="false"]',
        'input.x1i10hfl',
      ],
      CONTINUE_TEXT: "Continue",
    },
    
    TWO_FA: {
      USERNAME_DIV: "div.x1qjc9v5.x9f619.x78zum5.xdl72j9.xdt5ytf.x2lah0s.x2lwn1j.xeuugli.x1n2onr6.x1ja2u2z",
      AUTH_APP_DIV: "div.x1lliihq",
      SECRET_SPAN: "span.x1lliihq",
      CONTINUE_TEXT: "Continue",
      NEXT_TEXT: "Next",
      CANNOT_CHANGE_TEXT: "You can't make this change at the moment",
      VERIFICATION_INPUT: [
        'input[name="verificationCode"]',
        'input[name="confirmationCode"]',
        'input[placeholder*="6"]',
        'input[placeholder*="code"]',
        'input[maxlength="6"]',
        'input[type="text"]',
      ],
    },

    // ==================== SELECTORS CHO HOTMAIL (MỚI) ====================
    
    HOTMAIL: {
      EMAIL_INPUT: [
        'input[type="text"][aria-invalid="false"]',
        'input[dir="ltr"][type="text"]',
        'input.x1i10hfl.xggy1nq',
      ],
      CHECKBOX: 'input[type="checkbox"]',
      NEXT_BUTTON_TEXT: "Next",
      CODE_INPUT: [
        'input[autocomplete="one-time-code"]',
        'input[inputmode="numeric"][maxlength="6"]',
        'input[type="text"][maxlength="6"]',
      ],
      SUCCESS_TEXT: "You have added your email address to the selected accounts",
    },
  },
};