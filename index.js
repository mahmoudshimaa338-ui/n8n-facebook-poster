const express = require('express');
const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const fs = require('fs').promises;

puppeteer.use(StealthPlugin());

const app = express();
app.use(express.json());

const COOKIES_FILE_PATH = './cookies.json';

// --- Endpoint to receive post requests ---
app.post('/share', async (req, res) => {
    console.log('Received a request to share a post.');

    const { postUrl, groupId } = req.body;

    if (!postUrl || !groupId) {
        console.log('Missing postUrl or groupId in the request.');
        return res.status(400).send({ error: 'postUrl and groupId are required.' });
    }

    try {
        await sharePostToGroup(postUrl, groupId);
        console.log(`Successfully shared post ${postUrl} to group ${groupId}.`);
        res.status(200).send({ message: 'Post shared successfully.' });
    } catch (error) {
        console.error('An error occurred during the sharing process:', error);
        res.status(500).send({ error: 'Failed to share post.', details: error.message });
    }
});

async function sharePostToGroup(postUrl, groupId) {
    let browser = null;
    try {
        console.log('Launching browser...');
        browser = await puppeteer.launch({
            headless: 'new',
            args: [
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-dev-shm-usage',
                '--single-process'
            ],
            executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
        });

        const page = await browser.newPage();
        await page.setViewport({ width: 1280, height: 800 });

        console.log('Loading cookies...');
        try {
            const cookiesString = await fs.readFile(COOKIES_FILE_PATH);
            const cookies = JSON.parse(cookiesString);
            await page.setCookie(...cookies);
            console.log('Cookies loaded successfully.');
        } catch (e) {
            console.log('Cookies file not found. You will need to login manually via the /login endpoint first.');
            throw new Error('Cookies not found. Please login first.');
        }
        
        console.log('Navigating to Facebook to check login status...');
        await page.goto('https://www.facebook.com', { waitUntil: 'networkidle2' } );

        // A simple check to see if we are logged in
        const loginCheck = await page.$('a[href*="https://www.facebook.com/me"]' );
        if (!loginCheck) {
             throw new Error('Login check failed. Cookies might be invalid. Please login again.');
        }
        console.log('Login check successful.');


        const groupUrl = `https://www.facebook.com/groups/${groupId}/`;
        console.log(`Navigating to group: ${groupUrl}` );
        await page.goto(groupUrl, { waitUntil: 'networkidle2' });

        await randomDelay(3000, 5000);

        console.log('Looking for the post creation box...');
        // This selector is more robust as it looks for a link that opens the composer.
        const composerTriggerSelector = `a[href*="/composer/"]`;
        await page.waitForSelector(composerTriggerSelector, { timeout: 15000 });
        await page.click(composerTriggerSelector);
        console.log('Clicked on the post creation trigger.');

        await randomDelay(4000, 6000);

        console.log('Typing the post URL...');
        // This selector targets the rich text editor area.
        const postBoxSelector = 'div[aria-label*="Write something"]';
        await page.waitForSelector(postBoxSelector, { timeout: 10000 });
        await page.type(postBoxSelector, postUrl, { delay: 100 });
        
        await randomDelay(5000, 8000); // Wait for link preview to load

        console.log('Looking for the "Post" button...');
        const postButtonSelector = 'div[aria-label="Post"][role="button"]';
        await page.waitForSelector(postButtonSelector, { timeout: 10000 });
        await page.click(postButtonSelector);
        console.log('Clicked the "Post" button.');

        await randomDelay(8000, 12000); // Wait for post to be published
        console.log('Post should be published now.');

    } finally {
        if (browser) {
            console.log('Closing browser...');
            await browser.close();
        }
    }
}

// --- Endpoint for initial login ---
app.post('/login', async (req, res) => {
    console.log('Received a request to login.');
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).send({ error: 'Email and password are required.' });
    }

    let browser = null;
    try {
        browser = await puppeteer.launch({
            headless: false, // We need to see the browser to solve captchas etc.
            args: ['--no-sandbox'],
            executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
        });
        const page = await browser.newPage();
        await page.goto('https://www.facebook.com/login', { waitUntil: 'networkidle2' } );

        await page.type('#email', email, { delay: 100 });
        await page.type('#pass', password, { delay: 100 });
        await page.click('#loginbutton');

        console.log('Waiting for navigation after login...');
        await page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 60000 });
        
        // Check for login success
        const loginError = await page.$('#login_error');
        if(loginError){
            throw new Error('Login failed. Check credentials.');
        }

        console.log('Login successful. Saving cookies...');
        const cookies = await page.getCookies();
        await fs.writeFile(COOKIES_FILE_PATH, JSON.stringify(cookies, null, 2));
        console.log('Cookies saved successfully.');

        res.status(200).send({ message: 'Login successful and cookies saved.' });

    } catch (error) {
        console.error('An error occurred during login:', error);
        res.status(500).send({ error: 'Failed to login.', details: error.message });
    } finally {
        if (browser) {
            await browser.close();
        }
    }
});

function randomDelay(min, max) {
    const delay = Math.floor(Math.random() * (max - min + 1)) + min;
    console.log(`Waiting for ${delay / 1000} seconds...`);
    return new Promise(resolve => setTimeout(resolve, delay));
}


const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
