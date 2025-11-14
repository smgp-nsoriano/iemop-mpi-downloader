import fs from 'fs';
import path from 'path';
import { chromium, BrowserContext, Page } from 'playwright';

const users = [
  { username: 'mpgc_01', password: 'j@ckp0t_808!', profilePath: 'C:\\chrome-profiles\\user1' },
  { username: 'mpgc_02', password: 'p@ssword_123!', profilePath: 'C:\\chrome-profiles\\user2' },
  { username: 'mpgc_03', password: 's3cur3P@ss!', profilePath: 'C:\\chrome-profiles\\user3' },
];

(async () => {
  for (const user of users) {
    // Ensure profile path exists
    if (!fs.existsSync(user.profilePath)) {
      fs.mkdirSync(user.profilePath, { recursive: true });
    }

    runUserAutomation(user);
  }
})();

async function runUserAutomation(user: { username: string, password: string, profilePath: string }) {
  const context: BrowserContext = await chromium.launchPersistentContext(user.profilePath, {
    headless: false,
    ignoreHTTPSErrors: true,
  });

  const page: Page = await context.newPage();

  try {
    await page.goto('https://mpiuib.iemop.ph/mpi/logon.do', { timeout: 120000 });

    await page.fill('#username', user.username);
    await page.fill('#password', user.password);

    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Submit' }).click({ timeout: 120000 });
    const popup = await popupPromise;

    await performExport(popup, user.username);

    setInterval(async () => {
      const currentMinute = new Date().getMinutes();
      if (currentMinute % 5 === 0) {
        try {
          await performExport(popup, user.username);
        } catch (err) {
          console.error(`[${user.username}] Export failed:`, err);
        }
      }
    }, 60 * 1000);
  } catch (error) {
    console.error(`[${user.username}] Error during automation:`, error);
  }
}

async function performExport(popup: Page, username: string) {
  console.log(`[${username}][${new Date().toLocaleTimeString()}] Performing export...`);

  const requestHandler = (request:any) => {
    console.log(`[${username}] [API] ${request.method()} ${request.url()}`);
    if (request.postData()) {
      console.log(`[${username}] [Body] ${request.postData()}`);
    }
  };

  popup.on('request', requestHandler);

  try {
    await popup.getByText('Compliance', { exact: true }).first().click({ timeout: 120000 });
    await popup.getByRole('button', { name: 'Apply' }).click({ timeout: 120000 });
    await popup.locator('[id^="GRID_"][id$="_EXPORT_ICON"]').click({ timeout: 120000 });

    const downloadPromise = popup.waitForEvent('download');
    await popup.getByText('Export Page').click({ timeout: 120000 });
    const download = await downloadPromise;

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filePath = `C:\\Downloads\\${username}-exported-${timestamp}.xls`;
    await download.saveAs(filePath);
    console.log(`[${username}] ✅ Downloaded to ${filePath}`);
  } finally {
    popup.off('request', requestHandler);
  }
}
