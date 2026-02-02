const puppeteer = require("puppeteer");
const imaps = require("imap-simple");
const fs = require("fs").promises;
const https = require("https");
const http = require("http");
const { simpleParser } = require("mailparser");
const readline = require("readline");
const path = require("path");
const config = require("./configs/configgmxnet2");

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Safely close page with error handling
 */
async function safeClosePage(page) {
  if (page && !page.isClosed()) {
    try {
      await page.close();
    } catch (error) {
      console.error("⚠️ Error closing page:", error.message);
    }
  }
}

/**
 * Safely close browser with error handling
 */
async function safeCloseBrowser(browser) {
  if (browser) {
    try {
      await browser.close();
    } catch (error) {
      console.error("⚠️ Error closing browser:", error.message);
    }
  }
}

/**
 * Take screenshot with error handling
 */
async function safeScreenshot(page, filepath) {
  try {
    if (page && !page.isClosed()) {
      await page.screenshot({ path: filepath, fullPage: true });
      console.log(`📸 Screenshot saved: ${filepath}`);
    }
  } catch (error) {
    console.error(`⚠️ Failed to save screenshot: ${error.message}`);
  }
}

/**
 * Get IMAP configuration for email service
 */
const getImapConfig = (
  email,
  password,
  host = config.GMX.IMAP_HOST,
  port = config.GMX.IMAP_PORT,
) => ({
  imap: {
    user: email,
    password: password,
    host: host,
    port: port,
    tls: true,
    authTimeout: 10000,
    tlsOptions: { rejectUnauthorized: false },
  },
});

// ============================================================================
// EMAIL FUNCTIONS
// ============================================================================

/**
 * Extract verification code from email content
 */
function extractVerificationCode(textContent, digitCount) {
  const pattern = new RegExp(`\\b\\d{${digitCount}}\\b`);
  const match = textContent.match(pattern);
  return match ? match[0] : null;
}

/**
 * Generic function to get verification code from email
 */
async function getVerificationCodeFromEmail(
  account,
  email,
  password,
  digitCount,
  maxRetries = config.GMX.MAX_RETRIES,
  host = config.GMX.IMAP_HOST,
  port = config.GMX.IMAP_PORT,
) {
  console.log(
    `📧 Connecting to email: ${email} (looking for ${digitCount}-digit code)`,
  );
  const config_imap = getImapConfig(email, password, host, port);
  let connection = null;

  try {
    connection = await imaps.connect(config_imap);
    console.log("✓ Email connection established");

    await connection.openBox("INBOX");

    const searchStartTime = new Date();
    console.log(
      `⏰ Searching for emails after: ${searchStartTime.toISOString()}`,
    );

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      console.log(
        `🔍 Attempt ${attempt}/${maxRetries} - Searching for Instagram email...`,
      );

      const searchCriteria = [["FROM", "Instagram"]];
      const fetchOptions = {
        bodies: ["HEADER", "TEXT", ""],
        markSeen: false,
      };

      const messages = await connection.search(searchCriteria, fetchOptions);

      if (messages.length > 0) {
        console.log(`✓ Found ${messages.length} email(s) from Instagram`);

        const emailsWithTime = [];

        for (const message of messages) {
          const all = message.parts.find((part) => part.which === "");
          if (!all) continue;

          const emailBody = all.body;
          const parsed = await simpleParser(emailBody);
          const emailDate = parsed.date;
          const textContent = parsed.text || parsed.html || "";

          const emailTime = new Date(emailDate);
          const bufferTime = new Date(searchStartTime.getTime() - 30000); // 30s buffer

          if (emailTime >= bufferTime) {
            const code = extractVerificationCode(textContent, digitCount);

            if (code) {
              emailsWithTime.push({
                uid: message.attributes.uid,
                date: emailTime,
                code: code,
                textContent: textContent.substring(0, 200),
              });
            }
          }
        }

        emailsWithTime.sort((a, b) => b.date - a.date);

        if (emailsWithTime.length > 0) {
          const latestEmail = emailsWithTime[0];
          console.log(
            `📅 Email time: ${latestEmail.date.toISOString()} (UID: ${latestEmail.uid})`,
          );
          console.log(`📄 Email preview:`, latestEmail.textContent);
          console.log(`✓ Found verification code: ${latestEmail.code}`);

          await connection.addFlags(latestEmail.uid, "\\Seen");
          return latestEmail.code;
        } else {
          console.log(
            `⚠️ No new emails found after ${searchStartTime.toISOString()}`,
          );
        }
      } else {
        console.log("⚠️ No emails from Instagram");
      }

      if (attempt < maxRetries) {
        console.log(
          `⏳ Waiting ${config.GMX.RETRY_DELAY / 1000}s before retry...`,
        );
        await sleep(config.GMX.RETRY_DELAY);
      }
    }

    throw new Error(
      `Verification email not found after ${maxRetries} attempts`,
    );
  } catch (error) {
    console.error("❌ Email retrieval error:", error.message);
    throw error;
  } finally {
    if (connection) {
      try {
        connection.end();
        console.log("✓ Email connection closed");
      } catch (err) {
        console.error("⚠️ Error closing email connection:", err.message);
      }
    }
  }
}

/**
 * Get 8-digit code from GMX email
 */
async function get8DigitCodeFromGMX(account, igMail, gmxPassword, maxRetries) {
  try {
    console.log(igMail, "|", gmxPassword);
    return await getVerificationCodeFromEmail(
      account,
      igMail,
      gmxPassword,
      8,
      maxRetries,
    );
  } catch (error) {
    throw new Error(`Failed to get 8-digit code: ${error.message}`);
  }
}

/**
 * Get 6-digit code from GMX email
 */
async function get6DigitCodeFromGMX(
  account,
  gmxEmail,
  gmxPassword,
  maxRetries,
) {
  try {
    return await getVerificationCodeFromEmail(
      account,
      gmxEmail,
      gmxPassword,
      6,
      maxRetries,
    );
  } catch (error) {
    throw new Error(`Failed to get 6-digit code: ${error.message}`);
  }
}

// ============================================================================
// HOTMAIL FUNCTIONS
// ============================================================================

/**
 * Read hotmail list from file
 */
async function readHotmailFile(filePath = "hotmail.txt") {
  try {
    const content = await fs.readFile(filePath, "utf-8");
    const lines = content
      .trim()
      .split("\n")
      .filter((line) => line.trim());

    return lines.map((line) => {
      const parts = line.split("|");
      if (parts.length < 4) {
        throw new Error(
          `Invalid hotmail format: expected 4 fields (email|password|refresh_token|client_id)`,
        );
      }
      return {
        hotmail: parts[0]?.trim() || "",
        hotmailPassword: parts[1]?.trim() || "",
        refreshToken: parts[2]?.trim() || "",
        clientId: parts[3]?.trim() || "",
      };
    });
  } catch (error) {
    console.error(`❌ Error reading hotmail file: ${error.message}`);
    throw error;
  }
}

/**
 * Get verification code from hotmail using dongvanfb.net API
 */
async function getHotmailVerificationCode(
  browser,
  hotmailData,
  maxRetries = 10,
) {
  const url = "https://dongvanfb.net/read_mail_box/";
  const emailLine = `${hotmailData.hotmail}|${hotmailData.hotmailPassword}|${hotmailData.refreshToken}|${hotmailData.clientId}`;

  console.log(`📧 Getting verification code from: ${hotmailData.hotmail}`);

  const mailPage = await browser.newPage();

  try {
    await mailPage.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      console.log(`🔍 Attempt ${attempt}/${maxRetries}`);

      try {
        // ⌨️ nhập email info - NHANH HƠN
        await mailPage.waitForSelector("#list_email", { timeout: 10000 });

        // Set value trực tiếp thay vì type từng ký tự
        await mailPage.evaluate((text) => {
          const input = document.querySelector("#list_email");
          input.value = text;
          // Trigger input event để website nhận biết có thay đổi
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }, emailLine);

        // 🖱️ bấm nút đọc mail
        await mailPage.click(".btn-checked");

        // ⏳ đợi code xuất hiện
        await mailPage.waitForSelector("td.readmail_code span[id]", {
          timeout: 15000,
        });

        const code = await mailPage.$eval("td.readmail_code span[id]", (el) =>
          el.textContent.trim(),
        );

        if (/^\d{6}$/.test(code)) {
          console.log(`✅ Found verification code: ${code}`);
          return code;
        }
      } catch (err) {
        console.log("⚠️ Chưa có code, thử lại...");
      }

      await new Promise((r) => setTimeout(r, 5000));
      await mailPage.reload({ waitUntil: "domcontentloaded" });
    }

    throw new Error("Không lấy được mã xác minh sau nhiều lần thử");
  } finally {
    await mailPage.close(); // 🧹 đóng tab sau khi xong
  }
}

/**
 * Remove used hotmail from file
 */
async function removeHotmailFromFile(hotmail, filePath = config.HOTMAIL_FILE) {
  try {
    const content = await fs.readFile(filePath, "utf-8");
    const lines = content.trim().split("\n");

    const remainingLines = lines.filter((line) => {
      const parts = line.split("|");
      return parts[0]?.trim() !== hotmail;
    });

    await fs.writeFile(filePath, remainingLines.join("\n") + "\n", "utf-8");
    console.log(`🗑️ Removed hotmail from file: ${hotmail}`);
  } catch (error) {
    console.error(`❌ Error removing hotmail from file: ${error.message}`);
  }
}

// ============================================================================
// FILE I/O FUNCTIONS
// ============================================================================

/**
 * Read and parse input file
 */
async function readInputFile(filePath) {
  try {
    const content = await fs.readFile(filePath, "utf-8");
    const lines = content
      .trim()
      .split("\n")
      .filter((line) => line.trim());

    return lines.map((line, index) => {
      const parts = line.split("|");

      if (parts.length < 8) {
        throw new Error(
          `Invalid format at line ${index + 1}: expected 8 fields, got ${parts.length}`,
        );
      }

      return {
        username: parts[0]?.trim() || "",
        password: parts[1]?.trim() || "",
        twoFA: "",
        igEmail: parts[2]?.trim() || "",
        gmxPassword: parts[3]?.trim() || "",
        yopMail: parts[4]?.trim() || "",
        posts: parts[5]?.trim() || "",
        followers: parts[6]?.trim() || "",
        following: parts[7]?.trim() || "",
        cookies: parts[8]?.trim() || "",
      };
    });
  } catch (error) {
    console.error(`❌ Error reading input file: ${error.message}`);
    throw error;
  }
}

/**
 * Write successful account to output file with NEW FORMAT including hotmail data
 */
async function writeSuccessAccount(
  account,
  twoFA,
  hotmailData,
  outputPath = config.OUTPUT_FILE,
) {
  try {
    const safeTwoFA = twoFA.includes(" ")
      ? twoFA
      : twoFA.match(/.{1,4}/g).join(" ");

    // NEW FORMAT: username|password|2FA|gmx.de|pass mail gốc|yopmail|post|follower|following|hotmail|passwordhotmail|refresh_token|client_id|cookie
    const line =
      [
        account.username,
        account.password,
        safeTwoFA,
        account.igEmail,
        account.gmxPassword,
        account.yopMail,
        account.posts,
        account.followers,
        account.following,
        hotmailData?.hotmail || "",
        hotmailData?.hotmailPassword || "",
        hotmailData?.refreshToken || "",
        hotmailData?.clientId || "",
        account.cookies,
      ].join("|") + "\n";

    await fs.appendFile(outputPath, line, "utf-8");
    console.log(
      `✓ Success saved: ${account.username} (with hotmail: ${hotmailData?.hotmail || "N/A"})`,
    );
    return true;
  } catch (error) {
    console.error(`❌ Error writing success file: ${error.message}`);
    throw error;
  }
}

/**
 * Write failed account to failed file
 */
async function writeFailedAccount(
  account,
  reason,
  filePath = config.FAILED_FILE,
) {
  try {
    const line = `${account.username}|${account.password}|${account.igEmail}|${account.gmxPassword}|${account.yopMail}|${account.posts}|${account.followers}|${account.following}|${account.cookies}|${reason}\n`;
    await fs.appendFile(filePath, line, "utf-8");
    console.log(`📝 Failed account saved: ${account.username} - ${reason}`);
  } catch (error) {
    console.error(`❌ Error writing failed file: ${error.message}`);
  }
}

/**
 * Remove account from input file after processing
 */
async function removeAccountFromInput(
  username,
  inputFilePath = config.INPUT_FILE,
) {
  try {
    const content = await fs.readFile(inputFilePath, "utf-8");
    const lines = content.trim().split("\n");

    const remainingLines = lines.filter((line) => {
      const parts = line.split("|");
      return parts[0]?.trim() !== username;
    });

    await fs.writeFile(
      inputFilePath,
      remainingLines.join("\n") + "\n",
      "utf-8",
    );
    console.log(`🗑️ Removed from input: ${username}`);
  } catch (error) {
    console.error(`❌ Error removing account from input: ${error.message}`);
  }
}

// ============================================================================
// PROXY & NETWORK FUNCTIONS
// ============================================================================

/**
 * Get proxy list from 9proxy API
 */
async function get9ProxyList(apiUrl, country, num) {
  console.log(`Fetching ${num} proxies from 9proxy (country: ${country})...`);

  try {
    const url = `${apiUrl}?t=2&num=${num}&country=${country}`;
    console.log(`📡 Request URL: ${url}`);

    const protocol = url.startsWith("https") ? https : http;

    const response = await new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("Request timeout")),
        15000,
      );

      protocol
        .get(url, (res) => {
          let data = "";

          if (res.statusCode !== 200) {
            clearTimeout(timeout);
            reject(new Error(`HTTP ${res.statusCode}: ${res.statusMessage}`));
            return;
          }

          res.on("data", (chunk) => (data += chunk));
          res.on("end", () => {
            clearTimeout(timeout);
            resolve(data);
          });
        })
        .on("error", (err) => {
          clearTimeout(timeout);
          reject(err);
        });
    });

    console.log(`📥 Raw response: ${response}`);

    const json = JSON.parse(response);
    console.log(`📦 Parsed JSON:`, json);

    if (json.error !== false) {
      throw new Error(json.message || "Proxy API error");
    }

    const proxyList = json.data;
    console.log(`✓ Retrieved ${proxyList.length} proxies:`);
    proxyList.forEach((proxy, index) => {
      console.log(`  ${index + 1}. ${proxy}`);
    });

    return proxyList;
  } catch (error) {
    console.error("❌ Proxy retrieval error:", error.message);
    throw error;
  }
}

/**
 * Get 2FA token from secret
 */
async function get2FAToken(secret) {
  console.log(`Fetching 2FA code from secret: ${secret}`);

  try {
    const url = `${config.TWO_FA.API_URL}/${secret}`;
    const response = await new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("Request timeout")),
        10000,
      );

      https
        .get(url, (res) => {
          let data = "";
          res.on("data", (chunk) => (data += chunk));
          res.on("end", () => {
            clearTimeout(timeout);
            resolve(data);
          });
        })
        .on("error", (err) => {
          clearTimeout(timeout);
          reject(err);
        });
    });

    const json = JSON.parse(response);
    const token = json.token;
    console.log(`✓ 2FA token retrieved: ${token}`);
    return token;
  } catch (error) {
    console.error("❌ 2FA token retrieval error:", error.message);
    throw error;
  }
}

/**
 * Check current IP address
 */
async function checkCurrentIP(page) {
  try {
    await page.goto("https://api.ipify.org?format=json", {
      waitUntil: "networkidle0",
      timeout: 10000,
    });

    const ip = await page.evaluate(() => {
      return JSON.parse(document.body.textContent).ip;
    });

    console.log(`🌐 Current IP: ${ip}`);
    return ip;
  } catch (error) {
    console.error("⚠️ Cannot retrieve IP:", error.message);
    return null;
  }
}

// ============================================================================
// BROWSER & PAGE FUNCTIONS
// ============================================================================

/**
 * Get Chromium executable path
 */
function getChromiumPath() {
  const fs = require("fs");
  const path = require("path");

  if (process.pkg) {
    const baseDir = path.dirname(process.execPath);
    console.log(`📂 Base directory: ${baseDir}`);

    const chromiumDirs = [path.join(baseDir, ".local-chromium")];

    for (const dir of chromiumDirs) {
      console.log(`🔍 Checking: ${dir}`);

      try {
        if (fs.existsSync(dir)) {
          console.log(`   ✓ Found directory: ${dir}`);

          const chromeDir = path.join(dir, "chrome");
          if (fs.existsSync(chromeDir)) {
            const versions = fs.readdirSync(chromeDir);
            console.log(`   📁 Chrome versions: ${versions.join(", ")}`);

            const sortedVersions = versions.sort().reverse();

            for (const version of sortedVersions) {
              const versionPath = path.join(chromeDir, version);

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
                  console.log(`✓ Found Chromium: ${chromePath}`);
                  return chromePath;
                }
              }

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
                console.log(`✓ Found Chromium: ${foundChrome}`);
                return foundChrome;
              }
            }
          }
        }
      } catch (err) {
        console.log(`   ⚠️ Error checking ${dir}:`, err.message);
      }
    }

    console.error("❌ chrome.exe not found in .local-chromium!");
    console.error(`Checked directory: ${baseDir}\\.local-chromium`);
    process.exit(1);
  }

  const puppeteer = require("puppeteer");
  return puppeteer.executablePath();
}

/**
 * Launch browser with system VPN
 */
async function launchBrowserWithSystemVPN() {
  try {
    const executablePath = getChromiumPath();
    console.log(`🔍 Chromium path: ${executablePath}`);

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
    console.error("❌ Browser launch error:", error.message);
    throw error;
  }
}

/**
 * Launch browser with proxy
 */
async function launchBrowserWithProxy(proxyUrl, proxyType = "socks5") {
  try {
    const executablePath = getChromiumPath();
    const [host, port] = proxyUrl.split(":");

    console.log(
      `🔌 Launching browser with ${proxyType} proxy: ${host}:${port}`,
    );

    const browser = await puppeteer.launch({
      headless: config.BROWSER.HEADLESS,
      executablePath: executablePath,
      args: [
        `--proxy-server=${proxyType}://${host}:${port}`,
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
      timeout: 60000,
    });

    console.log("🔍 Verifying proxy connection...");
    const testPage = await browser.newPage();

    try {
      await testPage.goto("https://api.ipify.org?format=json", {
        waitUntil: "networkidle0",
        timeout: 15000,
      });

      const ipData = await testPage.evaluate(() => {
        return document.body.textContent;
      });

      const proxyIP = JSON.parse(ipData).ip;
      console.log(`✅ Proxy working! IP: ${proxyIP}`);

      await testPage.close();
      return browser;
    } catch (verifyError) {
      console.error(`❌ Proxy verification failed: ${verifyError.message}`);
      await testPage.close();
      await browser.close();
      throw new Error(`Proxy ${proxyUrl} not working: ${verifyError.message}`);
    }
  } catch (error) {
    console.error("❌ Browser launch with proxy error:", error.message);
    throw error;
  }
}

/**
 * Import cookies into page
 */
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
      expires: cookie.expirationDate || undefined,
    }));

    await page.setCookie(...formattedCookies);
    console.log("✓ Cookies imported");
  } catch (error) {
    console.error("❌ Cookie import error:", error.message);
    throw error;
  }
}

/**
 * Wait for element with retry
 */
async function waitForElement(page, selector, timeout = 10000) {
  try {
    await page.waitForSelector(selector, { timeout });
    return true;
  } catch (error) {
    console.log(`⚠️ Timeout waiting for selector: ${selector}`);
    return false;
  }
}

/**
 * Wait for text content
 */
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

/**
 * Try multiple input selectors
 */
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
        console.log(`✓ Input successful with selector: ${selector}`);
        return true;
      }
    } catch (error) {
      console.log(`⚠️ Failed with selector ${selector}: ${error.message}`);
      continue;
    }
  }
  return false;
}

// ============================================================================
// INSTAGRAM AUTOMATION FUNCTIONS
// ============================================================================

/**
 * Handle email verification if required
 */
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
      console.log("✓ No email verification required");
      return true;
    }

    await sleep(config.DELAYS.EXTRA_LONG);
    console.log("⚠️ Instagram requires email verification!");

    console.log("📧 Retrieving verification code from email...");
    const code8Digit = await get8DigitCodeFromGMX(
      account,
      account.igEmail,
      account.gmxPassword,
      config.GMX.MAX_RETRIES,
    );

    console.log(`✓ Verification code retrieved: ${code8Digit}`);

    const inputSuccess = await tryInputSelectors(
      page,
      config.SELECTORS.EMAIL_VERIFICATION.INPUT,
      code8Digit,
    );

    if (!inputSuccess) {
      throw new Error("Could not find input field for verification code");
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

    console.log("✓ Email verification successful!");
    return true;
  } catch (error) {
    console.error("❌ Email verification error:", error.message);
    await safeScreenshot(
      page,
      `${config.SCREENSHOT_DIR}/${account.username}_email_verification_failed.png`,
    );
    throw error;
  }
}

/**
 * Handle post-setup dialogs
 */
async function handlePostSetupDialogs(page, account) {
  try {
    console.log("🔍 Handling post-2FA setup dialogs...");
    await sleep(config.DELAYS.PAGE_LOAD);
    
    const currentUrlFast = page.url();

    if (
      currentUrlFast.includes("instagram.com") &&
      !currentUrlFast.includes("challenge") &&
      !currentUrlFast.includes("accounts")
    ) {
      console.log("🏠 Already at homepage — skipping dialog handling");
      return true;
    }

    const isNewLook = await page.evaluate(() => {
      return Array.from(document.querySelectorAll("span")).some((el) =>
        el.textContent.includes("The messaging tab has a new look"),
      );
    });

    if (isNewLook) {
      console.log("🏠 Completed – returned to homepage");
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
      console.log("✓ Clicked 'Not now'");
      await sleep(config.DELAYS.PAGE_LOAD);

      const isNewLook = await page.evaluate(() => {
        return Array.from(document.querySelectorAll("span")).some((el) =>
          el.textContent.includes("The messaging tab has a new look"),
        );
      });

      if (isNewLook) {
        console.log("🏠 Completed – returned to homepage");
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
      console.log("⚠️ Instagram requires account verification");

      await safeScreenshot(
        page,
        `${config.SCREENSHOT_DIR}/${account.username}_verify_required.png`,
      );

      await page.waitForSelector(
        'div[data-testid="primary-button"][aria-label="Send confirmation code"]',
        { timeout: 15000 },
      );

      await page.click(
        'div[data-testid="primary-button"][aria-label="Send confirmation code"]',
      );

      console.log("📧 Confirmation code sent");
      await sleep(config.DELAYS.EXTRA_LONG);

      console.log("📧 Retrieving 6-digit code from email...");
      const code6Digit = await get6DigitCodeFromGMX(
        account,
        account.igEmail,
        account.gmxPassword,
        config.GMX.MAX_RETRIES,
      );

      console.log(`✓ Confirmation code: ${code6Digit}`);

      await page.waitForSelector('input[type="number"]', { timeout: 15000 });
      await page.click('input[type="number"]');
      await sleep(config.DELAYS.SHORT);
      await page.type('input[type="number"]', code6Digit, {
        delay: config.DELAYS.INPUT_TYPE,
      });

      console.log("✓ 6-digit code entered");
      await sleep(config.DELAYS.PAGE_LOAD);

      const yesBtn = await page.$(
        'div[data-testid="secondary-button"][aria-label="Yes, it\'s correct"]',
      );

      if (yesBtn) {
        console.log("✓ Confirming profile");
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
      console.log("✓ Clicked 'Not now' (second time)");
      await sleep(config.DELAYS.PAGE_LOAD);
    }

    const currentUrl = page.url();
    if (
      currentUrl.includes("instagram.com") &&
      !currentUrl.includes("challenge")
    ) {
      console.log("🏠 Completed – returned to homepage");
      return true;
    }

    console.log("⚠️ Final state uncertain, continuing anyway");
    return true;
  } catch (error) {
    console.error("❌ Post-setup dialog error:", error.message);
    await safeScreenshot(
      page,
      `${config.SCREENSHOT_DIR}/${account.username}_post_setup_error.png`,
    );
    throw error;
  }
}

/**
 * Add hotmail to Instagram account
 */
async function addHotmailToAccount(browser, page, account, hotmailData) {
  console.log(`\n📧 === ADDING HOTMAIL: ${hotmailData.hotmail} ===`);

  try {
    // Navigate to add email page
    const addEmailUrl =
      "https://accountscenter.instagram.com/personal_info/contact_points/?contact_point_type=email&dialog_type=add_contact_point";
    console.log("Navigating to add email page...");

    await page.goto(addEmailUrl, {
      waitUntil: config.BROWSER.WAIT_UNTIL,
      timeout: config.BROWSER.TIMEOUT,
    });

    await sleep(config.DELAYS.PAGE_LOAD);

    // Wait for and enter hotmail address
    console.log("Entering hotmail address...");
    await waitForText(page, "Add an email address", 10000);
    await sleep(config.DELAYS.MEDIUM);

    // Find and fill email input
    const emailInputSelectors = [
      'input[type="text"][aria-invalid="false"]',
      'input[dir="ltr"][type="text"]',
      "input.x1i10hfl.xggy1nq",
    ];

    const emailInputSuccess = await tryInputSelectors(
      page,
      emailInputSelectors,
      hotmailData.hotmail,
      true,
    );

    if (!emailInputSuccess) {
      throw new Error("Could not find email input field");
    }

    await sleep(config.DELAYS.MEDIUM);

    // Check the Instagram account checkbox
    console.log("Selecting Instagram account...");
    const checkboxClicked = await page.evaluate((username) => {
      const labels = Array.from(document.querySelectorAll("label"));

      for (const label of labels) {
        const usernameDiv = label.querySelector("div.x1qjc9v5.x9f619.x78zum5");
        if (usernameDiv && usernameDiv.textContent.includes(username)) {
          const checkbox = label.querySelector('input[type="checkbox"]');
          if (checkbox && !checkbox.checked) {
            checkbox.click();
            return true;
          }
        }
      }
      return false;
    }, account.username);

    if (!checkboxClicked) {
      console.log("⚠️ Checkbox might already be checked or not found");
    }

    await sleep(config.DELAYS.MEDIUM);

    // Click Next button
    console.log("Clicking Next button...");
    const nextClicked = await page.evaluate(() => {
      const buttons = Array.from(
        document.querySelectorAll('div[role="button"]'),
      );
      const nextBtn = buttons.find((btn) => {
        const span = btn.querySelector("span");
        return span && span.textContent.trim() === "Next";
      });

      if (nextBtn) {
        nextBtn.click();
        return true;
      }
      return false;
    });

    if (!nextClicked) {
      throw new Error("Could not click Next button");
    }

    await sleep(config.DELAYS.PAGE_LOAD);

    await handleEmailVerificationIfNeeded(page, account);

    // Wait for verification code dialog
    console.log("Waiting for verification code dialog...");
    await waitForText(page, "Enter your confirmation code", 10000);
    await sleep(config.DELAYS.MEDIUM);

    // **RETRY LOGIC CHO VERIFICATION CODE**
    const maxCodeRetries = config.RETRY.MAX_ATTEMPTS;
    let codeVerified = false;

    for (let attempt = 1; attempt <= maxCodeRetries; attempt++) {
      console.log(
        `\n🔑 Code verification attempt ${attempt}/${maxCodeRetries}`,
      );

      // Get verification code from hotmail using API
      console.log("📧 Retrieving verification code from hotmail...");
      const verificationCode = await getHotmailVerificationCode(
        browser,
        hotmailData,
      );
      console.log(`✓ Verification code: ${verificationCode}`);

      // Enter verification code
      console.log("Entering verification code...");
      const codeInputSelectors = [
        'input[autocomplete="one-time-code"]',
        'input[inputmode="numeric"][maxlength="6"]',
        'input[type="text"][maxlength="6"]',
      ];

      // Clear input trước khi nhập (nếu đang retry)
      if (attempt > 1) {
        await page.evaluate((selectors) => {
          for (const selector of selectors) {
            const input = document.querySelector(selector);
            if (input) {
              input.value = "";
              input.dispatchEvent(new Event("input", { bubbles: true }));
              break;
            }
          }
        }, codeInputSelectors);
        await sleep(500);
      }

      const codeInputSuccess = await tryInputSelectors(
        page,
        codeInputSelectors,
        verificationCode,
        true,
      );

      if (!codeInputSuccess) {
        throw new Error("Could not find verification code input field");
      }

      await sleep(config.DELAYS.MEDIUM);

      // Click final Next button
      // Click final Next button
      console.log("Clicking final Next button...");
      const finalNextClicked = await page.evaluate(() => {
        const buttons = Array.from(
          document.querySelectorAll('div[role="button"]'),
        );
        const nextBtns = buttons.filter((btn) => {
          const span = btn.querySelector("span");
          return span && span.textContent.trim() === "Next";
        });

        if (nextBtns.length > 0) {
          const lastNextBtn = nextBtns[nextBtns.length - 1];
          lastNextBtn.click();
          return true;
        }
        return false;
      });

      if (!finalNextClicked) {
        throw new Error("Could not click final Next button");
      }

      await sleep(config.DELAYS.PAGE_LOAD);

      // Check for wrong code error
      const hasWrongCodeError = await page.evaluate(() => {
        const spans = Array.from(document.querySelectorAll("span"));
        return spans.some(
          (span) =>
            span.textContent.includes("Wrong code") ||
            span.textContent.includes("That code didn't work"),
        );
      });

      if (hasWrongCodeError) {
        console.log(`❌ Wrong code detected! Retrying...`);
        await sleep(config.DELAYS.MEDIUM);
        continue; // Retry với code mới
      }

      // Nếu không có lỗi, code đúng
      console.log("✅ Verification code accepted!");
      codeVerified = true;
      break;
    }

    if (!codeVerified) {
      throw new Error(`Failed to verify code after ${maxCodeRetries} attempts`);
    }

    // Check for success message
    console.log("Checking for success message...");

    const maxWaitTime = 60000; // 60 giây
    const pollInterval = config.RETRY.DELAY; // Check mỗi 2 giây

    try {
      await page.waitForFunction(
        () => {
          const spans = Array.from(document.querySelectorAll("span"));
          // Check nhiều variant của success message
          return spans.some((span) => {
            const text = span.textContent.trim();
            return (
              text.includes("You've added your email") ||
              text.includes("You have added your email") ||
              text.includes("added your email to the accounts")
            );
          });
        },
        {
          timeout: maxWaitTime,
          polling: pollInterval,
        },
      );

      console.log("✅ Hotmail added successfully!");
    } catch (err) {
      console.log(
        "⚠️ Timeout waiting for success message, checking other indicators...",
      );

      // Thử check thêm các indicator khác của success
      const hasOtherSuccessSign = await page.evaluate(() => {
        // 1. Check success message với nhiều variants
        const spans = Array.from(document.querySelectorAll("span"));
        const hasSuccessText = spans.some((span) => {
          const text = span.textContent.trim().toLowerCase();
          return (
            text.includes("you've added") ||
            text.includes("you have added") ||
            text.includes("added your email")
          );
        });

        if (hasSuccessText) return true;

        // 2. Check xem có dialog/modal nào xuất hiện không
        const dialogs = document.querySelectorAll(
          '[role="dialog"], .modal, [class*="success"]',
        );
        if (dialogs.length > 0) return true;

        // 3. Check xem button Next có biến mất không (sign of completion)
        const nextButtons = Array.from(
          document.querySelectorAll('div[role="button"]'),
        ).filter((btn) => {
          const span = btn.querySelector("span");
          return span && span.textContent.trim() === "Next";
        });

        return nextButtons.length === 0;
      });

      if (hasOtherSuccessSign) {
        console.log(
          "✅ Detected success indicators (dialog/button disappeared/success text)",
        );
      } else {
        console.log("⚠️ No clear success indicators found, but continuing...");
        // Optional: có thể throw error nếu muốn chặt chẽ hơn
        // throw new Error("Cannot confirm hotmail was added successfully");
      }
    }

    await sleep(config.DELAYS.MEDIUM);

    // Return to homepage
    console.log("Returning to homepage...");
    await page.goto("https://www.instagram.com", {
      waitUntil: config.BROWSER.WAIT_UNTIL,
      timeout: 30000,
    });

    await sleep(config.DELAYS.PAGE_LOAD);

    // Handle any post-setup dialogs
    await handlePostSetupDialogs(page, account);

    console.log(
      `✅ Hotmail ${hotmailData.hotmail} added successfully to ${account.username}!`,
    );

    return true;
  } catch (error) {
    console.error(`❌ Error adding hotmail: ${error.message}`);
    await safeScreenshot(
      page,
      `${config.SCREENSHOT_DIR}/${account.username}_hotmail_add_failed.png`,
    );
    throw error;
  }
}

/**
 * Enable 2FA for an account
 */
async function enable2FA(account, page, hotmailList, hotmailIndex, browser) {
  console.log(`\n=== Processing account: ${account.username} ===`);

  let usedHotmail = null;

  try {
    console.log("Importing cookies...");
    await page.goto(config.INSTAGRAM.BASE_URL, {
      waitUntil: config.BROWSER.WAIT_UNTIL,
      timeout: config.BROWSER.TIMEOUT,
    });

    await importCookies(page, account.cookies);

    console.log("Navigating to 2FA settings...");
    await page.goto(config.INSTAGRAM.TWO_FACTOR_SETTINGS_URL, {
      waitUntil: config.BROWSER.WAIT_UNTIL,
      timeout: config.BROWSER.TIMEOUT,
    });

    await sleep(config.DELAYS.AFTER_CLICK);
    const currentUrl = page.url();
    const expectedPath = new URL(config.INSTAGRAM.TWO_FACTOR_SETTINGS_URL)
      .pathname;

    const currentPath = new URL(currentUrl).pathname;

    if (currentPath !== expectedPath) {
      throw new Error(
        `Cannot access 2FA settings (wrong cookies), current URL: ${currentUrl}`,
      );
    }
    await sleep(config.DELAYS.AFTER_CLICK);

    // Check for unusual login challenge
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
        throw new Error("Could not close unusual login challenge");
      }

      console.log("Retrying navigation to 2FA settings...");
      await page.goto(config.INSTAGRAM.TWO_FACTOR_SETTINGS_URL, {
        waitUntil: config.BROWSER.WAIT_UNTIL,
        timeout: config.BROWSER.TIMEOUT,
      });
    }

    await sleep(config.DELAYS.PAGE_LOAD);

    console.log(`Enabling 2FA for ${account.username}...`);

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

    await sleep(config.DELAYS.PAGE_LOAD);

    // Check for email verification mismatch
    const emailMismatch = await page.evaluate((expectedEmail) => {
      const spans = Array.from(document.querySelectorAll("span"));

      const whatsappSpan = spans.find((span) => {
        const text = span.textContent.toLowerCase();
        return (
          text.includes("check your whatsapp") ||
          text.includes("Whatsapp messages")
        );
      });

      if (whatsappSpan) {
        return {
          mismatch: true,
          type: "whatsapp_verification",
          displayed: "WhatsApp",
          reason: "Code sent to WhatsApp instead of email",
        };
      }

      const cantThisChangeSpan = spans.find((span) => {
        const text = span.textContent.toLowerCase();
        return (
          text.includes("can't make this change") ||
          text.includes("cannot make this change")
        );
      });

      if (cantThisChangeSpan) {
        return {
          mismatch: true,
          type: "cannot_make_change",
          displayed: "Cannot make this change",
          reason: "Instagram doesn't allow changes at this moment",
        };
      }

      const codeSpan = spans.find((span) => {
        const text = span.textContent.toLowerCase();
        return (
          text.includes("enter the code we sent to") ||
          text.includes("enter the 6-digit code we sent to")
        );
      });

      if (!codeSpan) return { mismatch: false };

      const fullText = codeSpan.textContent;

      const emailMatch = fullText.match(/[a-zA-Z0-9*]+@[a-zA-Z0-9.*]+/);
      const phoneMatch = fullText.match(/\+?\d+[\d*]+/);

      if (emailMatch) {
        const displayedEmail = emailMatch[0];

        if (/^[A-Z]/.test(displayedEmail)) {
          return {
            mismatch: true,
            type: "uppercase_first_letter",
            displayed: displayedEmail,
            reason: "Email starts with uppercase letter",
          };
        }

        const displayedDomainRaw = displayedEmail.split("@")[1]?.toLowerCase();
        const expectedDomain = expectedEmail.split("@")[1]?.toLowerCase();

        const gmxDomains = ["gmx.de", "gmx.net"];

        const getTLD = (domain) => {
          const match = domain?.match(/\.(\w+)$/);
          return match ? match[1] : null;
        };

        const displayedTLD = getTLD(displayedDomainRaw);
        const expectedTLD = getTLD(expectedDomain);

        if (
          gmxDomains.includes(expectedDomain) &&
          ["net", "de"].includes(displayedTLD)
        ) {
          return { mismatch: false };
        } else if (
          expectedTLD &&
          displayedTLD &&
          displayedTLD !== expectedTLD
        ) {
          return {
            mismatch: true,
            type: "domain_mismatch",
            displayed: displayedEmail,
            expected: expectedEmail,
            reason: `Domain mismatch: *.${displayedTLD} vs *.${expectedTLD}`,
          };
        }
      }

      if (phoneMatch && !emailMatch) {
        return {
          mismatch: true,
          type: "phone_number",
          displayed: phoneMatch[0],
          reason: "Code sent to phone number instead of email",
        };
      }

      return { mismatch: false };
    }, account.igEmail);

    if (emailMismatch.mismatch) {
      console.log("⚠️ Email/Phone verification mismatch detected!");
      console.log(`   Type: ${emailMismatch.type}`);
      console.log(`   Reason: ${emailMismatch.reason}`);
      console.log(`   Displayed: ${emailMismatch.displayed}`);
      if (emailMismatch.expected) {
        console.log(`   Expected: ${emailMismatch.expected}`);
      }

      await safeScreenshot(
        page,
        `${config.SCREENSHOT_DIR}/${account.username}_${emailMismatch.type}.png`,
      );
      await writeFailedAccount(
        account,
        `${emailMismatch.type}: ${emailMismatch.displayed} - ${emailMismatch.reason}`,
        config.FAILED_FILE,
      );
      await removeAccountFromInput(account.username);

      return {
        success: false,
        username: account.username,
        twoFA: "",
        hotmailData: null,
        error: `${emailMismatch.type}: ${emailMismatch.displayed}`,
      };
    }

    // Handle email verification if needed
    await handleEmailVerificationIfNeeded(page, account);

    // Check if 2FA already enabled
    const twoFAIsOn = await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll("span"));
      return spans.some(
        (span) => span.textContent.trim() === "Two-factor authentication is on",
      );
    });

    if (twoFAIsOn) {
      console.log("⚠️ 2FA already enabled for this account!");

      await writeFailedAccount(
        account,
        "2FA already enabled",
        config.FAILED_FILE,
      );
      await removeAccountFromInput(account.username);

      return {
        success: false,
        username: account.username,
        twoFA: "",
        hotmailData: null,
        error: "2FA already enabled",
      };
    }

    // Select Authentication App method
    console.log("Selecting Authentication App...");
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

    // Get 2FA Secret
    console.log("Retrieving 2FA Secret...");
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
      throw new Error("Could not find 2FA Secret");
    }

    console.log("✓ 2FA Secret:", twoFASecret);

    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('div[role="none"]'));
      const nextBtn = buttons.find((btn) => btn.textContent.includes("Next"));
      if (nextBtn) nextBtn.click();
    });

    await sleep(config.DELAYS.AFTER_CLICK);

    // Get 6-digit verification code
    console.log("Retrieving 6-digit verification code...");
    const verificationCode = await get2FAToken(twoFASecret);
    console.log(`✓ Verification code: ${verificationCode}`);

    console.log("Entering verification code...");
    await sleep(config.DELAYS.AFTER_CLICK);

    const inputSuccess = await tryInputSelectors(
      page,
      config.SELECTORS.TWO_FA.VERIFICATION_INPUT,
      verificationCode,
    );

    if (!inputSuccess) {
      throw new Error("Could not enter verification code");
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

    console.log(`✓ 2FA enabled successfully for ${account.username}`);

    await sleep(8000);

    // ============================================================================
    // ADD HOTMAIL SECTION
    // ============================================================================

    console.log("\n🔄 === STARTING HOTMAIL ADDITION PROCESS ===");

    // Get hotmail from list
    if (hotmailIndex < hotmailList.length) {
      usedHotmail = hotmailList[hotmailIndex];
      console.log(
        `📧 Using hotmail #${hotmailIndex + 1}: ${usedHotmail.hotmail}`,
      );

      try {
        await addHotmailToAccount(browser, page, account, usedHotmail);
        console.log("✅ Hotmail added successfully!");

        // Remove used hotmail from file
        await removeHotmailFromFile(usedHotmail.hotmail);
      } catch (hotmailError) {
        console.error(`❌ Failed to add hotmail: ${hotmailError.message}`);
        // Continue anyway - still save the account with 2FA enabled
        // but without hotmail data
        usedHotmail = null;
      }
    } else {
      console.log("⚠️ No more hotmail addresses available in list");
    }

    // ============================================================================

    await removeAccountFromInput(account.username);

    return {
      success: true,
      username: account.username,
      twoFA: twoFASecret,
      hotmailData: usedHotmail,
    };
  } catch (error) {
    console.error(`✗ Error processing ${account.username}:`, error.message);

    await safeScreenshot(
      page,
      `${config.SCREENSHOT_DIR}/${account.username}_error.png`,
    );
    await writeFailedAccount(account, error.message, config.FAILED_FILE);
    await removeAccountFromInput(account.username);

    return {
      success: false,
      username: account.username,
      twoFA: "",
      hotmailData: null,
      error: error.message,
    };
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

// ============================================================================
// MAIN FUNCTION
// ============================================================================

async function main() {
  let browser = null;
  let currentPage = null;
  let proxyList = [];
  let currentProxyIndex = 0;
  let hotmailList = [];

  try {
    // Ensure screenshot directory exists
    await fs.mkdir(config.SCREENSHOT_DIR, { recursive: true });

    console.log("Reading input file...");
    const accounts = await readInputFile(config.INPUT_FILE);
    console.log(`✓ Found ${accounts.length} account(s)`);

    if (accounts.length === 0) {
      console.log("⚠️ No accounts to process");
      return;
    }

    // Read hotmail list
    console.log("Reading hotmail file...");
    try {
      hotmailList = await readHotmailFile(config.HOTMAIL_FILE);
      console.log(`✓ Found ${hotmailList.length} hotmail address(es)`);
    } catch (error) {
      console.log("⚠️ No hotmail file found or error reading it");
      hotmailList = [];
    }

    const totalAccounts = accounts.length;

    // Determine VPN/Proxy mode
    const useSystemVPN = config.USE_SYSTEM_VPN || !config.PROXY.ENABLED;

    if (useSystemVPN) {
      console.log("\n🌐 Mode: Using system VPN (ExpressVPN/Local Network)");
      console.log("⚠️  Ensure ExpressVPN is activated before running!");
    } else {
      console.log("\n🌐 Mode: Using proxy from 9proxy");
      const proxyCountToUse =
        totalAccounts > 10 ? config.PROXY.COUNT : totalAccounts;

      console.log("🌐 Fetching proxy list from 9proxy...");
      proxyList = await get9ProxyList(
        config.PROXY.API_URL,
        config.PROXY.COUNTRY,
        proxyCountToUse,
      );
      console.log(`✓ Retrieved ${proxyList.length} proxies ready to use\n`);
    }

    console.log("\n📋 Sample account format:");
    console.log(`Username: ${accounts[0].username}`);
    console.log(`Password: ${accounts[0].password}`);
    console.log(`IG Email: ${accounts[0].igEmail}`);
    console.log(`Cookies length: ${accounts[0].cookies.length} chars\n`);

    const results = [];

    // Process each account
    for (let i = 0; i < accounts.length; i++) {
      const account = accounts[i];
      console.log(`\n${"=".repeat(60)}`);
      console.log(
        `[${i + 1}/${accounts.length}] Processing: ${account.username}`,
      );
      console.log("=".repeat(60));

      // Manage browser and proxy
      if (useSystemVPN) {
        const shouldRestartBrowser =
          i % config.PROXY.ACCOUNTS_PER_PROXY === 0 || !browser;

        if (shouldRestartBrowser) {
          if (browser) {
            console.log("🔄 Restarting browser to refresh session...");
            await safeClosePage(currentPage);
            currentPage = null;
            await safeCloseBrowser(browser);
            browser = null;
            await sleep(3000);
          }

          console.log("🚀 Launching browser (using system VPN)...");
          browser = await launchBrowserWithSystemVPN();
          console.log("✓ Browser ready");
        }
      } else {
        if (i % config.PROXY.ACCOUNTS_PER_PROXY === 0) {
          let proxyConnected = false;
          let proxyAttempts = 0;
          const maxProxyAttempts = 3;

          while (!proxyConnected && proxyAttempts < maxProxyAttempts) {
            try {
              const currentProxy =
                proxyList[currentProxyIndex % proxyList.length];
              console.log(
                `\n🔄 Trying proxy: ${currentProxy} (attempt ${proxyAttempts + 1}/${maxProxyAttempts})`,
              );

              if (browser) {
                console.log("Closing old browser...");
                await safeClosePage(currentPage);
                currentPage = null;
                await safeCloseBrowser(browser);
                browser = null;
              }

              console.log("Waiting 3 seconds...");
              await sleep(config.DELAYS.PAGE_LOAD);

              console.log("Launching browser with proxy...");
              browser = await launchBrowserWithProxy(currentProxy);

              proxyConnected = true;
              console.log(`✅ Proxy connected: ${currentProxy}`);

              currentProxyIndex++;
            } catch (proxyError) {
              console.error(`❌ Proxy failed: ${proxyError.message}`);
              proxyAttempts++;
              currentProxyIndex++;

              if (proxyAttempts >= maxProxyAttempts) {
                console.log("🔄 Fetching new proxy list...");
                proxyList = await get9ProxyList(
                  config.PROXY.API_URL,
                  config.PROXY.COUNTRY,
                  config.PROXY.COUNT,
                );
                currentProxyIndex = 0;
                proxyAttempts = 0;
              }
            }
          }

          if (!proxyConnected) {
            throw new Error(
              "Cannot connect to any proxy after multiple attempts",
            );
          }
        }
      }

      // Create new page after browser restart (if needed)
      if (!currentPage || currentPage.isClosed()) {
        currentPage = await browser.newPage();
      }

      // Check IP after getting new page
      const currentIP = await checkCurrentIP(currentPage);
      checkBrowserLocation().then((res) => {
        console.log("📍 Browser Geolocation:", res.geolocation);
        console.log("🌐 IP Location:", res.ipLocation);
        console.log("⚠️ Location mismatch:", res.mismatch);
      });

      const startTime = Date.now();

      const result = await enable2FA(
        account,
        currentPage,
        hotmailList,
        i,
        browser,
      );

      const endTime = Date.now();
      const durationMs = endTime - startTime;

      const minutes = Math.floor(durationMs / 60000);
      const seconds = Math.floor((durationMs % 60000) / 1000);

      console.log(
        `⏱️ Processing time for ${account.username}: ${minutes}m ${seconds}s on IP: ${currentIP}`,
      );

      results.push({
        ...result,
        ip: currentIP,
      });

      // Write to appropriate file immediately
      try {
        if (result.success) {
          await writeSuccessAccount(account, result.twoFA, result.hotmailData);
        } else {
          console.log(`✗ ${account.username} saved to failed file`);
        }
      } catch (error) {
        console.error(
          `⚠️ Could not write result for ${account.username}:`,
          error.message,
        );
      }

      await safeClosePage(currentPage);
      currentPage = null;

      if (i < accounts.length - 1) {
        const waitTime = config.DELAYS.BETWEEN_ACCOUNTS / 1000;
        console.log(
          `\n⏳ Waiting ${waitTime}s before processing next account...`,
        );
        await sleep(config.DELAYS.BETWEEN_ACCOUNTS);
      }
    }

    // Cleanup
    if (browser) {
      await safeCloseBrowser(browser);
    }

    // Summary
    console.log("\n" + "=".repeat(60));
    console.log("✓ COMPLETED");
    console.log("=".repeat(60));

    console.log("\n" + "=".repeat(60));
    console.log("SUMMARY");
    console.log("=".repeat(60));

    const successful = results.filter((r) => r.success).length;
    const failed = results.filter((r) => !r.success).length;
    const withHotmail = results.filter(
      (r) => r.success && r.hotmailData,
    ).length;

    console.log(`✓ Successful: ${successful}/${accounts.length}`);
    console.log(`✗ Failed: ${failed}/${accounts.length}`);
    console.log(`📧 With Hotmail: ${withHotmail}/${successful}`);
    console.log(
      `📊 Success rate: ${((successful / accounts.length) * 100).toFixed(1)}%`,
    );

    if (useSystemVPN) {
      console.log(`🌐 Used system VPN (ExpressVPN)`);
    } else {
      console.log(
        `🌐 Used ${Math.min(currentProxyIndex, proxyList.length)} different proxies`,
      );
    }

    console.log("\nDetails:");

    results.forEach((r, i) => {
      const status = r.success ? "✓" : "✗";
      const hotmailStatus = r.hotmailData
        ? `[✉️ ${r.hotmailData.hotmail}]`
        : "[No hotmail]";
      const detail = r.success
        ? `Success - 2FA: ${r.twoFA} ${hotmailStatus}`
        : `Error: ${r.error}`;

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
    console.log(`✓ Detailed report saved to ${config.REPORT_FILE}`);
    console.log(`✓ Final output file: ${config.OUTPUT_FILE}`);
  } catch (error) {
    console.error("❌ Critical error:", error);

    await safeClosePage(currentPage);
    await safeCloseBrowser(browser);
  }
}

// ============================================================================
// ENTRY POINT
// ============================================================================

main()
  .then(() => {
    console.log("🚀 Completed! Press Enter to exit...");

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    rl.question("", () => {
      rl.close();
      process.exit(0);
    });
  })
  .catch((err) => {
    console.error("❌ Error:", err);
    process.exit(1);
  });
