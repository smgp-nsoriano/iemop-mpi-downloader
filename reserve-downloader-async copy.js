const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const XLSX = require('xlsx');
const axios = require('axios'); // <-- for API calls
const https = require('https');

const httpsAgent = new https.Agent({ rejectUnauthorized: false });
// --- GLOBAL CRASH GUARDS ---
process.on('unhandledRejection', (reason, p) => {
  console.error('🔥 Unhandled Rejection at:', p, 'reason:', reason);
});
process.on('uncaughtException', err => {
  console.error('💥 Uncaught Exception:', err);
});

const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'config.json'), 'utf-8'));
const units = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'user_.json'), 'utf-8'));
const username = 'eeri_01';
const password = 'Ga$alloc2500';

let isCompliance = null;
let context = null;
let popup = null;
let isRunning = false;

// === API LOGGING CONFIG ===
const API_ENDPOINT = "https://122.54.73.61:441/api/logs";   // change this to your endpoint
const BEARER_TOKEN = "oGf1apQoRfQiMqhpvjV2HG0Og8pGgJGarfk2AdWWjpMrtzPcof15zEoqb4RPjgi4";
// Only 2 URLs
const LOGIN_URLS = [
  "https://mpiuib.iemop.ph/mpi/logon.do",
  "https://mpiuip.iemop.ph/mpi/logon.do",
  // "https://mpiwebb.iemop.ph/mpi/logon.do",
  // "https://mpiwebp.iemop.ph/mpi/logon.do"
];
let currentUrlIndex = 0;

async function writeLogToApi(message, url,errorMessage,unitNumber,marketRun,status) {
  const date = new Date();
  const timestamp = date.toLocaleTimeString('en-US', { hour12: false });
  const payload = {
    url: url,
    message: message,
    errorMessage: errorMessage,
    unitNumber: unitNumber,
    marketRun:marketRun,
    status:status,
    downloader:'RES'
  };

  try {
    await axios.post(API_ENDPOINT, payload, {
      headers: {
        "Authorization": `Bearer ${BEARER_TOKEN}`,
        "Content-Type": "application/json"
      },
      httpsAgent 
    });
    console.log(`[API LOG] ${timestamp} -Unit:${payload.unitNumber}|Run: ${payload.marketRun}|Status:${payload.status}|URL:${payload.url}|Message:${payload.message}`);
  } catch (err) {
    console.error("⚠ Failed to send log to API:", err.message);
  }
}

(async () => {
  await runUserAutomation() 
  setInterval(automationTick, 60 * 1000);
})();

async function deleteFolder(targetPath) {
    if (fs.existsSync(targetPath)) {
      try{
        console.log(`[${username}] Deleting old profile...`);
        fs.rmSync(targetPath, { recursive: true, force: true });
        await new Promise(r => setTimeout(r, 3000)); // let Windows release locks
      }catch(deleteError){
        console.warn(`[${username}] ⚠ Failed to delete folder: ${deleteError.message}`);
        const now = new Date();
        const timeSuffix = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
        const newPath = `${targetPath}_${timeSuffix}`;

        console.log(`[${username}] Using new profile path: ${newPath}`);
        return newPath;
      }
    }

    return targetPath;
}

async function runUserAutomation(attempt = 1) {
  const MAX_RETRIES = 3;
  let profilePath = `C:\\edge-profiles\\${username}-reserve-ui`;
  const loginUrl = LOGIN_URLS[currentUrlIndex];
  try{
    await context?.close().catch(() => {});

    profilePath = await deleteFolder(profilePath);

    console.log('Profile:', profilePath);
    context = await chromium.launchPersistentContext(profilePath, {
      headless: true,
      ignoreHTTPSErrors: true,
      executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      args: [
        '--no-first-run',
        '--no-default-browser-check'
      ]
    });
    //C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe
    //C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe
    //https://mpiuip.iemop.ph/mpi/logon.do
    //https://mpiuib.iemop.ph/mpi/logon.do
    //https://mpiwebb.iemop.ph/mpi/logon.do
    //https://mpiwebp.iemop.ph/mpi/logon.do

    
    await writeLogToApi('Accessing IEMOP MPI',loginUrl,'',username,'All','');
    const page = await context.newPage();
    
    await page.goto(loginUrl, { waitUntil: 'load', timeout: 50000 });
    await page.fill('#username', username);
    await page.fill('#password', password);

    //await page.waitForTimeout(15000);
   
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Submit' }).click({ timeout: 20000 });
    popup = await popupPromise;
    // Wait for the popup to load its URL (optional, but safer)
    await popup.waitForLoadState('domcontentloaded');
    
    // Get the popup URL
    const popupUrl = popup.url();
    //console.log('Popup URL:', popupUrl);
    await writeLogToApi('successfully logged in to IEMOP MPI',loginUrl,'',username,'All','success');
    writeLog(`Popup URL: ${popupUrl}`, username);
    
    await popup.getByText('Compliance', { exact: true }).first().click({ timeout: 60000 });

    attempt = 1;

    for(const unit of units){
      await popup.locator('[id^="SEL_"]').first().selectOption(unit.unitId);
      await performExport(popup, unit.unitId, unit.unitName);
    }

  }catch (error) {
    //console.error(`[${username}] Error during automation:`, error.message);
    await writeLogToApi('Error Accessing MPI',loginUrl,error.message,username,'All','failed');
    if ((error.message.includes('net::ERR_CONNECTION') || error.message.includes('Timeout')) && attempt < MAX_RETRIES) {
        console.warn(`[${username}] Retrying automation... (${attempt + 1}/${MAX_RETRIES})`);
        await runUserAutomation(attempt + 1);
    }else {
      currentUrlIndex = currentUrlIndex === 0 ? 1 : 0;
      console.error(`[${username}] ❌ Giving up after ${attempt} attempt(s).`);
      await runUserAutomation(); // restart from scratch
    }
  }
}

async function automationTick(){
  if (isRunning) {
    console.log(`[${username}] Skipping tick — previous run still in progress.`);
    return;
  }
  isRunning = true;

  try {
    if (!popup) {
      console.log(`[${username}] No active popup. Restarting automation...`);
      isRunning = false;
      await runUserAutomation();
      return;
    }

    const now = new Date();
    const minute = now.getMinutes();
    // if (minute % 5 === 3) {
    //   if(!isCompliance){
    //     isCompliance = true;
    //     await popup.getByText('Compliance', { exact: true }).first().click({ timeout: 60000 });
    //   }
    //   for(const unit of units){
    //     await popup.locator('[id^="SEL_"]').first().selectOption(unit.unitId);
    //     await performExport(popup, unit.unitId,unit.unitName);
    //   }
    // }

    if ([0, 10, 20, 40, 50].includes(minute) ) {
      isCompliance = false;
      //await performExportProjection(popup,'HAP',true,false);
      await performReserveExportProjection(popup,'HAP',true,false);
    }
    if(minute === 30){
      await performReserveExportProjection(popup,'DAP',true,true);
    }
  } catch (err) {
    console.error(`[${username}] Export failed:`, err);
    if (err.name === 'MaxExportRetryError' || err.message.includes('Timeout')) {
      writeLog(`Export retries exceeded. Restarting browser.`, username);
      return runUserAutomation(); // restart session
    }
  }finally {
    isRunning = false;
  }
}

async function performExport(popup, username, unitName, attempt = 1) {
  const loginUrl = LOGIN_URLS[currentUrlIndex];
  const MAX_EXPORT_RETRIES = 3;
  const now = new Date();
  // Format MM/dd/yyyy HH:mm
  let formattedDateTime = now.toLocaleString('en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  // Remove comma if any
  formattedDateTime = formattedDateTime.replace(',', '');

  // Replace "24:" with "00:"
  if (formattedDateTime.includes('24:')) {
    formattedDateTime = formattedDateTime.replace('24:', '00:');
  }

  // Some locales add commas, remove them
  const cleanDateTime = formattedDateTime;

  //console.log(`[${unitName}][${cleanDateTime}}] Performing export... `);
  writeLog(`Exporting ${cleanDateTime}`, unitName);
  await writeLogToApi('Downloading..',loginUrl,'',unitName,'Actual Load','');
  const requestHandler = (request) => {
    //console.log(`[${username}] [API] ${request.method()} ${request.url()}`);
    if (request.postData()) {
    //console.log(`[${username}] [Body] ${request.postData()}`);
    }
  };

  popup.on('request', requestHandler);
  
  try {
    
    await popup.getByRole('textbox',{name: 'MM/dd/yyyy HH:mm'}).fill(cleanDateTime);
    await popup.getByRole('button', { name: 'Apply' }).click({ timeout: 80000 });
    await popup.waitForTimeout(3000);
    await popup.locator('[id^="GRID_"][id$="_EXPORT_ICON"]').click({ timeout: 80000 });

    const downloadPromise = popup.waitForEvent('download');
    await popup.getByText('Export Page').click({ timeout: 80000 });
    const download = await downloadPromise;

    const timestamp = formatTimestamp();
    const filename = `${unitName}-${timestamp}`;
    const fileFolder = config.excelFolder;
    
    const filePath = `${fileFolder}\\${filename}.xls`;
    await download.saveAs(filePath);
    //console.log(`[${username}] ✅ Downloaded to ${filePath}`);

   
    // Read the workbook
    const workbook = XLSX.readFile(filePath);
    const sheetName = workbook.SheetNames[0];

    // Get raw sheet data as array of arrays (rows and columns)
    const sheetArray = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
      header: 1, // Don't use headers, treat all rows as raw arrays
      range: 3   // Start from 4th row (0-based index)
    });

    // Specify which column indexes to extract (0 = Interval End, 1 = Resource, 5 = Actual Output [MW])
    const selectedIndexes = [0, 1, 5];

    // Optional: define your CSV headers manually
    const headers = ['Interval End', 'Resource', 'Actual Output [MW]'];

    // Extract just the desired columns
    const filteredRows = sheetArray.map(row => {
      const rawDate = row[0]; // Interval End
      const resource = row[1];
      const actualOutput = row[5];

      const formattedDate = formatDateToIntervalEnd(rawDate);

      return [formattedDate, resource, actualOutput];
    });

    // Combine headers and filtered data
    const csvArray = [headers, ...filteredRows];

    // Convert to CSV
    const rawCsv = XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet(csvArray));
    const csvData = rawCsv.replace(/\n/g, '\r\n');

    // Save as CSV
    const csvFileFolder = config.csvFolder;
    const csvPath = `${csvFileFolder}\\${filename}.csv`;
    fs.writeFileSync(csvPath, csvData, 'utf-8');
    //console.log(`[${unitName}] ✅ Converted to ${csvPath}`);
    writeLog(`Exported ${cleanDateTime}`, unitName);
    await writeLogToApi('Successfully Downloaded',loginUrl,'',unitName,'Actual Load','success');
    // ✅ Delete the original Excel file
    fs.unlinkSync(filePath);
    console.log(`[${unitName}] 🗑️ Deleted Excel file ${filePath}`);

    attempt = 1;
  } catch (error) {
    //console.error(`[${unitName}] Export attempt ${attempt} failed: ${error.message}`);
    writeLog(`Export attempt ${attempt} failed`, unitName);
    await writeLogToApi(`Download failed. MPI did not respond in time. Attempt ${attempt}. Retrying..`,loginUrl,error.message,unitName,'Actual Load','failed');

    if (attempt < MAX_EXPORT_RETRIES) {
      await new Promise(res => setTimeout(res, 3000));
      return performExport(popup, username, unitName, attempt + 1);
    } else {
      const finalError = new Error(`Export failed after ${MAX_EXPORT_RETRIES} attempts`);
      await writeLogToApi(`Download failed after ${MAX_EXPORT_RETRIES} attempts. Restarting MPI..`,loginUrl,error.message,unitName,'Actual Load','failed');
      finalError.name = 'MaxExportRetryError';
      throw finalError;
    }
  }
  finally {
    popup.off('request', requestHandler);
  }
}

async function performExportProjection(popup, marketType, isExportAll, zeroMinute, attempt = 1) {
  const loginUrl = LOGIN_URLS[currentUrlIndex];
  const MAX_EXPORT_RETRIES = 1;
  const now = new Date();
  const requestHandler = (request) => {};

  try {
  await popup.getByText('Market Result', { exact: true }).first().click({ timeout: 120000 });
  await popup.waitForTimeout(3000);
  await popup.getByText('Market Projections DisplaysRegional SummaryLMPsEnergy SchedulesReserve Schedules', { exact: true }).first().click({ timeout: 120000 });
  await popup.getByText('Market Projections DisplaysRegional SummaryLMPsEnergy SchedulesReserve Schedules', { exact: true }).first().click({ timeout: 120000 });
  await popup.getByText('Market Projections DisplaysRegional SummaryLMPsEnergy SchedulesReserve Schedules', { exact: true }).first().click({ timeout: 120000 });
  await popup.locator('[id="DropdownMenuList.xMoarDa.moarOutputDisplays"]').getByRole('listitem').filter({ hasText: 'Energy Schedules' }).click({ timeout: 120000 });

  await popup.locator('#NAV_CELL', { hasText: 'Energy Schedules' }).waitFor({ timeout: 40000 });

  // force minutes and seconds to 0
  if (zeroMinute) {
    // Set minutes, seconds, milliseconds to 0
    now.setMinutes(0, 0, 0);
  } else {
    let minutes = now.getMinutes();
    let roundedMinutes = Math.ceil(minutes / 5) * 5;

    if (roundedMinutes === 60) {
      // Overflow: set minutes to 0 and increment hour
      now.setMinutes(0, 0, 0);
      now.setHours(now.getHours() + 1); // auto-rolls to next day if hour > 23
    } else {
      now.setMinutes(roundedMinutes, 0, 0);
    }
  }

    // Format MM/dd/yyyy HH:mm
    const formattedDateTime = now.toLocaleString('en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

    // Some locales add commas, remove them
    const cleanDateTime = formattedDateTime.replace(',', '');
    //console.log(`[${username}][${cleanDateTime}}] Performing export... `);
    writeLog(`${marketType} Exporting ${cleanDateTime}`, username);
    await writeLogToApi('Downloading..',loginUrl,'',username,marketType,'');
    popup.on('request', requestHandler);
    
    await popup.locator('#PFC_xMarket').selectOption(marketType,{ timeout: 80000 });
    await popup.waitForTimeout(3000);
    await popup.getByRole('textbox',{name: 'MM/dd/yyyy HH:mm'}).fill(cleanDateTime);
    await popup.getByRole('textbox',{name: 'MM/dd/yyyy HH:mm'}).fill(cleanDateTime);
    await popup.getByRole('button', { name: 'Apply' }).click({ timeout: 80000 });
    
    //await popup.waitForTimeout(5000);

    await popup.locator('[id^="GRID_"][id$="_EXPORT_ICON"]').click({ timeout: 100000 });
    const downloadPromise = popup.waitForEvent('download',{ timeout: 100000 });
    if(!isExportAll){
      await popup.getByText('Export Page').click({ timeout: 100000 });
    }else{
      await popup.getByText('Export All').click({ timeout: 100000 });
    }
    
    const download = await downloadPromise;
    
    // ✅ Get original file name from the server
    const originalFilename = download.suggestedFilename();
    console.log(`[${username}] Original filename: ${originalFilename}`);

    // ✅ Check if it contains "Energy Schedule"
    if (!originalFilename.includes("Energy Schedule")) {
      console.error(`[${username}] ❌ File does not match expected type. Found: ${originalFilename}`);
      writeLog(`Export failed: unexpected file name (${originalFilename})`, username);
      await writeLogToApi('Downloading failed. Page did not load properly.',loginUrl,'',username,marketType,'');
      return; // Exit early
    }

    const timestamp = formatTimestamp();
    const filename = `${marketType}-${username}-${timestamp}`;
    const fileFolder = config.excelFolder;
    
    const filePath = `${fileFolder}\\${filename}.xls`;
    await download.saveAs(filePath);
    //console.log(`[${username}] ✅ Downloaded to ${filePath}`);

  
    // Read the workbook
        const workbook = XLSX.readFile(filePath);
        const sheetName = workbook.SheetNames[0];
    
        // Get raw sheet data as array of arrays (rows and columns)
        const sheetArray = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
          header: 1, // Don't use headers, treat all rows as raw arrays
          range: 3   // Start from 4th row (0-based index)
        });
    
        // Optional: define your CSV headers manually
        const headers = ['Interval End', 'Resource', 'Quantity', 'Price'];
    
        // Extract just the desired columns
        const filteredRows = sheetArray.map(row => {
          const runTime = row[0]; // Interval End
          const rawDate = row[1]; // Interval End
          const resource = row[2];
          const quantity = row[3];
          const price = row[4];
          const formattedDate = formatDateToIntervalEnd(rawDate);
    
          return [formattedDate, resource, quantity, price];
        });
    
        // Combine headers and filtered data
        const csvArray = [headers, ...filteredRows];
    
        // Convert to CSV
        const rawCsv = XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet(csvArray));
        const csvData = rawCsv.replace(/\n/g, '\r\n');
    
        // Save as CSV
        const csvFolder = `${config.csvBaseFolder}${marketType}`;
        const csvPath = `${csvFolder}\\${filename}.csv`;
        fs.writeFileSync(csvPath, csvData, 'utf-8');
        //console.log(`[${username}] ✅ Converted to ${csvPath}`);
        writeLog(`${marketType} Exported ${cleanDateTime}`, username);
        await writeLogToApi('Successfully Downloaded',loginUrl,'',username,marketType,'success');
        // ✅ Delete the original Excel file
        fs.unlinkSync(filePath);
        console.log(`[${username}] 🗑️ Deleted Excel file ${filePath}`);

        attempt = 1
  } catch (error) {
    //console.error(`[${username}] ${marketType} Export attempt ${attempt} failed: ${error.message}`);
    writeLog(`${marketType} Export attempt ${attempt} failed`, username);
    if(marketType == 'HAP'){
      await writeLogToApi(`Download failed. MPI did not respond in time. Will try to download again after 10 mins.`,loginUrl,error.message,username,marketType,'failed');
    }else{
      await writeLogToApi(`Download failed. MPI did not respond in time. Will try to download again after 1 hour.`,loginUrl,error.message,username,marketType,'failed');
    }
    

    if (attempt < MAX_EXPORT_RETRIES) {
      await new Promise(res => setTimeout(res, 3000));
      return performExportHap(popup, marketType,zeroMinute, attempt + 1);
    } 
    // else {
    //   const err = new Error(`Export failed after ${MAX_EXPORT_RETRIES} attempts`);
    //   err.name = 'MaxExportRetryError';
    //   throw error;
    // }
  }
  finally {
    popup.off('request', requestHandler);
  }
}

async function performReserveExportProjection(popup, marketType, isExportAll, zeroMinute, attempt = 1) {
  const loginUrl = LOGIN_URLS[currentUrlIndex];
  const MAX_EXPORT_RETRIES = 1;
  const now = new Date();
  const requestHandler = (request) => {};

  try {
  await popup.getByText('Market Result', { exact: true }).first().click({ timeout: 120000 });
  await popup.waitForTimeout(3000);
  await popup.getByText('Market Projections DisplaysRegional SummaryLMPsEnergy SchedulesReserve Schedules', { exact: true }).first().click({ timeout: 120000 });
  await popup.getByText('Market Projections DisplaysRegional SummaryLMPsEnergy SchedulesReserve Schedules', { exact: true }).first().click({ timeout: 120000 });
  await popup.getByText('Market Projections DisplaysRegional SummaryLMPsEnergy SchedulesReserve Schedules', { exact: true }).first().click({ timeout: 120000 });
  await popup.locator('[id="DropdownMenuList.xMoarDa.moarOutputDisplays"]').getByRole('listitem').filter({ hasText: 'Reserve Schedules' }).click({ timeout: 120000 });

  await popup.locator('#NAV_CELL', { hasText: 'Reserve Schedules' }).waitFor({ timeout: 40000 });

  // force minutes and seconds to 0
  if (zeroMinute) {
    // Set minutes, seconds, milliseconds to 0
    now.setMinutes(0, 0, 0);
  } else {
    let minutes = now.getMinutes();
    let roundedMinutes = Math.ceil(minutes / 5) * 5;

    if (roundedMinutes === 60) {
      // Overflow: set minutes to 0 and increment hour
      now.setMinutes(0, 0, 0);
      now.setHours(now.getHours() + 1); // auto-rolls to next day if hour > 23
    } else {
      now.setMinutes(roundedMinutes, 0, 0);
    }
  }

    // Format MM/dd/yyyy HH:mm
    const formattedDateTime = now.toLocaleString('en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

    // Some locales add commas, remove them
    const cleanDateTime = formattedDateTime.replace(',', '');
    //console.log(`[${username}][${cleanDateTime}}] Performing export... `);
    writeLog(`${marketType} Exporting ${cleanDateTime}`, username);
    await writeLogToApi('Downloading..',loginUrl,'',username,marketType,'');
    popup.on('request', requestHandler);
    
    await popup.locator('#PFC_xMarket').selectOption(marketType,{ timeout: 80000 });
    await popup.waitForTimeout(3000);
    await popup.getByRole('textbox',{name: 'MM/dd/yyyy HH:mm'}).fill(cleanDateTime);
    await popup.getByRole('textbox',{name: 'MM/dd/yyyy HH:mm'}).fill(cleanDateTime);
    await popup.getByRole('button', { name: 'Apply' }).click({ timeout: 80000 });
    
    //await popup.waitForTimeout(5000);

    await popup.locator('[id^="GRID_"][id$="_EXPORT_ICON"]').click({ timeout: 100000 });
    const downloadPromise = popup.waitForEvent('download',{ timeout: 100000 });
    if(!isExportAll){
      await popup.getByText('Export Page').click({ timeout: 100000 });
    }else{
      await popup.getByText('Export All').click({ timeout: 100000 });
    }
    
    const download = await downloadPromise;
    
    // ✅ Get original file name from the server
    const originalFilename = download.suggestedFilename();
    console.log(`[${username}] Original filename: ${originalFilename}`);

    // ✅ Check if it contains "Energy Schedule"
    if (!originalFilename.includes("Reserve Schedule")) {
      //console.error(`[${username}] ❌ File does not match expected type. Found: ${originalFilename}`);
      writeLog(`Export failed: unexpected file name (${originalFilename})`, username);
      await writeLogToApi('Downloading failed. Page did not load properly.',loginUrl,'',username,marketType,'');
      return; // Exit early
    }

    const timestamp = formatTimestamp();
    const filename = `${marketType}-${username}-2-${timestamp}`;
    const fileFolder = config.excelFolder;
    
    const filePath = `${fileFolder}\\${filename}.xls`;
    await download.saveAs(filePath);
    //console.log(`[${username}] ✅ Downloaded to ${filePath}`);

  
    // Read the workbook
        const workbook = XLSX.readFile(filePath);
        const sheetName = workbook.SheetNames[0];
    
        // Get raw sheet data as array of arrays (rows and columns)
        const sheetArray = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
          header: 1, // Don't use headers, treat all rows as raw arrays
          range: 3   // Start from 4th row (0-based index)
        });
    
        // Optional: define your CSV headers manually
        const headers = ['Interval End', 'Resource', 'Commodity', 'QTY'];
    
        // Extract just the desired columns
        const filteredRows = sheetArray.map(row => {
          const rawDate = row[0]; // Interval End
          const name = row[1];
          const commodity = row[2];
          const quantity = row[3];
          
          const formattedDate = formatDateToIntervalEnd(rawDate);
    
          return [formattedDate, name, commodity, quantity];
        });
    
        // Combine headers and filtered data
        const csvArray = [headers, ...filteredRows];
    
        // Convert to CSV
        const rawCsv = XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet(csvArray));
        const csvData = rawCsv.replace(/\n/g, '\r\n');
    
        // Save as CSV
        const csvFolder = `${config.csvBaseFolder}BESS${marketType}`;
        const csvPath = `${csvFolder}\\${filename}.csv`;
        fs.writeFileSync(csvPath, csvData, 'utf-8');
        //console.log(`[${username}] ✅ Converted to ${csvPath}`);
        writeLog(`${marketType} Exported ${cleanDateTime}`, username);
        await writeLogToApi('Successfully Downloaded',loginUrl,'',username,marketType,'success');
        // ✅ Delete the original Excel file
        fs.unlinkSync(filePath);
        console.log(`[${username}] 🗑️ Deleted Excel file ${filePath}`);


  } catch (error) {
    //console.error(`[${username}] ${marketType} Export attempt ${attempt} failed: ${error.message}`);
    writeLog(`${marketType} Export attempt ${attempt} failed`, username);


    if(marketType == 'HAP'){
      await writeLogToApi(`Download failed. MPI did not respond in time. Will try to download again after 10 mins.`,loginUrl,error.message,username,marketType,'failed');
    }else{
      await writeLogToApi(`Download failed. MPI did not respond in time. Will try to download again after 1 hour.`,loginUrl,error.message,username,marketType,'failed');
    }

    if (attempt < MAX_EXPORT_RETRIES) {
      await new Promise(res => setTimeout(res, 3000));
      return performExportHap(popup, marketType,zeroMinute, attempt + 1);
    } 
    // else {
    //   const err = new Error(`Export failed after ${MAX_EXPORT_RETRIES} attempts`);
    //   err.name = 'MaxExportRetryError';
    //   throw error;
    // }
  }
  finally {
    popup.off('request', requestHandler);
  }
}

function writeLog(message, username) {
  const date = new Date();
  const dateStr = date.toISOString().split('T')[0]; // e.g., "2025-08-04"
  const timeStr = date.toLocaleTimeString('en-US', { hour12: false });

  const logDir = config.logFolder; // Safer than __dirname when using pkg
  //const logDir = path.resolve(__dirname, 'logs');
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }

  const logFilePath = path.join(logDir, `log-${dateStr}.txt`);
  const logMessage = `[${timeStr}][${username}] ${message}\n`;

  fs.appendFileSync(logFilePath, logMessage);
  console.log(logMessage.trim()); // Optional: also show on console
}

function formatTimestamp(date = new Date()) {
  const yyyy = date.getFullYear();
  const MM = String(date.getMonth() + 1).padStart(2, '0'); // Months are zero-based
  const dd = String(date.getDate()).padStart(2, '0');
  const HH = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');

  return `${yyyy}${MM}${dd}-${HH}${mm}`;
}

function formatDateToIntervalEnd(dateInput) {
  try {
    const date = new Date(dateInput);
    if (isNaN(date)) return dateInput;

    const month = date.getMonth() + 1;
    const day = date.getDate();
    const year = date.getFullYear();

    let hours = date.getHours();
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12; // convert 0 to 12 for 12-hour format

    return `${month}/${day}/${year} ${hours}:${minutes}:${seconds} ${ampm}`;
  } catch (err) {
    return dateInput;
  }
}

