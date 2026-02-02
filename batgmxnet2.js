const puppeteer = require("puppeteer");
const imaps = require("imap-simple");
const fs = require("fs").promises;
const https = require("https");
const http = require("http");
const { simpleParser } = require("mailparser");
const config = require("./configs/configgmxnet2");
const readline = require("readline");
const path = require("path");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const getImapConfig = (email, password) => ({
  imap: {
    user: email,
    password: password,
    host: config.GMX.IMAP_HOST,
    port: config.GMX.IMAP_PORT,
    tls: true,
    authTimeout: 10000,
    tlsOptions: { rejectUnauthorized: false },
  },
});

async function get8DigitCodeFromGMX(
  account,
  igMail,
  gmxPassword,
  maxRetries = config.GMX.MAX_RETRIES,
) {
  console.log(`📧 Đang kết nối GMX: ${igMail}`);
  const config_imap = getImapConfig(igMail, gmxPassword);
  let connection = null;

  try {
    connection = await imaps.connect(config_imap);
    console.log("✓ Đã kết nối GMX thành công");

    await connection.openBox("INBOX");

    // Lưu thời gian bắt đầu tìm kiếm
    const searchStartTime = new Date();
    console.log(
      `⏰ Bắt đầu tìm email sau thời gian: ${searchStartTime.toISOString()}`,
    );

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      console.log(
        `🔍 Lần thử ${attempt}/${maxRetries} - Đang tìm email từ Instagram...`,
      );

      // Tìm ALL emails từ Instagram (không chỉ UNSEEN)
      const searchCriteria = [["FROM", "Instagram"]];
      const fetchOptions = {
        bodies: ["HEADER", "TEXT", ""],
        markSeen: false,
      };

      const messages = await connection.search(searchCriteria, fetchOptions);

      if (messages.length > 0) {
        console.log(`✓ Tìm thấy ${messages.length} email từ Instagram`);

        // Parse tất cả emails và lọc theo thời gian
        const emailsWithTime = [];

        for (const message of messages) {
          const all = message.parts.find((part) => part.which === "");
          if (!all) continue;

          const emailBody = all.body;
          const parsed = await simpleParser(emailBody);
          const emailDate = parsed.date;
          const textContent = parsed.text || parsed.html || "";

          // Chỉ xét email được gửi SAU khi bắt đầu tìm kiếm (trừ 30s buffer)
          const emailTime = new Date(emailDate);
          const bufferTime = new Date(searchStartTime.getTime() - 30000); // -30 giây buffer

          if (emailTime >= bufferTime) {
            // Tìm mã 8 số
            const codeMatch = textContent.match(/\b\d{8}\b/);

            if (codeMatch) {
              emailsWithTime.push({
                uid: message.attributes.uid,
                date: emailTime,
                code: codeMatch[0],
                textContent: textContent.substring(0, 200),
              });
            }
          }
        }

        // Sắp xếp theo thời gian giảm dần (mới nhất trước)
        emailsWithTime.sort((a, b) => b.date - a.date);

        if (emailsWithTime.length > 0) {
          const latestEmail = emailsWithTime[0];
          console.log(
            `📅 Thời gian email: ${latestEmail.date.toISOString()} (UID: ${
              latestEmail.uid
            })`,
          );
          console.log(`📄 Nội dung email:`, latestEmail.textContent);
          console.log(`✓ Tìm thấy mã xác thực: ${latestEmail.code}`);

          // Đánh dấu email đã đọc
          await connection.addFlags(latestEmail.uid, "\\Seen");

          return latestEmail.code;
        } else {
          console.log(
            `⚠️ Không tìm thấy email mới nào sau ${searchStartTime.toISOString()}`,
          );
        }
      } else {
        console.log("⚠️ Không có email nào từ Instagram");
      }

      // Đợi trước khi thử lại
      if (attempt < maxRetries) {
        console.log(
          `⏳ Đợi ${
            config.GMX.RETRY_DELAY / 1000
          } giây trước khi kiểm tra lại...`,
        );
        await sleep(config.GMX.RETRY_DELAY);
      }
    }

    throw new Error(`Không tìm thấy email xác thực sau ${maxRetries} lần thử`);
  } catch (error) {
    console.error("❌ Lỗi khi lấy mã từ GMX:", error.message);
    await writeFailedAccount(account, "Lỗi truy cập GMX", config.FAILED_FILE);
    throw error;
  } finally {
    if (connection) {
      connection.end();
      console.log("✓ Đã đóng kết nối GMX");
    }
  }
}

async function get6DigitCodeFromGMX(
  account,
  gmxEmail,
  gmxPassword,
  maxRetries = config.GMX.MAX_RETRIES,
) {
  console.log(`📧 Đang kết nối GMX để lấy mã 6 số: ${gmxEmail}`);

  const config_imap = getImapConfig(gmxEmail, gmxPassword);
  let connection = null;

  try {
    connection = await imaps.connect(config_imap);
    console.log("✓ Đã kết nối GMX thành công");

    await connection.openBox("INBOX");

    // Lưu thời gian bắt đầu tìm kiếm
    const searchStartTime = new Date();
    console.log(
      `⏰ Bắt đầu tìm email sau thời gian: ${searchStartTime.toISOString()}`,
    );

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      console.log(
        `🔍 Lần thử ${attempt}/${maxRetries} - Đang tìm email từ Instagram...`,
      );

      // Tìm ALL emails từ Instagram
      const searchCriteria = [["FROM", "Instagram"]];
      const fetchOptions = {
        bodies: ["HEADER", "TEXT", ""],
        markSeen: false,
      };

      const messages = await connection.search(searchCriteria, fetchOptions);

      if (messages.length > 0) {
        console.log(`✓ Tìm thấy ${messages.length} email từ Instagram`);

        const emailsWithTime = [];

        for (const message of messages) {
          const all = message.parts.find((part) => part.which === "");
          if (!all) continue;

          const emailBody = all.body;
          const parsed = await simpleParser(emailBody);
          const emailDate = parsed.date;
          const textContent = parsed.text || parsed.html || "";

          // Chỉ xét email gửi sau khi bắt đầu tìm kiếm (trừ 30s buffer)
          const emailTime = new Date(emailDate);
          const bufferTime = new Date(searchStartTime.getTime() - 30000);

          if (emailTime >= bufferTime) {
            // Tìm mã 6 số
            const codeMatch = textContent.match(/\b\d{6}\b/);

            if (codeMatch) {
              emailsWithTime.push({
                uid: message.attributes.uid,
                date: emailTime,
                code: codeMatch[0],
                textContent: textContent.substring(0, 200),
              });
            }
          }
        }

        // Sắp xếp theo thời gian giảm dần
        emailsWithTime.sort((a, b) => b.date - a.date);

        if (emailsWithTime.length > 0) {
          const latestEmail = emailsWithTime[0];
          console.log(
            `📅 Thời gian email: ${latestEmail.date.toISOString()} (UID: ${
              latestEmail.uid
            })`,
          );
          console.log(`📄 Nội dung email:`, latestEmail.textContent);
          console.log(`✓ Tìm thấy mã xác thực 6 số: ${latestEmail.code}`);

          await connection.addFlags(latestEmail.uid, "\\Seen");

          return latestEmail.code;
        } else {
          console.log(
            `⚠️ Không tìm thấy email mới nào sau ${searchStartTime.toISOString()}`,
          );
        }
      } else {
        console.log("⚠️ Không có email nào từ Instagram");
      }

      if (attempt < maxRetries) {
        console.log(
          `⏳ Đợi ${
            config.GMX.RETRY_DELAY / 1000
          } giây trước khi kiểm tra lại...`,
        );
        await sleep(config.GMX.RETRY_DELAY);
      }
    }

    await writeFailedAccount(
      account,
      "Không tim thấy code 6 số",
      config.FAILED_FILE,
    );
    throw new Error(`Không tìm thấy email xác thực sau ${maxRetries} lần thử`);
  } catch (error) {
    console.error("❌ Lỗi khi lấy mã 6 số từ GMX:", error.message);
    await writeFailedAccount(account, "Lỗi truy cập GMX", config.FAILED_FILE);
    throw error;
  } finally {
    if (connection) {
      connection.end();
      console.log("✓ Đã đóng kết nối GMX");
    }
  }
}

// Đọc file input
async function readInputFile(filePath) {
  const content = await fs.readFile(filePath, "utf-8");
  const lines = content.trim().split("\n");

  return lines.map((line) => {
    const parts = line.split("|");

    return {
      username: parts[0],
      password: parts[1],
      twoFA: "",
      igEmail: parts[2],
      gmxPassword: parts[3],
      posts: parts[4],
      followers: parts[5],
      following: parts[6],
      cookies: parts[7],
    };
  });
}

// Lấy danh sách proxy từ 9proxy
async function get9ProxyList(apiUrl, country, num) {
  console.log(
    `Đang lấy danh sách ${num} proxy từ 9proxy (country: ${country})...`,
  );

  try {
    const url = `${apiUrl}?t=2&num=${num}&country=${country}`;
    const response = await new Promise((resolve, reject) => {
      http
        .get(url, (res) => {
          let data = "";
          res.on("data", (chunk) => {
            data += chunk;
          });
          res.on("end", () => {
            resolve(data);
          });
        })
        .on("error", (err) => {
          reject(err);
        });
    });

    const json = JSON.parse(response);
    if (json.error) {
      throw new Error(json.message || "Lỗi khi lấy proxy");
    }

    const proxyList = json.data;
    console.log(`✓ Lấy được ${proxyList.length} proxy:`, proxyList);
    return proxyList;
  } catch (error) {
    console.error("❌ Lỗi khi lấy proxy từ 9proxy:", error.message);
    throw error;
  }
}

// Lấy mã 6 số từ 2fa.live
async function get2FAToken(secret) {
  console.log(`Đang lấy mã 2FA từ secret: ${secret}`);

  try {
    const url = `${config.TWO_FA.API_URL}/${secret}`;
    const response = await new Promise((resolve, reject) => {
      https
        .get(url, (res) => {
          let data = "";
          res.on("data", (chunk) => {
            data += chunk;
          });
          res.on("end", () => {
            resolve(data);
          });
        })
        .on("error", (err) => {
          reject(err);
        });
    });

    const json = JSON.parse(response);
    const token = json.token;
    console.log(`✓ Lấy được mã 2FA: ${token}`);
    return token;
  } catch (error) {
    console.error("Lỗi khi lấy mã 2FA:", error.message);
    throw error;
  }
}

// Import cookies vào page
async function importCookies(page, cookieString) {
  try {
    const cookies = JSON.parse(cookieString);

    const formattedCookies = cookies.map((cookie) => ({
      name: cookie.name,
      value: cookie.value,
      domain: cookie.domain,
      path: cookie.path || "/",
      httpOnly: cookie.httpOnly || false,
      secure: cookie.secure || false,
      sameSite:
        cookie.sameSite === "no_restriction"
          ? "None"
          : cookie.sameSite === "unspecified"
            ? "Lax"
            : cookie.sameSite || "Lax",
      expires: cookie.expirationDate ? cookie.expirationDate : undefined,
    }));

    await page.setCookie(...formattedCookies);
    console.log("✓ Đã import cookies");
  } catch (error) {
    console.error("❌ Lỗi khi import cookies:", error.message);
    throw error;
  }
}

// Wait for element with retry
async function waitForElement(page, selector, timeout = 10000) {
  try {
    await page.waitForSelector(selector, { timeout });
    return true;
  } catch (error) {
    console.log(`⚠️ Timeout waiting for selector: ${selector}`);
    return false;
  }
}

// Wait for text content
async function waitForText(page, text, timeout = 10000) {
  try {
    await page.waitForFunction(
      (searchText) => {
        const elements = Array.from(document.querySelectorAll("*"));
        return elements.some((el) =>
          el.textContent.trim().includes(searchText),
        );
      },
      { timeout },
      text,
    );
    return true;
  } catch (error) {
    console.log(`⚠️ Timeout waiting for text: ${text}`);
    return false;
  }
}

// Try multiple input selectors
async function tryInputSelectors(page, selectors, value, clickFirst = true) {
  for (const selector of selectors) {
    try {
      const input = await page.$(selector);
      if (input) {
        if (clickFirst) {
          await input.click();
          await sleep(config.DELAYS.SHORT);
        }
        await input.type(value, { delay: config.DELAYS.INPUT_TYPE });
        console.log(`✓ Đã nhập vào selector: ${selector}`);
        return true;
      }
    } catch (e) {
      continue;
    }
  }
  return false;
}

// Kiểm tra và xử lý email verification nếu cần
async function handleEmailVerificationIfNeeded(page, account) {
  try {
    await sleep(config.DELAYS.AFTER_CLICK);

    const checkEmailExists = await page.evaluate((text) => {
      const spans = Array.from(document.querySelectorAll("span"));
      return spans.some(
        (span) =>
          span.textContent.trim() === text &&
          span.className.includes("x1ill7wo"),
      );
    }, config.SELECTORS.EMAIL_VERIFICATION.CHECK_EMAIL_TEXT);

    if (!checkEmailExists) {
      console.log("✓ Không cần xác thực email, tiếp tục...");
      return true;
    }

    await sleep(config.DELAYS.EXTRA_LONG);

    console.log("⚠️ Instagram yêu cầu xác thực email!");

    console.log("📧 Đang lấy mã xác thực từ GMX...");
    const code8Digit = await get8DigitCodeFromGMX(
      account,
      account.igEmail,
      account.gmxPassword,
      config.GMX.MAX_RETRIES,
    );

    console.log(`✓ Đã lấy được mã xác thực: ${code8Digit}`);

    const inputSuccess = await tryInputSelectors(
      page,
      config.SELECTORS.EMAIL_VERIFICATION.INPUT,
      code8Digit,
    );

    if (!inputSuccess) {
      await writeFailedAccount(
        account,
        "Instagram không cho phép thay đổi lúc này",
      );
      await removeAccountFromInput(account.username);
      throw new Error("Không tìm thấy input để nhập mã xác thực");
    }

    await sleep(config.DELAYS.MEDIUM);

    await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll("span"));
      const continueBtn = spans.find(
        (s) => s.textContent.trim() === "Continue",
      );
      if (continueBtn) continueBtn.closest('div[role="none"]').click();
    });

    await sleep(config.DELAYS.PAGE_LOAD);

    console.log("✓ Xác thực email thành công!");
    return true;
  } catch (error) {
    console.error("❌ Lỗi khi xác thực email:", error.message);
    await page
      .screenshot({
        path: `${config.SCREENSHOT_DIR}/${account.username}_email_verification_failed.png`,
        fullPage: true,
      })
      .catch(() => {});
       await writeFailedAccount(
        account,
        "Instagram không cho phép thay đổi lúc này",
      );
      await removeAccountFromInput(account.username);
    throw error;
  }
}

async function handlePostSetupDialogs(page, account) {
  try {
    console.log("🔍 Xử lý popup sau khi bật 2FA...");
    await sleep(config.DELAYS.PAGE_LOAD);

    const isnewLook = await page.evaluate(() => {
      return Array.from(document.querySelectorAll("span")).some((el) =>
        el.textContent.includes("The messaging tab has a new look"),
      );
    });

    if (isnewLook) {
      console.log("🏠 Hoàn tất – đã về trang chủ");
      return true;
    }

    const notNowClicked = await page.evaluate(() => {
      const buttons = Array.from(
        document.querySelectorAll('div[role="button"]'),
      );
      const notNowBtn = buttons.find(
        (btn) => btn.textContent.trim() === "Not now",
      );

      if (notNowBtn) {
        notNowBtn.click();
        return true;
      }
      return false;
    });

    if (notNowClicked) {
      console.log("✓ Đã bấm 'Not now' thành công");
      await sleep(config.DELAYS.PAGE_LOAD);
      const isnewLook = await page.evaluate(() => {
        return Array.from(document.querySelectorAll("span")).some((el) =>
          el.textContent.includes("The messaging tab has a new look"),
        );
      });

      if (isnewLook) {
        console.log("🏠 Hoàn tất – đã về trang chủ");
        return true;
      }
    }

    await sleep(config.DELAYS.SHORT);

    const needsVerify = await page.evaluate(() => {
      return Array.from(document.querySelectorAll("span")).some((el) =>
        el.textContent.includes("Help us confirm you own this account"),
      );
    });

    if (needsVerify) {
      console.log("⚠️ Instagram yêu cầu verify lại account");

      await page.screenshot({
        path: `${config.SCREENSHOT_DIR}/${account.username}_verify_required.png`,
        fullPage: true,
      });

      await page.waitForSelector(
        'div[data-testid="primary-button"][aria-label="Send confirmation code"]',
        { timeout: 15000 },
      );

      await page.click(
        'div[data-testid="primary-button"][aria-label="Send confirmation code"]',
      );

      console.log("📧 Đã gửi mã xác nhận");
      await sleep(config.DELAYS.EXTRA_LONG);

      console.log("📧 Đang lấy mã 6 số từ GMX...");
      const code6Digit = await get6DigitCodeFromGMX(
        account,
        account.gmxEmail,
        account.gmxPassword,
        config.GMX.MAX_RETRIES,
      );

      console.log(`✓ Mã xác nhận: ${code6Digit}`);

      await page.waitForSelector('input[type="number"]', { timeout: 15000 });
      await page.click('input[type="number"]');
      await sleep(config.DELAYS.SHORT);
      await page.type('input[type="number"]', code6Digit, {
        delay: config.DELAYS.INPUT_TYPE,
      });

      console.log("✓ Đã nhập mã 6 số");

      await sleep(config.DELAYS.PAGE_LOAD);

      const yesBtn = await page.$(
        'div[data-testid="secondary-button"][aria-label="Yes, it\'s correct"]',
      );

      if (yesBtn) {
        console.log("✓ Xác nhận profile đúng");
        await yesBtn.click();
        await sleep(config.DELAYS.PAGE_LOAD);
      }
    }

    await sleep(config.DELAYS.EXTRA_LONG);

    const notNowClicked2 = await page.evaluate(() => {
      const buttons = Array.from(
        document.querySelectorAll('div[role="button"]'),
      );
      const notNowBtn = buttons.find(
        (btn) => btn.textContent.trim() === "Not now",
      );

      if (notNowBtn) {
        notNowBtn.click();
        return true;
      }
      return false;
    });

    if (notNowClicked2) {
      console.log("✓ Đã bấm 'Not now' thành công");
      await sleep(config.DELAYS.PAGE_LOAD);
    }

    const currentUrl = page.url();
    if (
      currentUrl.includes("instagram.com") &&
      !currentUrl.includes("challenge")
    ) {
      console.log("🏠 Hoàn tất – đã về trang chủ");
      return true;
    }

    console.log("⚠️ Không xác định được trạng thái cuối, vẫn cho pass");
    return true;
  } catch (error) {
    console.error("❌ Lỗi handlePostSetupDialogs:", error.message);
    await page
      .screenshot({
        path: `${config.SCREENSHOT_DIR}/${account.username}_post_setup_error.png`,
        fullPage: true,
      })
      .catch(() => {});
    throw error;
  }
}

// Bật 2FA cho một account
async function enable2FA(account, page) {
  console.log(`\n=== Xử lý account: ${account.username} ===`);

  try {
    console.log("Đang import cookies...");
    await page.goto(config.INSTAGRAM.BASE_URL, {
      waitUntil: config.BROWSER.WAIT_UNTIL,
      timeout: config.BROWSER.TIMEOUT,
    });

    await importCookies(page, account.cookies);

    console.log("Đang truy cập trang cài đặt 2FA...");
    await page.goto(config.INSTAGRAM.TWO_FACTOR_SETTINGS_URL, {
      waitUntil: config.BROWSER.WAIT_UNTIL,
      timeout: config.BROWSER.TIMEOUT,
    });

    await sleep(config.DELAYS.AFTER_CLICK);

    const hasChallenge = await page.evaluate(() => {
      return Array.from(document.querySelectorAll("h2")).some((h) =>
        h.innerText.includes("We Detected An Unusual Login Attempt"),
      );
    });

    if (hasChallenge) {
      const clicked = await page.evaluate(() => {
        const buttons = Array.from(
          document.querySelectorAll('div[role="button"]'),
        );
        const closeBtn = buttons.find(
          (btn) => btn.innerText.trim().toLowerCase() === "close",
        );
        if (closeBtn) {
          closeBtn.click();
          return true;
        }
        return false;
      });

      if (!clicked) {
        console.log("❌ Không tìm thấy nút Close");
        return false;
      }

      console.log("Đang truy cập lại trang cài đặt 2FA...");
      await page.goto(config.INSTAGRAM.TWO_FACTOR_SETTINGS_URL, {
        waitUntil: config.BROWSER.WAIT_UNTIL,
        timeout: config.BROWSER.TIMEOUT,
      });
    }

    await sleep(config.DELAYS.PAGE_LOAD);

    console.log(`Đang bật 2FA... cho ${account.username}`);

    await waitForText(page, account.username, 10000);
    await sleep(config.DELAYS.MEDIUM);

    await page.evaluate(
      (username, selector) => {
        const divs = Array.from(document.querySelectorAll(selector));
        const targetDiv = divs.find((d) => d.textContent.trim() === username);

        if (targetDiv) {
          let clickableParent = targetDiv.closest(
            'a, button, [role="button"], [onclick]',
          );

          if (!clickableParent) {
            clickableParent = targetDiv.closest(".x9f619.x1ja2u2z.x78zum5");
          }

          if (clickableParent) {
            clickableParent.click();
          } else {
            targetDiv.parentElement.parentElement.parentElement.parentElement.parentElement.click();
          }
        }
      },
      account.username,
      config.SELECTORS.TWO_FA.USERNAME_DIV,
    );

    // Đợi page load hoàn toàn
    await sleep(config.DELAYS.PAGE_LOAD);

    // Thử nhiều cách check khác nhau
    const cannotChangeNow = await page.evaluate(() => {
      // Method 1: Check spans
      const spans = Array.from(document.querySelectorAll("span"));
      const foundInSpan = spans.some((span) => {
        const text = span.textContent.trim().toLowerCase();
        return (
          text.includes("can't make this change") ||
          text.includes("cannot make this change")
        );
      });

      // Method 2: Check divs (có thể message nằm trong div)
      const divs = Array.from(document.querySelectorAll("div"));
      const foundInDiv = divs.some((div) => {
        const text = div.textContent.trim().toLowerCase();
        return (
          text.includes("can't make this change") ||
          text.includes("cannot make this change")
        );
      });

      // Method 3: Check toàn bộ body
      const bodyText = document.body.textContent.toLowerCase();
      const foundInBody =
        bodyText.includes("can't make this change") ||
        bodyText.includes("cannot make this change");

      console.log("Found in span:", foundInSpan);
      console.log("Found in div:", foundInDiv);
      console.log("Found in body:", foundInBody);

      return foundInSpan || foundInDiv || foundInBody;
    });

    if (cannotChangeNow) {
      console.log("⚠️ Instagram không cho phép thay đổi cài đặt lúc này!");

      // Screenshot để debug
      await page.screenshot({
        path: `${config.SCREENSHOT_DIR}/${account.username}_cant_make_change_error.png`,
        fullPage: true,
      });

      await writeFailedAccount(
        account,
        "Instagram không cho phép thay đổi lúc này",
      );
      await removeAccountFromInput(account.username);

      return {
        success: false,
        username: account.username,
        twoFA: "",
        error: "Instagram không cho phép thay đổi cài đặt lúc này",
      };
    }
    // Xử lý email verification nếu cần
    await handleEmailVerificationIfNeeded(page, account);

    const towFAIsOn = await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll("span"));
      return spans.some(
        (span) => span.textContent.trim() === "Two-factor authentication is on",
      );
    });

    if (towFAIsOn) {
      console.log("⚠️ Account đã bật 2fa rồi!");

      await writeFailedAccount(
        account,
        "Account đã bật 2fa rồi",
        config.FAILED_FILE,
      );
      await removeAccountFromInput(account.username);

      return {
        success: false,
        username: account.username,
        twoFA: "",
        error: "Account đã bật 2fa rồi",
      };
    }

    // Chọn phương thức Authentication App
    console.log("Đang chọn Authentication App...");
    await waitForText(page, "Duo Mobile", 10000);
    await sleep(config.DELAYS.MEDIUM);

    await page.evaluate(() => {
      const divs = Array.from(document.querySelectorAll("div.x1lliihq"));
      const target = divs.find(
        (d) =>
          d.textContent.includes("Duo Mobile") &&
          d.textContent.includes("Recommended"),
      );
      if (target) target.click();
    });

    await sleep(config.DELAYS.AFTER_CLICK);

    await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll("span"));
      const continueBtn = spans.find(
        (s) => s.textContent.trim() === "Continue",
      );
      if (continueBtn) continueBtn.closest('div[role="none"]').click();
    });

    await sleep(config.DELAYS.PAGE_LOAD);

    // Lấy 2FA Secret
    console.log("Đang lấy 2FA Secret...");
    await waitForText(page, "Set up two-factor authentication", 10000);
    await sleep(config.DELAYS.MEDIUM);

    const twoFASecret = await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll("span.x1lliihq"));
      const secretSpan = spans.find((s) =>
        /^[A-Z2-7\s]+$/.test(s.textContent.trim()),
      );
      if (secretSpan) {
        return secretSpan.textContent.trim().replace(/\s/g, "");
      }
      return "";
    });

    if (!twoFASecret) {
      throw new Error("Không tìm thấy 2FA Secret");
    }

    console.log("✓ 2FA Secret:", twoFASecret);

    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('div[role="none"]'));
      const nextBtn = buttons.find((btn) => btn.textContent.includes("Next"));
      if (nextBtn) nextBtn.click();
    });

    await sleep(config.DELAYS.AFTER_CLICK);

    // Lấy mã xác thực 6 số
    console.log("Đang lấy mã xác thực 6 số...");
    const verificationCode = await get2FAToken(twoFASecret);
    console.log(`✓ Mã xác thực: ${verificationCode}`);

    console.log("Đang nhập mã xác nhận...");
    await sleep(config.DELAYS.AFTER_CLICK);

    const inputSuccess = await tryInputSelectors(
      page,
      config.SELECTORS.TWO_FA.VERIFICATION_INPUT,
      verificationCode,
    );

    if (!inputSuccess) {
      throw new Error("Không thể nhập mã xác nhận");
    }

    await sleep(config.DELAYS.AFTER_CLICK);

    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('div[role="none"]'));
      const visibleNextBtns = buttons.filter((btn) => {
        if (!btn.textContent.includes("Next")) return false;
        const rect = btn.getBoundingClientRect();
        const isVisible =
          rect.width > 0 &&
          rect.height > 0 &&
          window.getComputedStyle(btn).visibility !== "hidden" &&
          window.getComputedStyle(btn).display !== "none";
        return isVisible;
      });

      if (visibleNextBtns.length > 0) {
        const lastBtn = visibleNextBtns[visibleNextBtns.length - 1];
        lastBtn.click();
      }
    });

    await sleep(2000);

    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('div[role="none"]'));
      const nextBtn = buttons.find((btn) => btn.textContent.includes("Next"));
      if (nextBtn) nextBtn.click();
    });

    console.log(`✓ Đã bật 2FA thành công cho ${account.username}`);

    await sleep(8000);

    await page.goto("https://www.instagram.com", {
      waitUntil: config.BROWSER.WAIT_UNTIL,
      timeout: 30000,
    });

    // XỬ LÝ CÁC POPUP SAU KHI BẬT 2FA
    await handlePostSetupDialogs(page, account);

    await sleep(5000);

    await removeAccountFromInput(account.username);

    return {
      account: `${account.username}|${account.password}|${account.igEmail}|${account.gmxPassword}|${account.posts}|${account.followers}|${account.following}|${account.cookies}\n`,
      success: true,
      username: account.username,
      twoFA: twoFASecret,
    };
  } catch (error) {
    console.error(`✗ Lỗi khi xử lý ${account.username}:`, error.message);

    await page
      .screenshot({
        path: `${config.SCREENSHOT_DIR}/${account.username}_error.png`,
        fullPage: true,
      })
      .catch(() => {});

    await writeFailedAccount(account, error.message, "chuabatduoc.txt");

    await removeAccountFromInput(account.username);

    return {
      account: `${account.username}|${account.password}|${account.igEmail}|${account.gmxPassword}|${account.posts}|${account.followers}|${account.following}|${account.cookies}\n`,
      success: false,
      username: account.username,
      twoFA: "",
      error: error.message,
    };
  }
}

// Ghi kết quả ra file output - chỉ ghi account thành công
async function writeSuccessAccount(
  account,
  twoFA,
  outputPath = config.OUTPUT_FILE,
) {
  try {
    const safeTwoFA = twoFA.includes(" ")
      ? twoFA
      : twoFA.match(/.{1,4}/g).join(" ");

    const line =
      [
        account.username,
        account.password,
        safeTwoFA,
        account.igEmail,
        account.gmxPassword,
        account.posts,
        account.followers,
        account.following,
        account.cookies,
      ].join("|") + "\n";

    await fs.appendFile(outputPath, line, "utf-8");
    console.log(`✓ Đã ghi ${account.username}`);
    return true;
  } catch (err) {
    console.error("❌ Lỗi ghi file:", err.message);
    throw err;
  }
}

async function writeFailedAccount(
  account,
  reason,
  filePath = config.FAILED_FILE,
) {
  try {
    const line = `${account.username}|${account.password}|${account.igEmail}|${account.gmxPassword}|${account.posts}|${account.followers}|${account.following}|${account.cookies}|${reason}\n`;
    await fs.appendFile(filePath, line, "utf-8");
    console.log(`📝 Đã ghi ${account.username} vào ${filePath}`);
  } catch (error) {
    console.error(`❌ Lỗi khi ghi file ${filePath}:`, error.message);
  }
}

async function removeAccountFromInput(
  username,
  inputFilePath = config.INPUT_FILE,
) {
  try {
    const content = await fs.readFile(inputFilePath, "utf-8");
    const lines = content.trim().split("\n");

    const remainingLines = lines.filter((line) => {
      const parts = line.split("|");
      return parts[0] !== username;
    });

    await fs.writeFile(
      inputFilePath,
      remainingLines.join("\n") + "\n",
      "utf-8",
    );
    console.log(`🗑️ Đã xóa ${username} khỏi ${inputFilePath}`);
  } catch (error) {
    console.error(`❌ Lỗi khi xóa account khỏi file:`, error.message);
  }
}

function getChromiumPath() {
  const fs = require("fs");
  const path = require("path");

  // Khi chạy từ pkg (file exe)
  if (process.pkg) {
    const baseDir = path.dirname(process.execPath);
    console.log(`📂 Base directory: ${baseDir}`);

    const chromiumDirs = [path.join(baseDir, ".local-chromium")];

    for (const dir of chromiumDirs) {
      console.log(`🔍 Checking: ${dir}`);

      try {
        if (fs.existsSync(dir)) {
          console.log(`   ✓ Found directory: ${dir}`);

          // Tìm trong chrome/
          const chromeDir = path.join(dir, "chrome");
          if (fs.existsSync(chromeDir)) {
            const versions = fs.readdirSync(chromeDir);
            console.log(`   📁 Chrome versions: ${versions.join(", ")}`);

            // Sắp xếp versions để lấy version mới nhất
            const sortedVersions = versions.sort().reverse();

            for (const version of sortedVersions) {
              const versionPath = path.join(chromeDir, version);

              // Các đường dẫn có thể có của chrome.exe
              const possiblePaths = [
                path.join(versionPath, "chrome-win", "chrome.exe"),
                path.join(versionPath, "chrome.exe"),
                path.join(
                  versionPath,
                  "win64-" + version,
                  "chrome-win",
                  "chrome.exe",
                ),
              ];

              for (const chromePath of possiblePaths) {
                console.log(`   🔍 Trying: ${chromePath}`);
                if (fs.existsSync(chromePath)) {
                  console.log(`✓ Tìm thấy Chromium: ${chromePath}`);
                  return chromePath;
                }
              }

              // Tìm chrome.exe ở bất kỳ đâu trong version folder
              const findChromeExe = (dir) => {
                const files = fs.readdirSync(dir);
                for (const file of files) {
                  const fullPath = path.join(dir, file);
                  const stat = fs.statSync(fullPath);

                  if (stat.isDirectory()) {
                    const result = findChromeExe(fullPath);
                    if (result) return result;
                  } else if (file === "chrome.exe") {
                    return fullPath;
                  }
                }
                return null;
              };

              const foundChrome = findChromeExe(versionPath);
              if (foundChrome) {
                console.log(`✓ Tìm thấy Chromium: ${foundChrome}`);
                return foundChrome;
              }
            }
          }
        }
      } catch (err) {
        console.log(`   ⚠️ Error checking ${dir}:`, err.message);
      }
    }

    console.error("❌ Không tìm thấy chrome.exe trong .local-chromium!");
    console.error(`Thư mục kiểm tra: ${baseDir}\\.local-chromium`);
    process.exit(1);
  }

  // Khi chạy bình thường (node index.js)
  const puppeteer = require("puppeteer");
  return puppeteer.executablePath();
}

async function launchBrowserWithSystemVPN() {
  try {
    const executablePath = getChromiumPath();
    console.log(`🔍 Chromium path: ${executablePath}`);

    const puppeteer = require("puppeteer");

    return await puppeteer.launch({
      headless: config.BROWSER.HEADLESS,
      executablePath: executablePath,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-blink-features=AutomationControlled",
        "--disable-web-security",
        "--disable-features=IsolateOrigins,site-per-process",
        `--window-size=${config.BROWSER.WINDOW_SIZE}`,
        `--window-position=${config.BROWSER.WINDOW_POSITION}`,
        "--lang=en-US",
        "--accept-lang=en-US",
      ],
    });
  } catch (error) {
    console.error("❌ Lỗi khởi động browser:", error.message);
    throw error;
  }
}

async function launchBrowserWithProxy(proxyUrl) {
  const executablePath = getChromiumPath();
  const puppeteer = require("puppeteer");

  return await puppeteer.launch({
    headless: config.BROWSER.HEADLESS,
    executablePath: executablePath,
    args: [
      `--proxy-server=${proxyUrl}`,
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-blink-features=AutomationControlled",
      "--disable-web-security",
      "--disable-features=IsolateOrigins,site-per-process",
      `--window-size=${config.BROWSER.WINDOW_SIZE}`,
      `--window-position=${config.BROWSER.WINDOW_POSITION}`,
      "--lang=en-US",
      "--accept-lang=en-US",
    ],
  });
}

async function checkCurrentIP(page) {
  try {
    await page.goto("https://api.ipify.org?format=json", {
      waitUntil: "networkidle0",
      timeout: 10000,
    });

    const ip = await page.evaluate(() => {
      return JSON.parse(document.body.textContent).ip;
    });

    console.log(`🌐 IP hiện tại: ${ip}`);
    return ip;
  } catch (error) {
    console.error("Không thể lấy IP:", error.message);
    return null;
  }
}

async function checkBrowserLocation() {
  const result = {
    geolocation: null,
    ipLocation: null,
    mismatch: false,
    error: null,
  };

  // 1️⃣ Lấy location từ Geolocation API
  try {
    result.geolocation = await new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        return reject("Geolocation not supported");
      }

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          });
        },
        (err) => reject(err.message),
        {
          enableHighAccuracy: true,
          timeout: 10000,
        },
      );
    });
  } catch (e) {
    result.error = "Geolocation error: " + e;
  }

  // 2️⃣ Lấy location theo IP
  try {
    const res = await fetch("https://ipinfo.io/json");
    const data = await res.json();

    if (data.loc) {
      const [lat, lon] = data.loc.split(",");
      result.ipLocation = {
        latitude: Number(lat),
        longitude: Number(lon),
        city: data.city,
        country: data.country,
        ip: data.ip,
      };
    }
  } catch (e) {
    result.error = "IP location error: " + e;
  }

  // 3️⃣ So sánh lệch location
  if (result.geolocation && result.ipLocation) {
    const latDiff = Math.abs(
      result.geolocation.latitude - result.ipLocation.latitude,
    );
    const lonDiff = Math.abs(
      result.geolocation.longitude - result.ipLocation.longitude,
    );

    // Lệch ~ >100km (1 độ ≈ 111km)
    if (latDiff > 1 || lonDiff > 1) {
      result.mismatch = true;
    }
  }

  return result;
}

// Main function
async function main() {
  let browser = null;
  let currentPage = null;
  let proxyList = [];
  let currentProxyIndex = 0;

  try {
    await fs.mkdir(config.SCREENSHOT_DIR, { recursive: true });

    console.log("Đang đọc file input...");
    const accounts = await readInputFile(config.INPUT_FILE);
    console.log(`✓ Tìm thấy ${accounts.length} accounts`);

    const totalAccounts = accounts.length;

    // Kiểm tra chế độ proxy
    const useSystemVPN = config.USE_SYSTEM_VPN || !config.PROXY.ENABLED;

    if (useSystemVPN) {
      console.log(
        "\n🌐 Chế độ: Sử dụng VPN hệ thống (ExpressVPN/Local Network)",
      );
      console.log("⚠️  Đảm bảo ExpressVPN đã được kích hoạt trước khi chạy!");
    } else {
      console.log("\n🌐 Chế độ: Sử dụng proxy từ 9proxy");
      const proxyCountToUse =
        totalAccounts > 10 ? config.PROXY.COUNT : totalAccounts;

      console.log("🌐 Đang lấy danh sách proxy từ 9proxy...");
      proxyList = await get9ProxyList(
        config.PROXY.API_URL,
        config.PROXY.COUNTRY,
        proxyCountToUse,
      );
      console.log(`✓ Đã lấy ${proxyList.length} proxy sẵn sàng sử dụng\n`);
    }

    console.log("\n📋 Sample account format:");
    console.log(`Username: ${accounts[0].username}`);
    console.log(`Password: ${accounts[0].password}`);
    console.log(`IG Email: ${accounts[0].igEmail}`);
    console.log(`Cookies length: ${accounts[0].cookies.length} chars\n`);

    const results = [];

    // Xử lý từng account
    for (let i = 0; i < accounts.length; i++) {
      const account = accounts[i];
      console.log(`\n${"=".repeat(60)}`);
      console.log(
        `[${i + 1}/${accounts.length}] Đang xử lý: ${account.username}`,
      );
      console.log("=".repeat(60));

      // Quản lý browser và proxy
      if (useSystemVPN) {
        // Chế độ VPN hệ thống - khởi động browser mới mỗi N accounts
        const shouldRestartBrowser =
          i % config.PROXY.ACCOUNTS_PER_PROXY === 0 || !browser;

        if (shouldRestartBrowser) {
          if (browser) {
            console.log("🔄 Khởi động lại browser để làm mới session...");
            if (currentPage) {
              await currentPage.close().catch(() => {});
              currentPage = null; // ← QUAN TRỌNG
            }
            await browser.close().catch(() => {});
            browser = null;
            await sleep(3000);
          }

          console.log("🚀 Đang khởi động browser (sử dụng VPN hệ thống)...");
          browser = await launchBrowserWithSystemVPN();
          console.log("✓ Browser đã sẵn sàng");
        }
      } else {
        // Chế độ proxy - chuyển proxy mới
        if (i % config.PROXY.ACCOUNTS_PER_PROXY === 0) {
          const currentProxy = proxyList[currentProxyIndex % proxyList.length];
          console.log(
            `\n🔄 Đổi sang proxy mới: ${currentProxy} (${
              currentProxyIndex + 1
            }/${proxyList.length})`,
          );

          if (browser) {
            console.log("Đang đóng browser cũ...");
            if (currentPage) {
              await currentPage.close().catch(() => {});
              currentPage = null; // ← QUAN TRỌNG
            }
            await browser.close().catch(() => {});
            browser = null;
          }

          console.log("Đợi 3 giây...");
          await sleep(config.DELAYS.PAGE_LOAD);

          console.log("Đang khởi động browser với proxy mới...");
          browser = await launchBrowserWithProxy(currentProxy);
          console.log(`✓ Đã khởi động browser với proxy: ${currentProxy}`);

          currentProxyIndex++;

          // Lấy lại proxy list nếu hết
          if (
            currentProxyIndex >= proxyList.length &&
            i + config.PROXY.ACCOUNTS_PER_PROXY < accounts.length
          ) {
            console.log(
              "\n🔄 Đã dùng hết proxy list, đang lấy danh sách mới...",
            );
            proxyList = await get9ProxyList(
              config.PROXY.API_URL,
              config.PROXY.COUNTRY,
              config.PROXY.COUNT,
            );
            currentProxyIndex = 0;
            console.log(`✓ Đã lấy ${proxyList.length} proxy mới\n`);
          }
        }
      }

      // Tạo page mới SAU KHI restart browser (nếu có)
      if (!currentPage) {
        currentPage = await browser.newPage();
      }

      // Check IP SAU KHI đã có page mới
      const currentIP = await checkCurrentIP(currentPage);
      checkBrowserLocation().then((res) => {
        console.log("📍 Browser Geolocation:", res.geolocation);
        console.log("🌐 IP Location:", res.ipLocation);
        console.log("⚠️ Location mismatch:", res.mismatch);
      });
      const startTime = Date.now();

      const result = await enable2FA(account, currentPage);

      const endTime = Date.now();
      const durationMs = endTime - startTime;

      const minutes = Math.floor(durationMs / 60000);
      const seconds = Math.floor((durationMs % 60000) / 1000);

      console.log(
        `⏱️ Thời gian xử lý ${account.username}: ${minutes} phút ${seconds} giây trên IP: ${currentIP}`,
      );

      results.push({
        ...result,
        ip: currentIP, // Lưu IP vào result để track
      });

      // Ghi ngay vào file tương ứng
      try {
        if (result.success) {
          await writeSuccessAccount(account, result.twoFA);
        } else {
          console.log(`✗ ${account.username} đã được ghi vào file thất bại`);
        }
      } catch (error) {
        console.error(
          `⚠️ Không thể ghi kết quả cho ${account.username}:`,
          error.message,
        );
      }

      await currentPage.close().catch(() => {});
      currentPage = null;

      if (i < accounts.length - 1) {
        const waitTime = config.DELAYS.BETWEEN_ACCOUNTS / 1000;
        console.log(
          `\n⏳ Đợi ${waitTime} giây trước khi xử lý account tiếp theo...`,
        );
        await sleep(config.DELAYS.BETWEEN_ACCOUNTS);
      }
    }

    if (browser) {
      await browser.close();
    }

    // Tổng kết
    console.log("\n" + "=".repeat(60));
    console.log("✓ HOÀN THÀNH");
    console.log("=".repeat(60));

    console.log("\n" + "=".repeat(60));
    console.log("KẾT QUẢ TỔNG HỢP");
    console.log("=".repeat(60));

    const successful = results.filter((r) => r.success).length;
    const failed = results.filter((r) => !r.success).length;

    console.log(`✓ Thành công: ${successful}/${accounts.length}`);
    console.log(`✗ Thất bại: ${failed}/${accounts.length}`);
    console.log(
      `📊 Tỷ lệ thành công: ${((successful / accounts.length) * 100).toFixed(
        1,
      )}%`,
    );

    if (useSystemVPN) {
      console.log(`🌐 Đã sử dụng VPN hệ thống (ExpressVPN)`);
    } else {
      console.log(
        `🌐 Đã sử dụng ${Math.min(
          currentProxyIndex,
          proxyList.length,
        )} proxy khác nhau`,
      );
    }

    console.log("\nChi tiết:");

    results.forEach((r, i) => {
      const status = r.success ? "✓" : "✗";
      const detail = r.success
        ? `Thành công - 2FA: ${r.twoFA}`
        : `Lỗi: ${r.error}`;

      let connectionInfo = "";
      if (useSystemVPN) {
        connectionInfo = "[VPN: System]";
      } else {
        const proxyUsed =
          proxyList[
            Math.floor(i / config.PROXY.ACCOUNTS_PER_PROXY) % proxyList.length
          ];
        connectionInfo = `[Proxy: ${proxyUsed}]`;
      }

      console.log(
        `${status} ${i + 1}. ${r.username}: ${detail} ${connectionInfo}`,
      );
    });

    console.log("\n" + "=".repeat(60));

    await fs.writeFile(config.REPORT_FILE, JSON.stringify(results, null, 2));
    console.log(`✓ Đã lưu báo cáo chi tiết vào ${config.REPORT_FILE}`);
    console.log(`✓ File output cuối cùng: ${config.OUTPUT_FILE}`);
  } catch (error) {
    console.error("❌ Lỗi nghiêm trọng:", error);

    if (currentPage) {
      await currentPage.close().catch(() => {});
    }
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

// Chạy chương trình
main()
  .then(() => {
    console.log("🚀 Hoàn tất! Nhấn Enter để thoát...");

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    rl.question("", () => {
      rl.close();
    });
  })
  .catch((err) => {
    console.error("❌ Lỗi:", err);
  });
